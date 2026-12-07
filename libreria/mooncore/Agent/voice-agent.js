// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// A voice agent for WhatsApp calls: it answers a call and talks with the caller through an AI voice
// service (Gemini Live by default).

import { connectGeminiLive, DEFAULT_MODEL, OUTPUT_RATE } from './gemini-live.js';
import { createResampler, float32ToInt16, int16ToFloat32 } from './audio.js';

const CALL_RATE = 16000;
const SAVE_MESSAGE_TOOL = {
    name: 'save_message',
    description: 'Save a message the caller wants to leave for the owner. Call it once you have the full message.',
    parameters: {
        type: 'OBJECT',
        properties: {
            caller_name: { type: 'STRING', description: 'Name of the caller, if given' },
            message: { type: 'STRING', description: 'The message to pass on' }
        },
        required: ['message']
    }
};
const END_CALL_TOOL = {
    name: 'end_call',
    description: 'Hang up once the conversation is finished and you said goodbye.',
    parameters: { type: 'OBJECT', properties: {} }
};

const DEFAULT_INSTRUCTION =
    'You are a friendly voice assistant answering a phone call for the owner of this number, who cannot pick up. ' +
    'Greet the caller, ask how you can help, keep your answers short and natural, and offer to take a message. ' +
    'Speak the language the caller speaks.';

/**
 * Makes the bot answer calls and talk with callers.
 *
 * `calls` is what `attachCalls(sock)` returned. Returns `{ stop(), sessions }`.
 *
 * options:
 *   apiKey, model, voice, instruction, tools     what the voice service needs (see gemini-live.js)
 *   shouldAnswer(call) -> boolean                 default: answer every private voice call
 *   greet                                         text the assistant is asked to say first (default: a greeting)
 *   maxCallMs                                     hang up after this long (default 5 min)
 *   silenceMs                                     hang up after this long without speech from either side (default 45 s)
 *   onTool(name, args, call)                      handles your own tools; `save_message` and `end_call` are built in
 *   onMessage({ call, callerName, message })      a caller left a message
 *   onEnd({ call, transcript, messages, reason }) the call finished
 *   connect                                       replaces the voice service (for tests or another provider)
 *   logger                                        pino-like, optional
 */
export function attachVoiceAgent(calls, options = {}) {
    const {
        shouldAnswer = (call) => !call.groupJid && call.mediaType !== 'video',
        greet = 'The caller just connected. Greet them and ask how you can help.',
        maxCallMs = 5 * 60_000,
        silenceMs = 45_000,
        connect = connectGeminiLive,
        logger
    } = options;
    const voip = calls.voip;
    const sessions = new Map();

    const log = (level, ...args) => logger?.[level]?.(...args);

    const onIncoming = async (call) => {
        try {
            if (sessions.has(call.callId) || !(await shouldAnswer(call))) return;
            sessions.set(call.callId, { call, pending: true });
            await voip.acceptCall(call.callId);
        } catch (error) {
            sessions.delete(call.callId);
            log('error', { err: error }, 'mooncore: could not answer the call');
        }
    };

    const onState = (call) => {
        const entry = sessions.get(call.callId);
        if (!entry || !entry.pending) return;
        if (call.stateData?.state === 'active') {
            entry.pending = false;
            start(call, entry).catch((error) => {
                log('error', { err: error }, 'mooncore: voice session failed');
                finish(call.callId, 'error');
            });
        }
    };

    const onEnded = (call) => finish(call.callId, 'ended');

    const onAudio = ({ call, pcm }) => sessions.get(call.callId)?.onCallerAudio?.(pcm);

    async function start(call, entry) {
        const resample = createResampler(OUTPUT_RATE, CALL_RATE);
        const transcript = [];
        const messages = [];
        let lastSpeech = Date.now();
        let lastAssistantAudioAt = 0;
        let hangUpAfterTurn = false;
        let queue = [];
        let ended = false;
        const CHUNK_SAMPLES = 960; // 60 ms at 16 kHz
        const ECHO_TAIL_MS = 250;

        voip.setExternalAudioMode(call.callId, true);
        const { pauseMs, resumeMs } = voip.getFeedWatermarksMs?.() ?? { pauseMs: 500, resumeMs: 120 };
        const targetBufferMs = Math.max(pauseMs, 500);
        void resumeMs;

        const tools = [SAVE_MESSAGE_TOOL, END_CALL_TOOL, ...(options.tools ?? [])];
        const session = await connect(
            { ...options, tools, instruction: options.instruction ?? DEFAULT_INSTRUCTION, model: options.model ?? DEFAULT_MODEL },
            {
                audio: (pcm24) => {
                    lastSpeech = Date.now();
                    lastAssistantAudioAt = lastSpeech;
                    const out = resample(int16ToFloat32(pcm24));
                    for (let i = 0; i < out.length; i += CHUNK_SAMPLES) {
                        queue.push(out.subarray(i, Math.min(i + CHUNK_SAMPLES, out.length)));
                    }
                },
                heard: (text) => {
                    lastSpeech = Date.now();
                    transcript.push({ who: 'caller', text });
                },
                said: (text) => transcript.push({ who: 'assistant', text }),
                interrupted: () => {
                    queue = []; // the caller talked over the assistant: stop what is queued
                },
                turn: () => {
                    if (hangUpAfterTurn) setTimeout(() => finish(call.callId, 'agent_hangup'), 1500);
                },
                tool: async (name, args) => {
                    if (name === 'save_message') {
                        const item = { callerName: args.caller_name, message: args.message };
                        messages.push(item);
                        await options.onMessage?.({ call, ...item });
                        return { saved: true };
                    }
                    if (name === 'end_call') {
                        hangUpAfterTurn = true;
                        return { ok: true };
                    }
                    return options.onTool ? options.onTool(name, args, call) : { error: 'unknown tool' };
                },
                close: () => finish(call.callId, 'service_closed'),
                error: (error) => log('warn', { err: error }, 'mooncore: voice service error')
            }
        );
        if (ended) return session.close();

        // Feed the model's voice into the call smoothly in 60ms slices without overflowing.
        const pump = setInterval(() => {
            if (ended) return;
            while (queue.length && voip.getLiveBufferMs(call.callId) < targetBufferMs) {
                voip.feedLiveAudio(call.callId, queue.shift());
                lastAssistantAudioAt = Date.now();
            }
            if (voip.getLiveBufferMs(call.callId) > 0) {
                lastAssistantAudioAt = Date.now();
            }
        }, 15);
        const watchdog = setInterval(() => {
            if (Date.now() - lastSpeech > silenceMs) finish(call.callId, 'silence');
        }, 1000);
        const limit = setTimeout(() => finish(call.callId, 'max_duration'), maxCallMs);
        for (const timer of [pump, watchdog, limit]) timer.unref?.();

        Object.assign(entry, {
            session,
            transcript,
            messages,
            onCallerAudio: (pcm) => {
                const now = Date.now();
                const assistantSpeaking =
                    queue.length > 0 ||
                    voip.getLiveBufferMs(call.callId) > 0 ||
                    now - lastAssistantAudioAt < ECHO_TAIL_MS;
                if (assistantSpeaking) return;
                lastSpeech = now;
                session.sendAudio(float32ToInt16(pcm));
            },
            stopTimers: () => {
                ended = true;
                clearInterval(pump);
                clearInterval(watchdog);
                clearTimeout(limit);
            }
        });
        session.sendText(greet);
    }

    function finish(callId, reason) {
        const entry = sessions.get(callId);
        if (!entry) return;
        sessions.delete(callId);
        entry.stopTimers?.();
        entry.session?.close();
        if (reason !== 'ended') voip.endCall(callId).catch?.(() => {});
        Promise.resolve(options.onEnd?.({ call: entry.call, transcript: entry.transcript ?? [], messages: entry.messages ?? [], reason })).catch((error) =>
            log('warn', { err: error }, 'mooncore: onEnd handler failed')
        );
    }

    calls.events.on('voip_call_incoming', onIncoming);
    calls.events.on('voip_call_state', onState);
    calls.events.on('voip_call_ended', onEnded);
    calls.events.on('voip_call_inbound_audio', onAudio);

    return {
        sessions,
        stop() {
            calls.events.off?.('voip_call_incoming', onIncoming);
            calls.events.off?.('voip_call_state', onState);
            calls.events.off?.('voip_call_ended', onEnded);
            calls.events.off?.('voip_call_inbound_audio', onAudio);
            for (const id of [...sessions.keys()]) finish(id, 'stopped');
        }
    };
}
