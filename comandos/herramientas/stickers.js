import crypto from 'crypto';
import fs from 'fs/promises';
import zlib from 'zlib';
import sharp from 'sharp';
import webp from 'node-webpmux';
import {
  proto,
  encryptedStream,
  generateWAMessageFromContent,
  MEDIA_PATH_MAP,
  MEDIA_HKDF_KEY_MAPPING,
} from 'bugleys';

MEDIA_PATH_MAP['sticker-pack'] ??= '/mms/sticker-pack';
MEDIA_HKDF_KEY_MAPPING['sticker-pack'] ??= 'Sticker Pack';

const MAX_STICKERS = 15;

const buildExif = (packName, publisher) => {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': crypto.randomUUID(),
    'sticker-pack-name': packName,
    'sticker-pack-publisher': publisher,
    emojis: ['🍁'],
  }));
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  header.writeUInt32LE(json.length, 14);
  return Buffer.concat([header, json]);
};

const buildZip = entries => {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += 30 + nameBuf.length + data.length;
  }
  const cdSize = centrals.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
};

const toSticker = async (url, packName, publisher, animated = false) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) return null;
  let buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) return null;
  if (!animated) {
    buf = await sharp(buf, { animated: true })
      .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 80 })
      .toBuffer();
  }
  const img = new webp.Image();
  await img.load(buf);
  img.exif = buildExif(packName, publisher);
  const data = await img.save(null);
  const hash = crypto.createHash('sha256').update(data).digest('hex');
  return { fileName: `${hash}.webp`, data, isAnimated: Boolean(animated) };
};

const makeTrayIcon = async (iconUrl, fallbackBuf) => {
  let raw = fallbackBuf;
  if (iconUrl) {
    try {
      const res = await fetch(iconUrl, { signal: AbortSignal.timeout(15000) });
      if (res.ok) raw = Buffer.from(await res.arrayBuffer());
    } catch {}
  }
  return sharp(raw).resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
};

const uploadEncrypted = async (sock, buf, mediaType) => {
  const enc = await encryptedStream(buf, mediaType);
  try {
    const up = await sock.waUploadToServer(enc.encFilePath, {
      fileEncSha256B64: enc.fileEncSha256.toString('base64'),
      mediaType,
    });
    return { ...enc, directPath: up.directPath };
  } finally {
    await fs.unlink(enc.encFilePath).catch(() => {});
  }
};

const parseSource = (args, text) => {
  let source = null;
  const rest = [];
  for (const a of args) {
    const low = a.toLowerCase();
    if (low === '--stickerly' || low === '--stickeryly') source = 'stickerly';
    else if (low === '--getstickerpack' || low === '--gsp') source = 'getstickerpack';
    else if (low === '--tiktok' || low === '--tt') source = 'tiktok';
    else rest.push(a);
  }
  const query = rest.join(' ').trim();
  if (!source) source = /tiktok\.com/i.test(query || text) ? 'tiktok' : 'getstickerpack';
  return { source, query };
};

export default {
  name: 'stickers',
  aliases: ['stickerpack', 'spack'],
  description: 'Busca stickers en Sticker.ly, GetStickerPack o TikTok y los envía en paquete de stickers.',
  async execute(m, { personality, bot, args, text, prefix }) {
    const { source, query } = parseSource(args, text);
    if (!query) {
      return m.reply(
        `> ${personality.emoji('🌳')} *Uso de ${prefix}stickers*\n` +
        `• *${prefix}stickers --stickerly <búsqueda>*\n` +
        `• *${prefix}stickers --getstickerpack <búsqueda>*\n` +
        `• *${prefix}stickers --tiktok <enlace>*`
      );
    }
    if (source === 'tiktok' && !/tiktok\.com/i.test(query)) {
      return m.reply(`> ${personality.emoji('🌳')} Para *--tiktok* debes enviar el enlace de un video de TikTok.`);
    }

    await m.react('🕓');
    try {
      let packName = query;
      let publisher = globalThis.botName || 'ArcLight';
      let iconUrl = null;
      let rawItems = [];

      if (source === 'stickerly') {
        const res = await api('/stickerly', { q: query });
        if (!res.ok) throw new Error(`API respondió ${res.status}`);
        const data = await res.json();
        const pack = data?.data?.find(p => p.stickers?.length);
        if (!data?.status || !pack) throw new Error(`No se encontraron packs en Sticker.ly para: "${query}"`);
        packName = pack.titulo || query;
        publisher = pack.autor || publisher;
        iconUrl = pack.icono || null;
        rawItems = pack.stickers.slice(0, MAX_STICKERS).map(url => ({ url, animated: Boolean(pack.animado) }));
      } else if (source === 'getstickerpack') {
        const res = await api('/stickers', { q: query });
        if (!res.ok) throw new Error(`API respondió ${res.status}`);
        const data = await res.json();
        const pack = data?.data?.find(p => p.stickers?.length);
        if (!data?.status || !pack) throw new Error(`No se encontraron packs en GetStickerPack para: "${query}"`);
        packName = pack.titulo || query;
        publisher = pack.autor || publisher;
        iconUrl = pack.icono || null;
        rawItems = pack.stickers.slice(0, MAX_STICKERS).map(url => ({ url, animated: false }));
      } else {
        const res = await api('/ttstickers', { url: query, limit: MAX_STICKERS });
        if (!res.ok) throw new Error(`API respondió ${res.status}`);
        const data = await res.json();
        const list = (data?.data || []).slice(0, MAX_STICKERS);
        if (!data?.status || !list.length) throw new Error('No se encontraron stickers en ese video de TikTok.');
        packName = 'TikTok Stickers';
        rawItems = list.map(s => ({ url: s.url, animated: Boolean(s.animated) }));
      }

      const converted = (await Promise.all(
        rawItems.map(item => toSticker(item.url, packName, publisher, item.animated).catch(() => null))
      )).filter(Boolean);

      if (!converted.length) throw new Error('No se pudo convertir ningún sticker.');

      const trayName = 'tray.png';
      const trayBuf = await makeTrayIcon(iconUrl, converted[0].data);
      const zipBuf = buildZip([
        { name: trayName, data: trayBuf },
        ...converted.map(s => ({ name: s.fileName, data: s.data })),
      ]);

      const packUp = await uploadEncrypted(bot.sock, zipBuf, 'sticker-pack');
      const thumbUp = await uploadEncrypted(bot.sock, trayBuf, 'image');

      const msg = generateWAMessageFromContent(m.chat, {
        stickerPackMessage: {
          stickerPackId: crypto.randomUUID(),
          name: packName,
          publisher,
          stickers: converted.map(s => ({
            fileName: s.fileName,
            isAnimated: s.isAnimated,
            emojis: ['🍁'],
            accessibilityLabel: packName,
            isLottie: false,
            mimetype: 'image/webp',
          })),
          fileLength: packUp.fileLength,
          fileSha256: packUp.fileSha256,
          fileEncSha256: packUp.fileEncSha256,
          mediaKey: packUp.mediaKey,
          directPath: packUp.directPath,
          mediaKeyTimestamp: Math.floor(Date.now() / 1000),
          trayIconFileName: trayName,
          thumbnailDirectPath: thumbUp.directPath,
          thumbnailSha256: thumbUp.fileSha256,
          thumbnailEncSha256: thumbUp.fileEncSha256,
          thumbnailWidth: 96,
          thumbnailHeight: 96,
          imageDataHash: crypto.createHash('sha256').update(trayBuf).digest('base64'),
          stickerPackSize: zipBuf.length,
          stickerPackOrigin: proto.Message.StickerPackMessage.StickerPackOrigin?.THIRD_PARTY ?? 1,
          caption: `${personality.emoji('🍙')} *${packName}* (${converted.length} stickers)`,
        },
      }, { quoted: m.raw, userJid: bot.sock.user?.id });

      await bot.sock.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
