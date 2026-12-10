export default {
  name: 'mediafire',
  aliases: ['mf', 'mfdl', 'mediafire'],
  description: 'Descarga archivos de MediaFire y los envía con sus detalles.',
  async execute(m, { personality, args, text, prefix }) {
    const url = args.find(a => /mediafire\.com/i.test(a)) || (text || '').trim();
    if (!url || !/mediafire\.com/i.test(url)) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un enlace válido de MediaFire.\nEjemplo: *${prefix}mediafire* <enlace>`);
    }
    await m.react('🕓');
    try {
      const data = await mediafire(url);
      const caption = [
        data.name && `${personality.emoji('🍙')} *${data.name}*`,
        data.size && `\`Tamaño:\` ${data.size}`,
        data.uploaded && `\`Subido:\` ${data.uploaded}`,
        data.mimetype && `\`Tipo:\` ${data.mimetype}`,
      ].filter(Boolean).join('\n');
      await m.reply({
        document: { url: data.download },
        fileName: data.name,
        mimetype: data.mimetype || 'application/octet-stream',
        caption,
      });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function mediafire(url) {
  let parsed;
  try {
    parsed = new URL(String(url || '').trim());
  } catch {
    throw new Error('Debes enviar una URL válida de MediaFire.');
  }
  if (!/(^|\.)mediafire\.com$/i.test(parsed.hostname) || !/^https?:$/.test(parsed.protocol)) {
    throw new Error('Debes enviar una URL válida de MediaFire.');
  }

  const res = await fetch(parsed, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const html = await res.text();
  const get = re => html.match(re)?.[1]?.trim() ?? null;
  const download = get(/(https:\/\/download\d*\.mediafire\.com\/[^\s"'<>]+)/i);

  if (!download) throw new Error('Archivo no disponible');

  let name = get(/class="filename"[^>]*>([^<]+)/i);
  if (!name) {
    try {
      name = decodeURIComponent(new URL(download).pathname.split('/').filter(Boolean).pop() || '').replace(/\+/g, ' ') || null;
    } catch {
      name = null;
    }
  }

  let mimetype = null;
  try {
    const head = await fetch(download, {
      method: 'HEAD',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    mimetype = head.headers.get('content-type')?.split(';')[0] ?? null;
  } catch {}

  return {
    name,
    size: get(/File size:\s*<span>([^<]+)/i),
    uploaded: get(/Uploaded:\s*<span>([^<]+)/i),
    mimetype,
    download,
  };
}
