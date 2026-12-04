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
        if (video.audio) await stk.sendAudioSticker(bot.sock, m.chat, video.audio, video.sticker);
        else await m.reply({ sticker: video.sticker });
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

class Sticker {
  #maxSec = 15;
  #maxBytes = 850 * 1024;
  #exifHeader = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);

  parseArgs(args, personality) {
    const noAudio = args.some(t => t.toLowerCase() === '-noaudio');
    const raw = args.filter(t => t.toLowerCase() !== '-noaudio').join(' ').trim();
    const emoji = personality.emoji('✨');
    if (!raw) return { noAudio, meta: { packname: personality.name, author: personality.name, emoji } };
    const [p, a = ''] = raw.includes('|') ? raw.split('|').map(s => s.trim()) : [raw, ''];
    return { noAudio, meta: { packname: p, author: a, emoji } };
  }

  async #run(command, args) {
    return new Promise((resolve, reject) => {
      const proc = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => proc.kill('SIGKILL'), 60000);
      proc.stdout.on('data', d => { stdout = (stdout + d).slice(-65536); });
      proc.stderr.on('data', d => { stderr = (stderr + d).slice(-65536); });
      proc.on('error', e => { clearTimeout(timer); reject(e); });
      proc.on('close', (code, signal) => {
        clearTimeout(timer);
        if (code !== 0) return reject(new Error(signal ? `${command} terminó por ${signal}` : stderr.trim().slice(-500) || `${command} terminó con código ${code}`));
        resolve(stdout);
      });
    });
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

  async fromImage(buf, meta) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'arc-sticker-'));
    const inp = path.join(dir, 'input');
    const out = path.join(dir, 'output.webp');
    try {
      await fs.writeFile(inp, buf);
      await this.#run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-frames:v', '1', '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1', '-c:v', 'libwebp', '-q:v', '80', out]);
      return await this.addExif(await fs.readFile(out), meta);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  async #normalize(input, output) {
    await this.#run('ffmpeg', [
      '-y', '-v', 'error', '-i', input,
      '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-sn', '-dn',
      '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-af', 'aresample=48000:async=1:first_pts=0,alimiter=limit=0.9:level=false', '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
      '-t', String(this.#maxSec + 1), '-movflags', '+faststart', '-f', 'mp4', output,
    ]);
  }

  async fromVideo(buf, meta, includeAudio) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'arc-sticker-'));
    const raw = path.join(dir, 'raw');
    const inp = path.join(dir, 'clean.mp4');
    const out = path.join(dir, 'output.webp');
    const audioPath = path.join(dir, 'audio.ogg');
    try {
      await fs.writeFile(raw, buf);
      await this.#normalize(raw, inp);
      const details = JSON.parse(await this.#run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,duration,start_time', '-of', 'json', inp]));
      const videoStream = details.streams?.find(s => s.codec_type === 'video');
      if (!videoStream) throw new Error('El archivo no contiene video.');
      const seconds = Number(videoStream.duration || details.format?.duration);
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('No se pudo determinar la duración del video.');
      if (seconds > this.#maxSec + 0.1) throw new Error('El video no debe durar más de 15 segundos.');
      let audio = null;
      const audioStream = details.streams?.find(s => s.codec_type === 'audio');
      if (includeAudio && audioStream) {
        const offset = (Number(audioStream.start_time) || 0) - (Number(videoStream.start_time) || 0);
        const audioFilter = [
          `atrim=start=${Math.max(0, -offset)}`,
          'asetpts=PTS-STARTPTS',
          `adelay=${Math.max(0, Math.round(offset * 1000))}:all=1`,
          'aresample=48000',
          'apad',
          `atrim=duration=${seconds}`,
          'asetpts=PTS-STARTPTS',
        ].join(',');
        await this.#run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-t', String(seconds), '-vn', '-map', '0:a:0', '-map_metadata', '-1', '-af', audioFilter, '-c:a', 'libopus', '-b:a', '64k', '-ac', '1', '-ar', '48000', '-f', 'ogg', audioPath]);
        audio = await fs.readFile(audioPath);
        if (!audio.length) throw new Error('No se pudo extraer el audio del video.');
      }
      const stages = [[20, 70], [20, 50], [18, 35], [16, 24], [14, 14], [12, 8]];
      for (const [fps, quality] of stages) {
        const vf = `setpts=PTS-STARTPTS,fps=${fps}:round=near,hqdn3d=2:2:3:3,scale=512:512:force_original_aspect_ratio=decrease:flags=bicubic,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1`;
        await this.#run('ffmpeg', ['-y', '-v', 'error', '-i', inp, '-t', String(this.#maxSec), '-vf', vf, '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '4', '-q:v', String(quality), '-loop', '0', '-preset', 'picture', '-an', '-vsync', '0', out]);
        const sticker = await this.addExif(await fs.readFile(out), meta);
        if (sticker.length <= this.#maxBytes) return { sticker, audio, seconds };
      }
      throw new Error('El video es demasiado complejo para crear un sticker dentro del límite de tamaño. Prueba con un video más corto.');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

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
