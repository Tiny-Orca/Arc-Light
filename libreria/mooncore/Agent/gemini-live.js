// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// A small client for the Gemini Live API: stream the caller's voice in, get the assistant's voice back.
// Audio in: 16-bit PCM, 16 kHz, mono. Audio out: 16-bit PCM, 24 kHz, mono.

const ENDPOINT = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

/** The model id the Live API documents today. Pass `model` to use another. */
export const DEFAULT_MODEL = 'gemini-3.8-live';
export const DEFAULT_VOICE = 'Kore';
export const INPUT_RATE = 16000;
export const OUTPUT_RATE = 24000;

const toText = async (raw) => {
    if (typeof raw === 'string') return raw;
    if (raw && typeof raw.text === 'function') return raw.text(); // Blob
    if (raw instanceof ArrayBuffer) return Buffer.from(raw).toString('utf8');
    if (ArrayBuffer.isView(raw)) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8');
    if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
    return String(raw);
};

/**
 * Opens a Live session and resolves once the service accepted the setup.
 *
 * options: apiKey, model, voice, instruction, tools (function declarations), url, webSocket (a WebSocket class),
 *          connectTimeoutMs
 * handlers: audio(Buffer pcm24k), heard(text), said(text), interrupted(), generated(), turn(),
 *           tool(name, args, id) -> value sent back to the model, close(reason), error(err)
 *
 * Returns { sendAudio(Buffer pcm16k), sendText(text), close() }.
 */
export async function connectGeminiLive(options, handlers = {}) {
    const { apiKey, model = DEFAULT_MODEL, voice = DEFAULT_VOICE, instruction, tools, url = ENDPOINT, connectTimeoutMs = 10000 } = options;
    if (!apiKey && url === ENDPOINT) throw new Error('mooncore: a Gemini API key is required');
    const WebSocketImpl = options.webSocket ?? globalThis.WebSocket ?? (await import('ws')).WebSocket;
    const target = apiKey ? `${url}?key=${encodeURIComponent(apiKey)}` : url;

    const ws = new WebSocketImpl(target);
    let ready = false;
    let closed = false;
    let chain = Promise.resolve();

    const send = (message) => {
        if (closed || ws.readyState !== 1) return false;
        ws.send(JSON.stringify(message));
        return true;
    };

    const onMessage = async (message) => {
        const content = message.serverContent;
        if (content) {
            for (const part of content.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) handlers.audio?.(Buffer.from(part.inlineData.data, 'base64'));
            }
            if (content.interrupted) handlers.interrupted?.();
            if (content.inputTranscription?.text) handlers.heard?.(content.inputTranscription.text);
            if (content.outputTranscription?.text) handlers.said?.(content.outputTranscription.text);
            if (content.generationComplete) handlers.generated?.();
            if (content.turnComplete) handlers.turn?.();
        }
        if (message.toolCall?.functionCalls?.length) {
            const functionResponses = [];
            for (const call of message.toolCall.functionCalls) {
                let response;
                try {
                    response = (await handlers.tool?.(call.name, call.args ?? {}, call.id)) ?? { ok: true };
                } catch (error) {
                    response = { error: String(error?.message || error) };
                }
                functionResponses.push({ id: call.id, name: call.name, response: typeof response === 'object' ? response : { result: response } });
            }
            send({ toolResponse: { functionResponses } });
        }
        if (message.goAway) handlers.close?.('go_away');
    };

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error('mooncore: the Live service did not answer in time'));
            try { ws.close(); } catch {}
        }, connectTimeoutMs);
        timer.unref?.();

        const session = {
            /** 16-bit little-endian PCM at 16 kHz. */
            sendAudio(pcm) {
                return send({ realtimeInput: { audio: { data: Buffer.from(pcm).toString('base64'), mimeType: `audio/pcm;rate=${INPUT_RATE}` } } });
            },
            sendText(text) {
                return send({ realtimeInput: { text } });
            },
            close() {
                if (closed) return;
                closed = true;
                try { ws.close(); } catch {}
            }
        };

        ws.addEventListener('open', () => {
            send({
                setup: {
                    model: model.startsWith('models/') ? model : `models/${model}`,
                    generationConfig: {
                        responseModalities: ['AUDIO'],
                        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
                    },
                    ...(instruction ? { systemInstruction: { parts: [{ text: instruction }] } } : {}),
                    ...(tools?.length ? { tools: [{ functionDeclarations: tools }] } : {}),
                    inputAudioTranscription: {},
                    outputAudioTranscription: {}
                }
            });
        });
        ws.addEventListener('message', (event) => {
            chain = chain
                .then(async () => {
                    const message = JSON.parse(await toText(event.data));
                    if (message.setupComplete && !ready) {
                        ready = true;
                        clearTimeout(timer);
                        resolve(session);
                        return;
                    }
                    await onMessage(message);
                })
                .catch((error) => handlers.error?.(error));
        });
        ws.addEventListener('error', (event) => {
            const error = event?.error instanceof Error ? event.error : new Error(event?.message || 'Live connection error');
            if (!ready) {
                clearTimeout(timer);
                reject(error);
            } else handlers.error?.(error);
        });
        ws.addEventListener('close', (event) => {
            const was = closed;
            closed = true;
            clearTimeout(timer);
            if (!ready) reject(new Error(`mooncore: the Live service closed the connection${event?.reason ? `: ${event.reason}` : ''}`));
            else if (!was) handlers.close?.(event?.reason || 'closed');
        });
    });
}
