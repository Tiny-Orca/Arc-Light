import { Readable } from 'stream';
import { setTimeout as sleep } from 'timers/promises';

const API_BASE = 'https://intapi.duckdns.org';
const CODEX_BASE = 'https://codex.authapi.dev/v1/audio';
const CODEX_KEY = process.env.CODEX_STT_KEY || 'cxa_j46UoXOFdO5-W9udVlDKaK-650gUa4Rl';
const STT_URL = `${CODEX_BASE}/transcriptions`;
const TTS_URL = `${CODEX_BASE}/speech`;
const STT_MODEL = 'codex-transcribe';
const TTS_MODEL = 'codex-tts';
const CODEX_VOICE = process.env.CODEX_TTS_VOICE || 'cedar';
const RATE = 16000;
const FRAME_BYTES = 1920; // 60ms @ 16kHz mono s16le
const VAD_RMS = 0.009;
const SILENCE_MS = 950;
const MIN_SPEECH_MS = 350;
const MAX_SPEECH_MS = 12000;
const ECHO_TAIL_MS = 350;
const IDLE_TIMEOUT_MS = 180000;
const HALLUCINATIONS = /^(gracias por ver.*|subt[íi]tulos.*|suscr[íi]bete.*|m[úu]sica|aplausos|\[.*\]|\(.*\)|\.+|\s*)$/i;

export function pcmToWav(pcm, sampleRate = RATE) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function normalizePcm(pcm) {
  const n = pcm.length >> 1;
  const pad = Math.round(RATE * 0.25);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(pcm.readInt16LE(i * 2));
    if (a > peak) peak = a;
  }
  const gain = peak > 500 && peak < 23000 ? Math.min(8, 28000 / peak) : 1;
  const out = Buffer.alloc((n + pad * 2) * 2);
  for (let i = 0; i < n; i++) {
    const v = Math.round(pcm.readInt16LE(i * 2) * gain);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, v)), (pad + i) * 2);
  }
  return out;
}

export function wavToPcm16k(wav) {
  if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') {
    throw new Error('WAV inválido de Piper TTS.');
  }
  let channels = 1, srcRate = RATE, bits = 16, dataOffset = 44, dataSize = wav.length - 44;
  for (let off = 12; off + 8 <= wav.length;) {
    const id = wav.toString('ascii', off, off + 4);
    const size = wav.readUInt32LE(off + 4);
    if (id === 'fmt ' && off + 24 <= wav.length) {
      channels = wav.readUInt16LE(off + 10);
      srcRate = wav.readUInt32LE(off + 12);
      bits = wav.readUInt16LE(off + 22);
    } else if (id === 'data') {
      dataOffset = off + 8;
      dataSize = Math.min(size, wav.length - dataOffset);
      break;
    }
    off += 8 + size + (size & 1);
  }
  if (bits !== 16) throw new Error(`WAV no soportado (${bits}-bit).`);

  const srcFrames = Math.floor(dataSize / (2 * channels));
  const mono = new Int16Array(srcFrames);
  for (let i = 0; i < srcFrames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += wav.readInt16LE(dataOffset + (i * channels + c) * 2);
    mono[i] = Math.round(sum / channels);
  }
  if (srcRate === RATE) return Buffer.from(mono.buffer, mono.byteOffset, mono.byteLength);

  const dstFrames = Math.max(1, Math.round(srcFrames * RATE / srcRate));
  const out = Buffer.alloc(dstFrames * 2);
  const ratio = srcRate / RATE;
  for (let i = 0; i < dstFrames; i++) {
    const pos = i * ratio;
    const idx = Math.min(srcFrames - 1, Math.floor(pos));
    const next = Math.min(srcFrames - 1, idx + 1);
    const val = Math.round(mono[idx] + (mono[next] - mono[idx]) * (pos - idx));
    out.writeInt16LE(Math.max(-32768, Math.min(32767, val)), i * 2);
  }
  return out;
}

export function cleanSpeechText(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`~#>\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

export async function transcribeAudio(pcmOrWav, opts = {}) {
  const wav = Buffer.isBuffer(pcmOrWav) && pcmOrWav.toString('ascii', 0, 4) === 'RIFF'
    ? pcmOrWav
    : pcmToWav(normalizePcm(pcmOrWav), RATE);
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'recording.wav');
  form.append('model', STT_MODEL);
  form.append('language', opts.language || 'es');
  const res = await (opts.fetch || fetch)(STT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${opts.apiKey || CODEX_KEY}` },
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`STT respondió ${res.status}`);
  const data = await res.json();
  const text = String(data?.text || '').trim();
  return HALLUCINATIONS.test(text) ? '' : text;
}

async function raceOk(factories, timeoutMs = 30000) {
  const controllers = factories.map(() => new AbortController());
  const timer = setTimeout(() => controllers.forEach(c => c.abort()), timeoutMs);
  try {
    return await Promise.any(factories.map((fn, i) =>
      fn(controllers[i].signal).then(val => {
        controllers.forEach((c, j) => { if (j !== i) c.abort(); });
        return val;
      })
    ));
  } finally {
    clearTimeout(timer);
  }
}

export async function askChatGpt(history, userText, opts = {}) {
  const base = opts.apiBase || globalThis.config?.apiUrl || API_BASE;
  const ctx = history.slice(-6).map(h => `${h.role}: ${h.text}`).join('\n');
  const prompt = [
    'Eres un asistente de voz en una llamada grupal de WhatsApp. Responde en español, natural y breve (máximo 2 oraciones cortas), sin markdown ni emojis.',
    opts.systemPrompt || '',
    ctx ? `Conversación reciente:\n${ctx}` : '',
    `Usuario: ${userText}`,
    'Asistente:',
  ].filter(Boolean).join('\n');

  const doFetch = opts.fetch || fetch;
  const query = new URLSearchParams({ q: prompt });
  const askEndpoint = endpoint => async signal => {
    const res = await doFetch(`${base}${endpoint}?${query}`, { signal });
    if (!res.ok) throw new Error(`${endpoint} respondió ${res.status}`);
    const data = await res.json();
    const out = cleanSpeechText(data?.text || '');
    if (!out) throw new Error(`${endpoint} devolvió texto vacío`);
    return out;
  };

  return raceOk([askEndpoint('/duckai'), askEndpoint('/chatgpt')], 30000);
}

export async function synthesizePiper(text, opts = {}) {
  const clean = cleanSpeechText(text);
  if (!clean) throw new Error('Texto vacío para TTS.');
  const base = opts.apiBase || globalThis.config?.apiUrl || API_BASE;
  const doFetch = opts.fetch || fetch;
  const isPiperVoice = opts.voice && /[_-]/.test(opts.voice);
  const codexVoice = opts.codexVoice || (!isPiperVoice && opts.voice) || CODEX_VOICE;
  const piperVoice = (isPiperVoice && opts.voice) || process.env.PIPER_VOICE || 'es_MX-ald-medium';

  const checkWav = async (res, label) => {
    if (!res.ok) throw new Error(`${label} respondió ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length <= 44 || buf.toString('ascii', 0, 4) !== 'RIFF') {
      throw new Error(`${label} devolvió WAV inválido`);
    }
    return buf;
  };

  const codexTts = async signal => {
    const res = await doFetch(TTS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.apiKey || CODEX_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: TTS_MODEL, input: clean, voice: codexVoice, response_format: 'wav' }),
      signal,
    });
    return checkWav(res, 'codex-tts');
  };

  const piperTts = async signal => {
    const res = await doFetch(`${base}/api/piper/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean, voice: piperVoice, speed: opts.speed ?? 1.0 }),
      signal,
    });
    return checkWav(res, 'piper-tts');
  };

  return raceOk([codexTts, piperTts], 30000);
}

function pcmRms(buf) {
  const samples = buf.length >> 1;
  if (!samples) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length - 1; i += 2) {
    const s = buf.readInt16LE(i) / 32768;
    sum += s * s;
  }
  return Math.sqrt(sum / samples);
}

export async function runGroupVoiceAgent({
  call,
  audioPlayer,
  createAudioResource,
  StreamType,
  AudioPlayerStatus,
  CallStatus,
  signal,
  greeting = 'Hola grupo, ya estoy conectado. ¿En qué les puedo ayudar?',
  voice,
  systemPrompt,
  transcribe = transcribeAudio,
  ask = askChatGpt,
  synthesize = synthesizePiper,
}) {
  const history = [];
  let speaking = false;
  let lastSpokeEnd = 0;
  let lastActivity = Date.now();
  let processing = false;
  const queue = [];

  const isEnded = () => signal?.aborted || call.state.status === CallStatus.Ended;

  async function speakText(text) {
    if (!text || isEnded()) return;
    speaking = true;
    try {
      const wav = await synthesize(text, { voice });
      if (isEnded()) return;
      const pcm = wavToPcm16k(wav);
      const resource = createAudioResource(Readable.from([pcm]), { inputType: StreamType.Raw });
      const deadline = Date.now() + 10000;
      while (!resource.readable && !resource.ended && !resource.error && !isEnded()) {
        if (Date.now() > deadline) break;
        await sleep(20);
      }
      if (resource.error || !resource.readable || isEnded()) {
        resource.destroy?.();
        return;
      }
      audioPlayer.play(resource);
      while (audioPlayer.state.status !== AudioPlayerStatus.Idle && !isEnded()) {
        await sleep(50);
      }
      resource.destroy?.();
    } finally {
      speaking = false;
      lastSpokeEnd = Date.now();
      lastActivity = Date.now();
    }
  }

  async function drainQueue() {
    if (processing) return;
    processing = true;
    try {
      while (queue.length && !isEnded()) {
        const pcm = queue.shift();
        try {
          const transcript = await transcribe(pcm, { language: 'es' });
          if (!transcript || isEnded()) continue;
          lastActivity = Date.now();
          const reply = await ask(history, transcript, { systemPrompt });
          if (!reply || isEnded()) continue;
          history.push({ role: 'Usuario', text: transcript }, { role: 'Asistente', text: reply });
          if (history.length > 12) history.splice(0, history.length - 12);
          await speakText(reply);
        } catch (err) {
          console.error('[CallAgent]', err?.message || err);
        }
      }
    } finally {
      processing = false;
    }
  }

  const rx = call.receiver?.subscribe?.();
  if (!rx) throw new Error('La llamada no expone receptor de audio.');

  let inSpeech = false;
  let loudStreak = 0;
  let silenceMs = 0;
  let speechMs = 0;
  let preRoll = [];
  let chunks = [];

  const flushUtterance = () => {
    if (speechMs >= MIN_SPEECH_MS && chunks.length) {
      if (queue.length < 2) queue.push(Buffer.concat(chunks));
      drainQueue();
    }
    inSpeech = false;
    loudStreak = 0;
    silenceMs = 0;
    speechMs = 0;
    chunks = [];
  };

  rx.on('data', chunk => {
    if (isEnded() || !Buffer.isBuffer(chunk) || !chunk.length) return;
    if (speaking || Date.now() - lastSpokeEnd < ECHO_TAIL_MS) {
      if (inSpeech) flushUtterance();
      preRoll = [];
      return;
    }
    const ms = (chunk.length / FRAME_BYTES) * 60;
    const loud = pcmRms(chunk) >= VAD_RMS;
    if (!inSpeech) {
      preRoll.push(chunk);
      if (preRoll.length > 6) preRoll.shift();
      if (loud) {
        loudStreak++;
        if (loudStreak >= 2) {
          inSpeech = true;
          chunks = [...preRoll];
          preRoll = [];
          speechMs = chunks.reduce((a, b) => a + (b.length / FRAME_BYTES) * 60, 0);
          silenceMs = 0;
          lastActivity = Date.now();
        }
      } else {
        loudStreak = 0;
      }
      return;
    }

    chunks.push(chunk);
    speechMs += ms;
    silenceMs = loud ? 0 : silenceMs + ms;
    if (silenceMs >= SILENCE_MS || speechMs >= MAX_SPEECH_MS) flushUtterance();
  });

  try {
    await speakText(greeting);
    while (!isEnded() && Date.now() - lastActivity < IDLE_TIMEOUT_MS) {
      await sleep(150);
    }
  } finally {
    rx.destroy();
    audioPlayer.stop();
  }
}
