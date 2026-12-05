import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import webp from 'node-webpmux';
import { proto, prepareWAMessageMedia } from 'bugleys';
import config from '../../config.js';

export default {
  name: 's',
  aliases: ['sticker'],
  description: 'Crea stickers de imágenes, videos (con audio o -noaudio) y stickers.',
  async execute(m, { personality, bot, args, prefix }) {
    const target = m.quoted || m;
    const isImage = target.type === 'imageMessage';
    const isVideo = target.type === 'videoMessage';
    const isSticker = target.type === 'stickerMessage';
    if (!isImage && !isVideo && !isSticker) {
      return m.reply(`> ${personality.emoji('🌳')} Responde o envía una imagen, video (máx. 15s) o sticker. Usa *${prefix}s -noaudio* para videos sin audio.`);
    }
    if (isVideo && Number(target.msg?.seconds || 0) > 15) {
      return m.reply(`> ${personality.emoji('🌳')} El video no debe durar más de *15 segundos*.`);
    }
    await m.react('🕓');
    const stk = new Sticker();
    const { noAudio, meta } = stk.parseArgs(args, personality);
    try {
      const buffer = await target.download();
      if (!buffer?.length) throw new StickerError('No se pudo descargar el archivo multimedia.');
      if (isImage) {
        await m.reply({ sticker: await stk.fromImage(buffer, meta) });
      } else if (isSticker) {
        await m.reply({ sticker: await stk.addExif(buffer, meta) });
      } else {
        const video = await stk.fromVideo(buffer, meta, !noAudio && !target.msg?.gifPlayback);
        if (video.audio) {
          try {
            await stk.sendAudioSticker(bot.sock, m.chat, video.audio, video.sticker, video.seconds);
          } catch (err) {
            console.error('[sticker] audio sticker falló, se envía sin audio:', err);
            await m.reply({ sticker: video.sticker });
            await m.reply('> ⚠️ No se pudo enviar el audio del sticker, se envió sin audio.');
          }
        } else {
          await m.reply({ sticker: video.sticker });
          if (video.warning) await m.reply(`> ⚠️ ${video.warning}`);
        }
      }
      await m.react('✅');
    } catch (err) {
      console.error('[sticker] error:', err);
      await m.react('❌');
      // Los detalles técnicos (ffmpeg, etc.) solo van a consola; al usuario solo un mensaje simple.
      await m.reply(err instanceof StickerError ? `> ❎ ${err.message}` : '> ❎ No pude crear el sticker con ese archivo. Prueba con otro.');
    }
  },
};

/** Errores definitivos (archivo inválido, demasiado pesado…): no se reintenta. */
class StickerError extends Error {}

/**
 * Parche de encoders (mismo patrón de los plugins audiosticker que ya funcionan).
 * Sin esto el proto estándar NO serializa:
 *   - Message.audioStickerMessage        (campo 134, FutureProofMessage → tag 1074)
 *   - StickerMessage.audioMessage        (campo 26,  AudioMessage       → tag 210)
 * y WhatsApp recibe un sticker normal, sin audio.
 */
function patchAudioStickerEncoders() {
  const M = proto?.Message;
  if (!M || M.__audioStickerPatched) return;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  if (M.StickerMessage && M.AudioMessage) {
    const prevSticker = M.StickerMessage.encode;
    M.StickerMessage.encode = function (message, writer) {
      const audio = message?.audioMessage;
      const wasOwn = Boolean(audio) && own(message, 'audioMessage');
      if (wasOwn) delete message.audioMessage; // evita que el encoder original lo escriba (duplicado)
      try {
        const w = prevSticker.call(this, message, writer);
        if (audio) M.AudioMessage.encode(audio, w.uint32(210).fork()).ldelim();
        return w;
      } finally {
        if (wasOwn) message.audioMessage = audio;
      }
    };
  }

  const prevMessage = M.encode;
  M.encode = function (message, writer) {
    const asm = message?.audioStickerMessage;
    const wasOwn = Boolean(asm) && own(message, 'audioStickerMessage');
    if (wasOwn) delete message.audioStickerMessage;
    try {
      const w = prevMessage.call(this, message, writer);
      if (asm && M.FutureProofMessage) M.FutureProofMessage.encode(asm, w.uint32(1074).fork()).ldelim();
      return w;
    } finally {
      if (wasOwn) message.audioStickerMessage = asm;
    }
  };

  M.__audioStickerPatched = true;
}

class Sticker {
  #maxSec = 15;
  #maxBytes = 850 * 1024;
  #exifHeader = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);

  // Solo flags de lectura para videos con timestamps/paquetes raros. NO re-codifica nada.
  #tolerant = ['-fflags', '+genpts+discardcorrupt', '-err_detect', 'ignore_err', '-analyzeduration', '100M', '-probesize', '100M'];

  // Periodo por frame en milisegundos ENTEROS: WebP guarda la duración de cada frame en ms,
  // así que con 14 o 18 fps el redondeo se acumulaba y el video se desfasaba del audio.
  #stages = [
    { period: 50, quality: 70, size: 512 },
    { period: 50, quality: 50, size: 512 },
    { period: 60, quality: 38, size: 512 },
    { period: 70, quality: 28, size: 512 },
    { period: 80, quality: 20, size: 448 },
    { period: 100, quality: 12, size: 384 },
    { period: 125, quality: 8, size: 320 },
  ];

  parseArgs(args, personality) {
    const noAudio = args.some(t => t.toLowerCase() === '-noaudio');
    const raw = args.filter(t => t.toLowerCase() !== '-noaudio').join(' ').trim();
    const emoji = personality.emoji('✨');
    if (!raw) return { noAudio, meta: { packname: personality.name, author: personality.name, emoji } };
    const [p, a = ''] = raw.includes('|') ? raw.split('|').map(s => s.trim()) : [raw, ''];
    return { noAudio, meta: { packname: p, author: a, emoji } };
  }

  // ───────────────────────────── utilidades ─────────────────────────────

  #tail(stderr) {
    const lines = stderr.split(/\r?\n|\r/).map(l => l.trim()).filter(l => l && !/^(frame|size)=/.test(l));
    return lines.slice(-4).join(' | ').slice(-400);
  }

  async #run(command, args, timeout = 90000) {
    return new Promise((resolve, reject) => {
      const proc = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; proc.kill('SIGKILL'); }, timeout);
      proc.stdout.on('data', d => { stdout = (stdout + d).slice(-1048576); });
      proc.stderr.on('data', d => { stderr = (stderr + d).slice(-65536); });
      proc.on('error', e => {
        clearTimeout(timer);
        reject(e.code === 'ENOENT' ? new Error(`${command} no está instalado o no está en el PATH.`) : e);
      });
      proc.on('close', (code, signal) => {
        clearTimeout(timer);
        if (code === 0) return resolve(stdout);
        const reason = timedOut ? 'tiempo de espera agotado' : signal ? `terminó por ${signal}` : `terminó con código ${code}`;
        const err = new Error(`${command} ${reason}. ${this.#tail(stderr)}`.trim());
        err.stderr = stderr;
        reject(err);
      });
    });
  }

  #ffmpeg(args, timeout) {
    return this.#run('ffmpeg', ['-hide_banner', '-nostdin', '-nostats', '-v', 'error', '-y', ...args], timeout);
  }

  async #assertFile(file, what) {
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.size) throw new Error(`ffmpeg no generó ${what}.`);
  }

  #num(v) {
    if (v == null || v === 'N/A' || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /** Suma las duraciones reales (ms) de los frames ANMF de un WebP animado. 0 si no es animado. */
  #webpSeconds(buf) {
    if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return 0;
    let off = 12;
    let ms = 0;
    while (off + 8 <= buf.length) {
      const id = buf.toString('ascii', off, off + 4);
      const size = buf.readUInt32LE(off + 4);
      if (id === 'ANMF' && off + 8 + 16 <= buf.length) ms += buf.readUIntLE(off + 8 + 12, 3);
      off += 8 + size + (size & 1);
    }
    return ms / 1000;
  }

  #rate(v) {
    const [n, d] = String(v ?? '').split('/').map(Number);
    return d ? n / d : (n || null);
  }

  /** Primeras líneas del stderr de ffmpeg: ahí está la causa real (el final solo dice "Could not open encoder"). */
  #head(err) {
    return String(err?.stderr ?? err?.message ?? '').split(/\r?\n|\r/).map(l => l.trim()).filter(Boolean).slice(0, 12).join('\n    ');
  }

  /**
   * Sondeo OPCIONAL: solo lee datos (duración, ¿hay audio?, inicio del video). Nunca re-codifica y
   * nunca es fatal: si ffprobe falla se sigue con valores por defecto.
   */
  async #probe(file) {
    try {
      const out = await this.#run('ffprobe', ['-v', 'error', ...this.#tolerant, '-show_format', '-show_streams', '-of', 'json', file], 30000);
      const data = JSON.parse(out || '{}');
      const streams = data.streams ?? [];
      const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
      const audio = streams.find(s => s.codec_type === 'audio');
      const fileStart = this.#num(data.format?.start_time) ?? 0;
      return {
        ok: true,
        hasVideo: Boolean(video),
        hasAudio: Boolean(audio),
        codec: video?.codec_name ?? null,
        fps: this.#rate(video?.avg_frame_rate) || this.#rate(video?.r_frame_rate) || 30,
        duration: [this.#num(video?.duration), this.#num(data.format?.duration)].find(v => v > 0) ?? null,
        vShift: Math.max(0, (this.#num(video?.start_time) ?? fileStart) - fileStart),
        label: video ? `${video.codec_name} ${video.width}x${video.height}` : 'sin video',
      };
    } catch (err) {
      console.warn('[sticker] ffprobe no disponible/falló (se continúa sin él):', err.message);
      return { ok: false, hasVideo: true, hasAudio: true, codec: null, fps: 30, duration: null, vShift: 0, label: 'desconocido' };
    }
  }

  async addExif(webpBuf, { packname = config.botName, author = config.botName, emoji = '✨' } = {}) {
    const json = Buffer.from(JSON.stringify({ 'sticker-pack-name': packname, 'sticker-pack-publisher': author, emojis: [emoji] }));
    const exif = Buffer.concat([this.#exifHeader, json]);
    exif.writeUIntLE(json.length, 14, 4);
    const img = new webp.Image();
    await img.load(webpBuf);
    img.exif = exif;
    return img.save(null);
  }

  // ───────────────────────────── imagen ─────────────────────────────

  async fromImage(buf, meta) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'arc-sticker-'));
    const inp = path.join(dir, 'input');
    const out = path.join(dir, 'output.webp');
    try {
      await fs.writeFile(inp, buf);
      await this.#ffmpeg(['-i', inp, '-frames:v', '1', '-an', '-sn', '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0,setsar=1', '-c:v', 'libwebp', '-q:v', '80', out]);
      await this.#assertFile(out, 'el sticker');
      return await this.addExif(await fs.readFile(out), meta);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  // ───────────────────────────── video ─────────────────────────────

  /** Video original → WebP animado directo (sin pasos intermedios). */
  async #toWebp(raw, out, pre, { period, quality, size }) {
    const vf = [
      'setpts=PTS-STARTPTS',
      `fps=1000/${period}:round=near`,
      `scale=${size}:${size}:force_original_aspect_ratio=decrease:flags=bicubic`,
      'hqdn3d=2:2:3:3',
      'format=rgba',
      'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0',
      'setsar=1',
    ].join(',');
    await this.#ffmpeg([
      ...pre, '-i', raw,
      '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1',
      '-t', String(this.#maxSec), '-vf', vf,
      '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '4', '-q:v', String(quality),
      '-loop', '0', '-preset', 'picture', '-f', 'webp', out,
    ], 120000);
    await this.#assertFile(out, 'el WebP');
  }

  /**
   * Baja fps/calidad/tamaño por etapas hasta entrar en el límite de bytes.
   * En la primera etapa prueba las estrategias de lectura en orden y se queda con la primera que decodifique frames.
   */
  async #fit(plans, dir, meta) {
    const out = path.join(dir, 'output.webp');
    let chosen = null;
    for (const stage of this.#stages) {
      if (!chosen) {
        for (const plan of plans) {
          try {
            const src = await plan.prepare();
            await this.#toWebp(src.file, out, src.pre, stage);
            chosen = src;
            console.log(`[sticker] estrategia de lectura: ${plan.name}`);
            break;
          } catch (err) {
            console.warn(`[sticker] estrategia "${plan.name}" falló:\n    ${this.#head(err)}`);
          }
        }
        if (!chosen) throw new Error('ninguna estrategia de lectura pudo decodificar el video');
      } else {
        await this.#toWebp(chosen.file, out, chosen.pre, stage);
      }
      const sticker = await this.addExif(await fs.readFile(out), meta);
      if (sticker.length <= this.#maxBytes) return { sticker };
    }
    throw new StickerError('El video es demasiado complejo para crear un sticker. Prueba con uno más corto.');
  }

  /**
   * Estrategias de lectura, de la más simple a la más agresiva. NINGUNA recodifica el video:
   *  normal → tolerante (flags) → un solo hilo (decoders que fallan al crear hilos) →
   *  remux (copia de paquetes a un MP4 limpio: arregla edit lists/timestamps) →
   *  stream crudo H.264/HEVC (se salta el contenedor por completo).
   */
  #plans(raw, dir, info) {
    const copy = ['-map', '0:v:0', '-c:v', 'copy', '-an', '-sn', '-dn', '-map_metadata', '-1'];
    const plans = [
      { name: 'normal', prepare: async () => ({ file: raw, pre: [] }) },
      { name: 'tolerante', prepare: async () => ({ file: raw, pre: this.#tolerant }) },
      { name: 'un hilo', prepare: async () => ({ file: raw, pre: ['-threads', '1', ...this.#tolerant] }) },
      {
        name: 'remux',
        prepare: async () => {
          const file = path.join(dir, 'remux.mp4');
          await this.#ffmpeg([...this.#tolerant, '-i', raw, ...copy, '-avoid_negative_ts', 'make_zero', '-f', 'mp4', file]);
          await this.#assertFile(file, 'el remux');
          return { file, pre: [] };
        },
      },
    ];
    const es = { h264: 'h264', hevc: 'hevc' }[info.codec];
    if (es) {
      plans.push({
        name: 'stream crudo',
        prepare: async () => {
          const file = path.join(dir, `video.${es}`);
          await this.#ffmpeg([...this.#tolerant, '-i', raw, ...copy, '-bsf:v', `${es}_mp4toannexb`, '-f', es, file]);
          await this.#assertFile(file, 'el stream de video');
          return { file, pre: ['-f', es, '-framerate', String(Number(info.fps.toFixed(3)))] };
        },
      });
    }
    return plans;
  }

  /**
   * Audio con la MISMA línea de tiempo que el sticker, extraído del video original:
   *  - mismo origen que el video (inicio del stream de video),
   *  - aresample first_pts=0 rellena silencio si el audio empieza tarde / recorta si empieza antes,
   *  - duración = duración REAL del WebP (suma de ANMF) para que audio y animación se repitan juntos.
   */
  async #audio(raw, seconds, vShift, dir) {
    const out = path.join(dir, 'audio.ogg');
    const dur = seconds.toFixed(3);
    const filters = [
      `asetpts=PTS-${vShift.toFixed(6)}/TB`,
      'aresample=48000:async=1:first_pts=0',
      'apad',
      `atrim=duration=${dur}`,
      'asetpts=PTS-STARTPTS',
    ].join(',');
    let last;
    for (const pre of [[], this.#tolerant]) {
      const base = [...pre, '-i', raw, '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1', '-af', filters, '-t', dur, '-ac', '1', '-ar', '48000'];
      for (const enc of [['-c:a', 'libopus', '-b:a', '64k', '-application', 'audio'], ['-c:a', 'opus', '-strict', '-2', '-b:a', '64k']]) {
        try {
          await this.#ffmpeg([...base, ...enc, '-f', 'ogg', out]);
          const audio = await fs.readFile(out);
          if (audio.length > 200) return audio;
          last = new Error('El audio extraído está vacío o es demasiado corto.');
        } catch (err) {
          last = err;
        }
      }
    }
    throw last;
  }

  async fromVideo(buf, meta, includeAudio) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'arc-sticker-'));
    const raw = path.join(dir, 'raw');
    try {
      await fs.writeFile(raw, buf);
      const info = await this.#probe(raw);
      if (info.ok && !info.hasVideo) throw new StickerError('El archivo no contiene video.');
      if (info.duration && info.duration > this.#maxSec + 1) throw new StickerError('El video no debe durar más de 15 segundos.');

      let sticker;
      try {
        ({ sticker } = await this.#fit(this.#plans(raw, dir, info), dir, meta));
      } catch (err) {
        if (err instanceof StickerError) throw err;
        console.error(`[sticker] no se pudo decodificar el video (${info.label}, ${buf.length} bytes):`, err.message);
        throw new StickerError('No se pudo procesar ese video. Prueba con otro.');
      }
      const seconds = this.#webpSeconds(sticker) || Math.min(info.duration ?? this.#maxSec, this.#maxSec);

      let audio = null;
      let warning = null;
      if (includeAudio && info.hasAudio) {
        try {
          audio = await this.#audio(raw, seconds, info.vShift, dir);
        } catch (err) {
          const noAudio = /matches no streams|does not contain any stream/i.test(err.stderr ?? err.message);
          if (!noAudio) {
            console.warn(`[sticker] audio falló:\n    ${this.#head(err)}`);
            warning = 'No se pudo extraer el audio del video, se envió sin audio.';
          }
        }
      }
      return { sticker, audio, seconds, warning };
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  // ───────────────────────────── sticker con audio ─────────────────────────────

  #waveform(seed, length = 64) {
    const wf = Buffer.alloc(length);
    for (let i = 0; i < length; i++) wf[i] = 18 + ((seed?.length ? seed[(i * 19 + 7) % seed.length] : i * 11) % 76);
    return wf;
  }

  /**
   * Mismo mecanismo de los plugins que funcionan:
   *  1) audio como nota de voz (ptt) con `seconds` y waveform,
   *  2) stickerMessage preparado normal + audioMessage adjunto,
   *  3) payload con __proto__ = prepared (stickerMessage queda heredado, no "own", así el encoder
   *     estándar no lo escribe en la raíz) + audioStickerMessage propio.
   */
  async sendAudioSticker(sock, jid, audio, sticker, seconds = 0) {
    if (!sock?.waUploadToServer || !sock?.relayMessage) throw new Error('La conexión del bot no permite enviar stickers con audio.');
    patchAudioStickerEncoders();
    const upload = { upload: sock.waUploadToServer };
    const mimetype = 'audio/ogg; codecs=opus';

    const { audioMessage } = await prepareWAMessageMedia({ audio, mimetype, ptt: true }, upload);
    if (!audioMessage) throw new Error('No se pudo preparar el audio.');
    audioMessage.ptt = true;
    audioMessage.mimetype = mimetype;
    audioMessage.seconds = Math.max(1, Math.min(this.#maxSec, Math.round(seconds || 1)));
    if (!audioMessage.waveform?.length) audioMessage.waveform = this.#waveform(audio);

    const prepared = await prepareWAMessageMedia({ sticker, isAnimated: true }, upload);
    if (!prepared?.stickerMessage) throw new Error('No se pudo preparar el sticker.');
    prepared.stickerMessage.isAnimated = true;
    prepared.stickerMessage.audioMessage = audioMessage;

    await sock.relayMessage(jid, {
      __proto__: prepared,
      audioStickerMessage: { message: prepared },
      messageContextInfo: { messageSecret: crypto.randomBytes(32) },
    }, {});
  }
}
