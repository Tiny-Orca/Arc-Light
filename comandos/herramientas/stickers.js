import crypto from 'crypto';
import sharp from 'sharp';
import webp from 'node-webpmux';

const MAX_STICKERS = 10;

const buildExif = (packName, publisher) => {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': crypto.randomUUID(),
    'sticker-pack-name': packName,
    'sticker-pack-publisher': publisher,
    emojis: ['✨'],
  }));
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  header.writeUInt32LE(json.length, 14);
  return Buffer.concat([header, json]);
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
  return img.save(null);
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
  description: 'Busca stickers en Sticker.ly, GetStickerPack o TikTok.',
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
      let icon = null;
      let items = [];

      if (source === 'stickerly') {
        const res = await api('/stickerly', { q: query });
        if (!res.ok) throw new Error(`API respondió ${res.status}`);
        const data = await res.json();
        const pack = data?.data?.find(p => p.stickers?.length);
        if (!data?.status || !pack) throw new Error(`No se encontraron packs en Sticker.ly para: "${query}"`);
        packName = pack.titulo || query;
        publisher = pack.autor || publisher;
        icon = pack.icono || null;
        items = pack.stickers.slice(0, MAX_STICKERS).map(url => ({ url, animated: Boolean(pack.animado) }));
      } else if (source === 'getstickerpack') {
        const res = await api('/stickers', { q: query });
        if (!res.ok) throw new Error(`API respondió ${res.status}`);
        const data = await res.json();
        const pack = data?.data?.find(p => p.stickers?.length);
        if (!data?.status || !pack) throw new Error(`No se encontraron packs en GetStickerPack para: "${query}"`);
        packName = pack.titulo || query;
        publisher = pack.autor || publisher;
        icon = pack.icono || null;
        items = pack.stickers.slice(0, MAX_STICKERS).map(url => ({ url, animated: false }));
      } else {
        const res = await api('/ttstickers', { url: query, limit: MAX_STICKERS });
        if (!res.ok) throw new Error(`API respondió ${res.status}`);
        const data = await res.json();
        const list = (data?.data || []).slice(0, MAX_STICKERS);
        if (!data?.status || !list.length) throw new Error('No se encontraron stickers en ese video de TikTok.');
        packName = 'TikTok Stickers';
        items = list.map(s => ({ url: s.url, animated: Boolean(s.animated) }));
      }

      const caption = `${personality.emoji('🍙')} *${packName}*\n> *Autor:* ${publisher}\n> *Fuente:* ${source}\n> *Enviando:* ${items.length} stickers`;
      if (icon) {
        await m.reply({ image: { url: icon }, caption }).catch(() => m.reply(caption));
      } else {
        await m.reply(caption);
      }

      let sent = 0;
      for (const item of items) {
        try {
          const sticker = await toSticker(item.url, packName, publisher, item.animated);
          if (!sticker) continue;
          await bot.sock.sendMessage(m.chat, { sticker });
          sent++;
        } catch {}
      }
      if (!sent) throw new Error('No se pudo convertir ningún sticker.');
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
