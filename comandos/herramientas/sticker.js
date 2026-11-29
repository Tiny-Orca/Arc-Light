import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import webp from 'node-webpmux';
import { proto } from 'bugleys';
import config from '../../config.js';

export default {
  name: 's',
  aliases: ['sticker'],
  description: 'Crea stickers de imágenes, videos (con audio o -noaudio) y stickers.',
  async execute(m, { bot, args, prefix }) {
    const target = m.quoted || m;
    const isImage = target.type === 'imageMessage';
    const isVideo = target.type === 'videoMessage';
    const isSticker = target.type === 'stickerMessage';
    if (!isImage && !isVideo && !isSticker) {
      return m.reply(`> 🌳 Responde o envía una imagen, video (máx. 15s) o sticker. Usa *${prefix}s -noaudio* para videos sin audio.`);
    }
    if (isVideo && (target.msg?.seconds || 0) > 15) {
      return m.reply('> 🌳 El video no debe durar más de *15 segundos*.');
    }
    await m.react('🕓');
    const stk = new Sticker();
    const { noAudio, meta } = stk.parseArgs(args);
    try {
      const buffer = await target.download();
      if (!buffer?.length) {
        await m.react('❌');
        return m.reply('> 🌳 No se pudo descargar el archivo multimedia.');
      }
      if (isImage) {
        await m.reply({ sticker: await stk.fromImage(buffer, meta) });
      } else if (isSticker) {
        await m.reply({ sticker: await stk.addExif(buffer, meta) });
      } else {
        const sticker = await stk.fromVideo(buffer, meta);
        const audio = !noAudio && !target.msg?.gifPlayback ? await stk.extractOpus(buffer) : null;
        if (audio) await stk.sendAudioSticker(bot.sock, m.chat, audio, sticker);
        else await m.reply({ sticker });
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
  #rawFields = Symbol.for('arclight.protoRawFields');
  #encodePatched = Symbol.for('arclight.protoEncodePatched');
  #exifHeader = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  #hkdfInfo = { audio: 'WhatsApp Audio Keys', sticker: 'WhatsApp Image Keys' };

  parseArgs(args = []) {
    const noAudio = args.some(t => t.toLowerCase() === '-noaudio');
    const raw = args.filter(t => t.toLowerCase() !== '-noaudio').join(' ').trim();
    if (!raw) return { noAudio, meta: { packname: config.botName, author: config.botName } };
    const [p, a = ''] = raw.includes('|') ? raw.split('|').map(s => s.trim()) : [raw, ''];
    return { noAudio, meta: { packname: p, author: a } };
  }

  #tmp(ext) {
    return path.join(os.tmpdir(), `arc-${crypto.randomBytes(6).toString('hex')}.${ext}`);
  }

  #ffmpeg(args) {
    return new Promise((resolve, reject) => {
      const proc = spawn('ffmpeg', args);
      let err = '';
      const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('ffmpeg timeout')); }, 60_000);
      proc.stderr.on('data', d => { err += d; });
      proc.on('error', e => { clearTimeout(timer); reject(e); });
      proc.on('close', code => {
        clearTimeout(timer);
        if (code !== 0) return reject(new Error(err.slice(-250).trim() || `ffmpeg exit ${code}`));
        resolve();
      });
    });
  }

  async addExif(webpBuf, { packname = config.botName, author = config.botName } = {}) {
    const json = Buffer.from(JSON.stringify({ 'sticker-pack-name': packname, 'sticker-pack-publisher': author, emojis: ['✨'] }), 'utf-8');
    const exif = Buffer.concat([this.#exifHeader, json]);
    exif.writeUIntLE(json.length, 14, 4);
    const img = new webp.Image();
    await img.load(webpBuf);
    img.exif = exif;
    return img.save(null);
  }

  async fromImage(buf, meta) {
    const inp = this.#tmp('bin');
    const out = this.#tmp('webp');
    await fs.writeFile(inp, buf);
    try {
      await this.#ffmpeg(['-y', '-v', 'error', '-i', inp, '-frames:v', '1', '-vf', 'format=rgba,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000', '-c:v', 'libwebp', '-quality', '80', out]);
      return await this.addExif(await fs.readFile(out), meta);
    } finally {
      await Promise.all([fs.unlink(inp).catch(() => {}), fs.unlink(out).catch(() => {})]);
    }
  }

  async fromVideo(buf, meta) {
    const inp = this.#tmp('mp4');
    const out = this.#tmp('webp');
    await fs.writeFile(inp, buf);
    try {
      await this.#ffmpeg(['-y', '-v', 'error', '-i', inp, '-t', String(this.#maxSec), '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,fps=12,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000', '-vcodec', 'libwebp', '-lossless', '0', '-compression_level', '6', '-q:v', '45', '-loop', '0', '-preset', 'default', '-an', '-vsync', '0', out]);
      return await this.addExif(await fs.readFile(out), meta);
    } finally {
      await Promise.all([fs.unlink(inp).catch(() => {}), fs.unlink(out).catch(() => {})]);
    }
  }

  async extractOpus(buf) {
    const inp = this.#tmp('mp4');
    const out = this.#tmp('ogg');
    await fs.writeFile(inp, buf);
    try {
      await this.#ffmpeg(['-y', '-v', 'error', '-i', inp, '-t', String(this.#maxSec), '-vn', '-map', '0:a:0', '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', '-f', 'ogg', out]);
      const audio = await fs.readFile(out);
      return audio.length ? audio : null;
    } catch (err) {
      if (/matches no streams|does not contain any stream|Output file does not contain/i.test(err.message)) return null;
      throw err;
    } finally {
      await Promise.all([fs.unlink(inp).catch(() => {}), fs.unlink(out).catch(() => {})]);
    }
  }

  #patchProto() {
    if (proto.Message.encode[this.#encodePatched]) return;
    const orig = proto.Message.encode;
    const sym = this.#rawFields;
    const patched = function (msg, writer) {
      const out = orig.call(this, msg, writer);
      if (msg?.[sym]) for (const [f, b] of msg[sym]) out.uint32(f * 8 + 2).bytes(b);
      return out;
    };
    patched[this.#encodePatched] = true;
    proto.Message.encode = patched;
  }

  #varint(n) {
    const out = [];
    while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); }
    out.push(n);
    return Buffer.from(out);
  }

  #ld(field, body) {
    return Buffer.concat([this.#varint(field * 8 + 2), this.#varint(body.length), body]);
  }

  #domainInfo(key) {
    return this.#ld(74, Buffer.concat([Buffer.from([0x08, 0x01]), this.#ld(2, key)]));
  }

  async #upload(sock, plain, kind) {
    const mediaKey = crypto.randomBytes(32);
    const keys = Buffer.from(crypto.hkdfSync('sha256', mediaKey, Buffer.alloc(32), this.#hkdfInfo[kind], 112));
    const iv = keys.subarray(0, 16);
    const cipher = crypto.createCipheriv('aes-256-cbc', keys.subarray(16, 48), iv);
    const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
    const mac = crypto.createHmac('sha256', keys.subarray(48, 80)).update(iv).update(enc).digest().subarray(0, 10);
    const file = Buffer.concat([enc, mac]);
    const fileEncSha256 = crypto.createHash('sha256').update(file).digest();
    const tmp = this.#tmp('enc');
    await fs.writeFile(tmp, file);
    try {
      const res = await sock.waUploadToServer(tmp, { fileEncSha256B64: fileEncSha256.toString('base64'), mediaType: kind });
      if (!res?.directPath) throw new Error(`Error al subir ${kind}`);
      return {
        url: res.mediaUrl || `https://mmg.whatsapp.net${res.directPath}`,
        directPath: res.directPath,
        mediaKey,
        fileEncSha256,
        fileSha256: crypto.createHash('sha256').update(plain).digest(),
        fileLength: plain.length,
        mediaKeyTimestamp: Math.floor(Date.now() / 1000),
      };
    } finally {
      fs.unlink(tmp).catch(() => {});
    }
  }

  async sendAudioSticker(sock, jid, audio, sticker) {
    this.#patchProto();
    const [a, s] = await Promise.all([this.#upload(sock, audio, 'audio'), this.#upload(sock, sticker, 'sticker')]);
    const audioBytes = Buffer.concat([
      Buffer.from(proto.Message.AudioMessage.encode(proto.Message.AudioMessage.create({ ...a, mimetype: 'audio/ogg; codecs=opus' })).finish()),
      this.#ld(17, this.#domainInfo(a.mediaKey)),
    ]);
    const stickerBytes = Buffer.concat([
      Buffer.from(proto.Message.StickerMessage.encode(proto.Message.StickerMessage.create({ ...s, mimetype: 'image/webp', width: 512, height: 512, isAnimated: true, stickerSentTs: Date.now() })).finish()),
      this.#ld(17, Buffer.concat([this.#domainInfo(s.mediaKey), this.#ld(82, this.#varint(13001))])),
    ]);
    const message = proto.Message.create({ messageContextInfo: { messageSecret: crypto.randomBytes(32) } });
    message[this.#rawFields] = [[134, this.#ld(1, this.#ld(26, Buffer.concat([stickerBytes, this.#ld(26, audioBytes)])))]];
    const messageId = `ARC_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
    await sock.relayMessage(jid, message, { messageId });
  }
}
