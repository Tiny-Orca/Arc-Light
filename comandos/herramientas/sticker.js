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
      if (!buffer?.length) throw new Error('No se pudo descargar el archivo multimedia.');
      if (isImage) {
        await m.reply({ sticker: await stk.fromImage(buffer, meta) });
      } else if (isSticker) {
        await m.reply({ sticker: await stk.addExif(buffer, meta) });
      } else {
        const video = await stk.fromVideo(buffer, meta, !noAudio && !target.msg?.gifPlayback);
        if (video.audio) {
          try {
            await stk.sendAudioSticker(bot.sock, m.chat, video.audio, video.sticker);
          } catch (err) {
            // Degradación elegante: si el envío con audio falla, se manda el sticker mudo.
            console.warn('[sticker] audioStickerMessage falló, se envía sin audio:', err.message);
            await m.reply({ sticker: video.sticker });
            await m.reply(`> ⚠️ No se pudo enviar el audio del sticker (${err.message}). Se envió sin audio.`);
          }
        } else {
          await m.reply({ sticker: video.sticker });
          if (video.warning) await m.reply(`> ⚠️ ${video.warning}`);
        }
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

/** Errores "definitivos" (archivo inválido, demasiado pesado…): no tiene sentido reintentar otra estrategia. */
class StickerError extends Error {}

class Sticker {
  #maxSec = 15;
  #maxBytes = 850 * 1024;
  #exifHeader = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);

  // Flags de entrada para videos "sucios" (timestamps rotos, paquetes corruptos, moov raro…).
  #tolerant = ['-fflags', '+genpts+discardcorrupt', '-err_detect', 'ignore_err', '-analyzeduration', '100M', '-probesize', '100M'];

  // Cada etapa usa un periodo de frame en milisegundos ENTEROS (WebP guarda la duración por frame en ms;
  // con 14 o 18 fps el redondeo acumulaba deriva respecto al audio). 50ms=20fps, 60ms≈16.7fps, 70ms≈14.3fps…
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

  #clock(v) {
    const t = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(String(v ?? '').trim());
    return t ? Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]) : null;
  }

  #rate(v) {
    const [n, d] = String(v ?? '').split('/').map(Number);
    return d ? n / d : (n || null);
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

  /** Lee streams/formato sin depender de que ffprobe conozca la duración (webm, videos de WhatsApp sin metadata…). */
  async #probe(file, tolerant = false) {
    const out = await this.#run('ffprobe', [
      '-v', 'error', ...(tolerant ? this.#tolerant : []),
      '-count_packets', '-show_format', '-show_streams', '-of', 'json', file,
    ], 30000);
    const data = JSON.parse(out || '{}');
    const streams = data.streams ?? [];
    const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const audio = streams.find(s => s.codec_type === 'audio');
    if (!video) throw new StickerError('El archivo no contiene video.');
    const fps = this.#rate(video.avg_frame_rate) || this.#rate(video.r_frame_rate);
    const packets = this.#num(video.nb_read_packets);
    const duration = [
      this.#num(video.duration),
      this.#num(data.format?.duration),
      this.#clock(video.tags?.DURATION),
      fps && packets ? packets / fps : null,
    ].find(v => v > 0) ?? null;
    const fileStart = this.#num(data.format?.start_time) ?? 0;
    return {
      video,
      audio,
      duration,
      fileStart,
      vStart: this.#num(video.start_time) ?? fileStart,
      label: `${video.codec_name} ${video.width}x${video.height}`,
    };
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

  /**
   * Estrategia 3: reconstruye el video a un contenedor limpio SIN libx264 (MJPEG + PCM en NUT).
   * Se conservan los timestamps originales (no se hace setpts) para que la relación audio/video no cambie;
   * después se vuelve a sondear el archivo resultante.
   */
  async #rebuild(raw, dir, info) {
    const clean = path.join(dir, 'clean.nut');
    await this.#ffmpeg([
      ...this.#tolerant, '-i', raw,
      '-map', `0:${info.video.index}`, '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
      '-vf', 'fps=30,scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1',
      '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p',
      '-c:a', 'pcm_s16le', '-ar', '48000',
      '-t', String(this.#maxSec + 1), '-f', 'nut', clean,
    ], 120000);
    await this.#assertFile(clean, 'el video intermedio');
    return { name: 'reconstruido', file: clean, pre: [], info: await this.#probe(clean) };
  }

  async #toWebp(src, out, { period, quality, size }) {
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
      ...src.pre, '-i', src.file,
      '-map', `0:${src.info.video.index}`, '-an', '-sn', '-dn', '-map_metadata', '-1',
      '-t', String(this.#maxSec), '-vf', vf,
      '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '4', '-q:v', String(quality),
      '-loop', '0', '-preset', 'picture', '-f', 'webp', out,
    ], 120000);
    await this.#assertFile(out, 'el WebP');
  }

  /** Baja calidad/fps/tamaño por etapas hasta entrar en el límite de bytes. */
  async #fit(src, dir, meta) {
    const out = path.join(dir, `output-${src.name}.webp`);
    for (const stage of this.#stages) {
      await this.#toWebp(src, out, stage);
      const sticker = await this.addExif(await fs.readFile(out), meta);
      if (sticker.length <= this.#maxBytes) return sticker;
    }
    throw new StickerError('El video es demasiado complejo para crear un sticker dentro del límite de tamaño. Prueba con un video más corto.');
  }

  /**
   * Audio con la MISMA línea de tiempo que el sticker:
   *  - se desplaza con el mismo origen que el video (inicio del stream de video),
   *  - aresample first_pts=0 rellena de silencio si el audio empieza tarde o recorta si empieza antes,
   *  - se fija a la duración REAL del WebP (suma de ANMF) para que audio y animación se repitan juntos.
   */
  async #audio(src, seconds, dir) {
    const out = path.join(dir, 'audio.ogg');
    const shift = Math.max(0, src.info.vStart - src.info.fileStart).toFixed(6);
    const dur = seconds.toFixed(3);
    const filters = [
      `asetpts=PTS-${shift}/TB`,
      'aresample=48000:async=1:first_pts=0',
      'apad',
      `atrim=duration=${dur}`,
      'asetpts=PTS-STARTPTS',
    ].join(',');
    const base = [...src.pre, '-i', src.file, '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1', '-af', filters, '-t', dur, '-ac', '1', '-ar', '48000'];
    let last;
    for (const enc of [['-c:a', 'libopus', '-b:a', '64k'], ['-c:a', 'opus', '-strict', '-2', '-b:a', '64k']]) {
      try {
        await this.#ffmpeg([...base, ...enc, '-f', 'ogg', out]);
        const audio = await fs.readFile(out);
        if (audio.length) return audio;
      } catch (err) {
        last = err;
      }
    }
    throw last ?? new Error('El audio extraído está vacío.');
  }

  async fromVideo(buf, meta, includeAudio) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'arc-sticker-'));
    const raw = path.join(dir, 'raw');
    try {
      await fs.writeFile(raw, buf);

      let info;
      try {
        info = await this.#probe(raw);
      } catch (err) {
        if (err instanceof StickerError) throw err;
        info = await this.#probe(raw, true).catch(() => {
          throw new StickerError(`No se pudo leer el video (¿archivo dañado o formato no soportado?). ${err.message}`);
        });
      }
      if (info.duration && info.duration > this.#maxSec + 1) throw new StickerError('El video no debe durar más de 15 segundos.');

      // Estrategias de entrada: directa → tolerante → reconstruida. La primera que produzca un WebP válido gana.
      const plans = [
        async () => ({ name: 'directo', file: raw, pre: [], info }),
        async () => ({ name: 'tolerante', file: raw, pre: this.#tolerant, info }),
        async () => this.#rebuild(raw, dir, info),
      ];
      let built = null;
      let lastErr = null;
      for (const plan of plans) {
        try {
          const src = await plan();
          built = { src, sticker: await this.#fit(src, dir, meta) };
          break;
        } catch (err) {
          if (err instanceof StickerError) throw err;
          lastErr = err;
          console.warn('[sticker] estrategia fallida:', err.message);
        }
      }
      if (!built) throw new StickerError(`No se pudo procesar el video (${info.label}). ${lastErr?.message ?? ''}`.trim());

      const { src, sticker } = built;
      const seconds = this.#webpSeconds(sticker) || Math.min(info.duration ?? this.#maxSec, this.#maxSec);

      let audio = null;
      let warning = null;
      if (includeAudio && info.audio) {
        if (!src.info.audio) {
          warning = 'No se pudo conservar el audio del video. Sticker enviado sin audio.';
        } else {
          try {
            audio = await this.#audio(src, seconds, dir);
          } catch (err) {
            console.warn('[sticker] audio falló:', err.message);
            warning = `No se pudo extraer el audio (${err.message}). Sticker enviado sin audio.`;
          }
        }
      }
      return { sticker, audio, seconds, warning };
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  // ───────────────────────────── sticker con audio ─────────────────────────────

  #mediaInfo(media) {
    const { url, directPath, mediaKey, fileSha256, fileEncSha256, fileLength, mediaKeyTimestamp } = media;
    return { url, directPath, mediaKey, fileSha256, fileEncSha256, fileLength, mediaKeyTimestamp };
  }

  #domain(mediaKey) {
    return { mediaKeyDomain: 1, e2EeMediaKey: mediaKey };
  }

  async sendAudioSticker(sock, jid, audio, sticker) {
    if (!sock?.waUploadToServer || !sock?.relayMessage) throw new Error('La conexión del bot no permite enviar stickers con audio.');
    if (!('audioStickerMessage' in proto.Message.prototype)) throw new Error('Actualiza bugleys: no soporta audioStickerMessage.');
    const upload = { upload: sock.waUploadToServer };
    const mimetype = 'audio/ogg; codecs=opus';
    const [audioMedia, stickerMedia] = await Promise.all([
      prepareWAMessageMedia({ audio, mimetype }, upload),
      prepareWAMessageMedia({ sticker }, upload),
    ]);
    const a = audioMedia.audioMessage;
    const s = stickerMedia.stickerMessage;
    if (!a || !s) throw new Error('No se pudo preparar el sticker con audio.');

    const message = proto.Message.fromObject({
      messageContextInfo: { messageSecret: crypto.randomBytes(32) },
    });
    message.audioStickerMessage = proto.Message.FutureProofMessage.create({
      message: proto.Message.create({
        stickerMessage: proto.Message.StickerMessage.create({
          ...this.#mediaInfo(s),
          mimetype: 'image/webp',
          width: 512,
          height: 512,
          isAnimated: true,
          stickerSentTs: Date.now(),
          contextInfo: { mediaDomainInfo: this.#domain(s.mediaKey), experienceIds: [13001] },
          audioMessage: proto.Message.AudioMessage.create({
            ...this.#mediaInfo(a),
            mimetype,
            contextInfo: { mediaDomainInfo: this.#domain(a.mediaKey) },
          }),
        }),
      }),
    });
    await sock.relayMessage(jid, message, {});
  }
}
