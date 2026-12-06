export default {
  name: 'tourl',
  aliases: ['upload', 'url'],
  description: 'Sube cualquier archivo media a u.pone.rs y devuelve el enlace.',
  async execute(m, { personality, prefix }) {
    const target = MEDIA_TYPES.has(m.type) ? m : (MEDIA_TYPES.has(m.quoted?.type) ? m.quoted : null);
    if (!target) {
      return m.reply(`> ${personality.emoji('🌳')} Envía o responde a una imagen, video, audio, sticker o documento con *${prefix}tourl*.`);
    }
    await m.react('🕓');
    try {
      const buffer = await target.download();
      if (!buffer?.length) throw new Error('No se pudo descargar el archivo.');
      const mimetype = target.msg?.mimetype || 'application/octet-stream';
      const filename = target.msg?.fileName || `file.${extFromMime(mimetype)}`;

      const form = new FormData();
      form.append('files[]', new Blob([buffer], { type: mimetype }), filename);

      const res = await fetch('https://pone.rs/upload.php', {
        method: 'POST',
        body: form,
        headers: {
          'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
          accept: '*/*',
          origin: 'https://pone.rs',
          referer: 'https://pone.rs/',
        },
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`u.pone.rs respondió ${res.status}`);
      const data = await res.json();
      const url = data?.files?.[0]?.url?.replaceAll('\\/', '/');
      if (!data?.success || !url) throw new Error('No se obtuvo la URL de u.pone.rs.');

      const mb = (buffer.length / 1024 ** 2).toFixed(2);
      await m.reply(
        `${personality.emoji('🍙')} *Archivo subido a u.pone.rs*\n\n` +
        `> ${personality.emoji('🌳')} *Tamaño:* ${mb} MiB\n` +
        `> ${personality.emoji('🌳')} *Enlace:* ${url}`
      );
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

const MEDIA_TYPES = new Set([
  'imageMessage',
  'videoMessage',
  'audioMessage',
  'stickerMessage',
  'documentMessage',
]);

const EXT_MAP = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};

const extFromMime = (mime = '') => {
  const clean = mime.split(';')[0].trim().toLowerCase();
  return EXT_MAP[clean] || clean.split('/')[1] || 'bin';
};
