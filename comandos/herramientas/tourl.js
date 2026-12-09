import mime from 'mime-types';

const API_KEY = 'chk_1b1eceb72c8edc54c268f72a10e9cf36dadf519e34bd043d625c59e8a59e795f';

const MEDIA_TYPES = new Set([
  'imageMessage',
  'videoMessage',
  'audioMessage',
  'stickerMessage',
  'documentMessage',
]);

const extFromMime = type =>
  mime.extension(type.split(';')[0].trim()) || 'bin';

export default {
  name: 'tourl',
  aliases: ['upload', 'url'],
  description: 'Sube archivos a Beacon.host o Temp.sh.',

  async execute(m, { personality, prefix, args = [] }) {
    const target = MEDIA_TYPES.has(m.type)
      ? m
      : MEDIA_TYPES.has(m.quoted?.type)
        ? m.quoted
        : null;

    if (!target) {
      return m.reply(
        `> ${personality.emoji('🌳')} Envía o responde a un archivo con *${prefix}tourl*.\n\n` +
        `> Usa *${prefix}tourl --tmp* para una subida temporal.`
      );
    }

    const temporary = args.includes('--tmp');
    const provider = temporary ? 'temp.sh' : 'beacon.host';

    await m.react('🕓');

    try {
      const buffer = await target.download();

      if (!buffer?.length) {
        throw new Error('No se pudo descargar el archivo.');
      }

      const mimetype = target.msg?.mimetype || 'application/octet-stream';
      const filename = target.msg?.fileName || `file.${extFromMime(mimetype)}`;

      const form = new FormData();

      form.append(
        'file',
        new Blob([buffer], { type: mimetype }),
        filename
      );

      const res = await fetch(
        temporary
          ? 'https://temp.sh/upload'
          : 'https://beacon.host/v1/upload',
        {
          method: 'POST',
          body: form,
          headers: temporary
            ? {}
            : { Authorization: `Bearer ${API_KEY}` },
          redirect: 'error',
          signal: AbortSignal.timeout(180000),
        }
      );

      const body = (await res.text()).trim();

      if (!res.ok) {
        throw new Error(
          `${provider} respondió ${res.status}: ${body.slice(0, 200)}`
        );
      }

      let url;

      try {
        const data = JSON.parse(body);

        url =
          data.fileUrl ||
          data.fileUrls?.[0] ||
          data.url ||
          data.link ||
          data.data?.url;
      } catch {
        url = body;
      }

      if (!url || !/^https?:\/\/[^\s]+$/i.test(url)) {
        throw new Error(`No se obtuvo la URL de ${provider}.`);
      }

      const mb = (buffer.length / 1024 ** 2).toFixed(2);

      await m.reply(
        `${personality.emoji('🍙')} *Archivo subido a ${provider}*\n\n` +
        `> ${personality.emoji('🌳')} *Tamaño:* ${mb} MiB\n` +
        `> ${personality.emoji('🌳')} *Tipo:* ${mimetype}\n` +
        `> ${personality.emoji('🌳')} *Enlace:* ${url}`
      );

      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
