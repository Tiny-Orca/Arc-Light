import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const DEFAULT_VIDEO_URL = 'https://u.pone.rs/qhqcfwdg.mp4';
export const DEFAULT_AUDIO_QUERY = 'rick astley never gonna give you up';
export const DEFAULT_PIN_QUERY = 'anime aesthetic';

const isAud = (b, i) =>
  b[i] === 0 &&
  b[i + 1] === 0 &&
  ((b[i + 2] === 1 && (b[i + 3] & 0x1f) === 9) ||
    (b[i + 2] === 0 && b[i + 3] === 1 && (b[i + 4] & 0x1f) === 9));

const findAud = (b, from) => {
  for (let i = from; i <= b.length - 5; i++) {
    if (isAud(b, i)) return i;
  }
  return -1;
};

/** Splits an H.264 Annex-B byte stream into access units at NAL type 9 (AUD) boundaries. */
export async function* splitH264AccessUnits(chunks) {
  let buf = Buffer.alloc(0);
  for await (const chunk of chunks) {
    buf = Buffer.concat([buf, chunk]);
    for (let start = findAud(buf, 0); start !== -1; start = 0) {
      const next = findAud(buf, start + 4);
      if (next === -1) break;
      yield buf.subarray(start, next);
      buf = buf.subarray(next);
    }
  }
  if (buf.length) yield buf;
}

export async function fetchPinImage(query = DEFAULT_PIN_QUERY, apiFn = globalThis.api) {
  if (typeof apiFn !== 'function') throw new Error('API global no disponible.');
  const res = await apiFn('/pin', { q: query });
  if (!res.ok) throw new Error(`API /pin respondió ${res.status}`);
  const data = await res.json();
  const images = (data?.results || []).filter((r) => r?.descarga && (!r.tipo || r.tipo === 'imagen'));
  if (!data?.status || !images.length) {
    throw new Error(`No se encontraron imágenes en Pinterest para "${query}".`);
  }
  return images[0].descarga;
}

export async function downloadToTemp(url, ext = '.bin', fetchFn = fetch) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Error descargando media (${res.status})`);
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length) throw new Error('El archivo descargado está vacío.');
  const filePath = join(tmpdir(), `arclight-testcall-${randomBytes(6).toString('hex')}${ext}`);
  await writeFile(filePath, data);
  return {
    filePath,
    cleanup: async () => {
      await unlink(filePath).catch(() => {});
    },
  };
}

export async function fetchYtAudio(query = DEFAULT_AUDIO_QUERY, apiFn = globalThis.api, fetchFn = fetch) {
  if (typeof apiFn !== 'function') throw new Error('API global no disponible.');
  const searchRes = await apiFn('/yt', { q: query });
  if (!searchRes.ok) throw new Error(`API /yt respondió ${searchRes.status}`);
  const searchData = await searchRes.json();
  const videos = searchData?.results?.videos || (Array.isArray(searchData?.results) ? searchData.results : []);
  const first = videos[0];
  const videoUrl = first?.url || first?.link;
  if (!searchData?.status || !videoUrl) {
    throw new Error(`No se encontraron resultados en YouTube para "${query}".`);
  }

  const dlRes = await apiFn('/yta', { url: videoUrl, quality: '128' }, { timeout: 180000 });
  if (!dlRes.ok) throw new Error(`API /yta respondió ${dlRes.status}`);
  const dlData = await dlRes.json();
  const audioUrl = dlData?.url || dlData?.downloadUrl || dlData?.result?.url || dlData?.result?.downloadUrl;
  if (!audioUrl) {
    throw new Error(dlData?.error || 'No se pudo obtener el enlace de audio MP3 desde /yta.');
  }

  const temp = await downloadToTemp(audioUrl, '.mp3', fetchFn);
  return {
    ...temp,
    title: first.title || query,
  };
}

async function getFfmpegPath() {
  try {
    const mod = await import('ffmpeg-static');
    return mod.default || 'ffmpeg';
  } catch {
    return 'ffmpeg';
  }
}

async function waitForCallActive(calls, callId, signal) {
  const current = calls.voip.getCall(callId);
  if (!current || !calls.events || current.stateData?.state === 'active') return Boolean(current);

  return await new Promise((resolve) => {
    const cleanup = () => {
      calls.events?.off?.('voip_call_state', onState);
      calls.events?.off?.('voip_call_ended', onEnded);
      signal?.removeEventListener?.('abort', onAbort);
    };
    const onState = (call) => {
      if (call?.callId !== callId) return;
      if (call.stateData?.state === 'active') {
        cleanup();
        resolve(true);
      }
    };
    const onEnded = (call) => {
      if (call?.callId !== callId) return;
      cleanup();
      resolve(false);
    };
    const onAbort = () => {
      cleanup();
      resolve(false);
    };
    calls.events?.on?.('voip_call_state', onState);
    calls.events?.on?.('voip_call_ended', onEnded);
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

export async function boostAudioVolume(inputPath, { ffmpegBin, gain = '3.5' } = {}) {
  const bin = ffmpegBin || (await getFfmpegPath());
  const outPath = join(tmpdir(), `arclight-boost-${randomBytes(6).toString('hex')}.wav`);
  const ok = await new Promise((resolve) => {
    const ff = spawn(
      bin,
      [
        '-v',
        'error',
        '-y',
        '-i',
        inputPath,
        '-vn',
        '-af',
        `volume=${gain},alimiter=limit=0.98:attack=5:release=50`,
        '-ac',
        '1',
        '-ar',
        '16000',
        outPath,
      ],
      { stdio: ['ignore', 'ignore', 'ignore'] }
    );
    ff.on('error', () => resolve(false));
    ff.on('close', (code) => resolve(code === 0));
  });
  if (!ok) {
    await unlink(outPath).catch(() => {});
    return { filePath: inputPath, cleanup: async () => {} };
  }
  return {
    filePath: outPath,
    cleanup: async () => {
      await unlink(outPath).catch(() => {});
    },
  };
}

export async function streamVideoToCall(
  calls,
  callId,
  sourcePath,
  { fps = 24, maxSide = 960, isImage = false, signal, ffmpegBin } = {}
) {
  const bin = ffmpegBin || (await getFfmpegPath());
  const ff = spawn(
    bin,
    [
      '-v',
      'error',
      ...(isImage ? ['-loop', '1'] : ['-stream_loop', '-1']),
      '-i',
      sourcePath,
      '-an',
      '-vf',
      `scale='if(gt(iw,ih),min(${maxSide},iw),-2)':'if(gt(iw,ih),-2,min(${maxSide},ih))',fps=${fps},format=yuv420p`,
      '-c:v',
      'libx264',
      '-profile:v',
      'baseline',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-maxrate',
      '950k',
      '-bufsize',
      '1600k',
      '-bf',
      '0',
      '-threads',
      '2',
      '-x264-params',
      `aud=1:keyint=${fps}:repeat-headers=1`,
      '-f',
      'h264',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], signal }
  );

  let spawnErr = null;
  ff.on('error', (err) => {
    if (err?.name !== 'AbortError') spawnErr = err;
  });

  let stderr = '';
  ff.stderr.on('data', (d) => {
    if (stderr.length < 1024) stderr += d.toString();
  });

  const ready = await waitForCallActive(calls, callId, signal);
  if (!ready || signal?.aborted) {
    ff.kill();
    if (spawnErr) throw new Error(`ffmpeg error: ${spawnErr.message}`);
    return;
  }

  let t0 = 0;
  let frame = 0;
  try {
    for await (const au of splitH264AccessUnits(ff.stdout)) {
      if (signal?.aborted || !calls.voip.getCall(callId)) break;
      if (frame === 0) t0 = Date.now();
      const wait = t0 + (frame * 1000) / fps - Date.now();
      if (wait > 0) {
        try {
          await sleep(wait, undefined, { signal });
        } catch {
          break;
        }
      }
      if (signal?.aborted || !calls.voip.getCall(callId)) break;
      calls.voip.feedLiveVideo(callId, au, Math.round((frame * 1e6) / fps));
      frame++;
    }
    if (spawnErr) throw new Error(`ffmpeg error: ${spawnErr.message}`);
    if (frame === 0 && !signal?.aborted && stderr.trim()) {
      throw new Error(`ffmpeg H.264 falló: ${stderr.trim().slice(0, 200)}`);
    }
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) return;
    if (spawnErr) throw new Error(`ffmpeg error: ${spawnErr.message}`);
    throw err;
  } finally {
    ff.kill();
  }
}
