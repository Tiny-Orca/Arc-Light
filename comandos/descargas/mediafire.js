export default {
  name: 'mediafire',
  aliases: ['mf', 'mfdl', 'mediafire'],
  description: 'Descarga archivos de mediafire',
  async execute(m, { personality, args, text, prefix }) {
    const url = args.find(a => /mediafire\.com/i.test(a)) || (text || '').trim();
    if (!/mediafire\.com/i.test(url)) return m.reply(`> ${personality.emoji('🌳')} Ingresa un enlace válido de MediaFire.\nEjemplo: *${prefix}mediafire* <enlace>`);
    await m.react('🕓');
    try {
      const d = await mediafire(url);
      const caption = [d.name && `${personality.emoji('🍙')} *${d.name}*`, d.size && `\`Tamaño:\` ${d.size}`, d.uploaded && `\`Subido:\` ${d.uploaded}`, d.mimetype && `\`Tipo:\` ${d.mimetype}`].filter(Boolean).join('\n');
      const src = { url: d.download }, k = kind(d.mimetype, d.name);
      await m.reply(k === 'image' ? { image: src, caption } : k === 'video' ? { video: src, fileName: d.name, ...(d.mimetype === 'image/gif' && { mimetype: 'image/gif', gifPlayback: true }), caption } : k === 'audio' ? { audio: src, mimetype: d.mimetype || 'audio/mpeg', fileName: d.name, ptt: false, caption } : { document: src, fileName: d.name, mimetype: d.mimetype || 'application/octet-stream', caption });
      await m.react('✅');
    } catch (err) { await m.react('❌'); await m.reply(`> Error: ${err.message}`); }
  },
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp', avi: 'video/x-msvideo', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', opus: 'audio/opus', aac: 'audio/aac' };
const extMime = n => EXT[String(n || '').match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()] || null;
const kind = (mime, name) => { mime = (mime && mime !== 'application/octet-stream' ? mime : extMime(name))?.toLowerCase(); return mime === 'image/gif' || mime?.startsWith('video/') ? 'video' : mime?.startsWith('image/') ? 'image' : mime?.startsWith('audio/') ? 'audio' : 'document'; };
async function mediafire(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw new Error('Debes enviar una URL válida de MediaFire.'); }
  if (!/(^|\.)mediafire\.com$/i.test(u.hostname) || (u.protocol !== 'http:' && u.protocol !== 'https:')) throw new Error('Debes enviar una URL válida de MediaFire.');
  const res = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text(), get = re => html.match(re)?.[1]?.trim() ?? null;
  const download = get(/(https:\/\/download\d*\.mediafire\.com\/[^\s"'<>]+)/i);
  if (!download) throw new Error('Archivo no disponible');
  let name = get(/class="filename"[^>]*>([^<]+)/i);
  if (!name) { try { name = decodeURIComponent(new URL(download).pathname.split('/').filter(Boolean).pop() || '').replace(/\+/g, ' ') || null; } catch {} }
  let mimetype = null;
  try { const h = await fetch(download, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) }); mimetype = h.headers.get('content-type')?.split(';')[0] ?? null; } catch {}
  if (!mimetype || mimetype === 'application/octet-stream') mimetype = extMime(name) || mimetype;
  return { name, size: get(/File size:\s*<span>([^<]+)/i), uploaded: get(/Uploaded:\s*<span>([^<]+)/i), mimetype, download };
}
