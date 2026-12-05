const BASE = 'https://fdown.vn';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const getSession = async () => {
  const res = await fetch(`${BASE}/en`, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`fdown respondió ${res.status}`);
  const body = await res.text();
  const rawCookies = res.headers.getSetCookie?.() || (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  const cookie = rawCookies.map(c => c.split(';')[0]).join('; ');
  const xsrf = cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] || '';
  const csrf = body.match(/<meta\s+name=["']csrf-token["']\s+content=["'](.*?)["']/i)?.[1]
    || body.match(/name=["']_token["']\s+value=["'](.*?)["']/i)?.[1] || '';
  return { cookie, xsrf: xsrf ? decodeURIComponent(xsrf) : '', csrf };
};

const parseHtml = html => {
  const downloads = [];
  for (const block of html.split(/<div class=["']media-item\s*["']/).slice(1)) {
    const resolution = (block.match(/<span class=["']badge[^"']*["']>([\s\S]*?)<\/span>/i)?.[1] || '').replace(/<[^>]+>/g, '').trim();
    const stream = block.match(/href=["'](https?:\/\/fdown\.vn\/media\/stream\/[^"']+)["']/i)?.[1];
    if (stream) downloads.push({ resolution, url: stream.replace(/&amp;/g, '&'), isRender: false });
  }
  return downloads;
};

const fdown = async url => {
  const { cookie, xsrf, csrf } = await getSession();
  const res = await fetch(`${BASE}/api/download`, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-TOKEN': csrf,
      'X-XSRF-TOKEN': xsrf,
      'X-Locale': 'en',
      Cookie: cookie,
      Origin: BASE,
      Referer: `${BASE}/en`,
    },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`fdown respondió ${res.status}`);
  const data = await res.json();
  if (!data?.success || !data?.html) throw new Error('No se pudo obtener la información del video.');
  const downloads = parseHtml(data.html);
  if (!downloads.length) throw new Error('No se encontraron enlaces de descarga disponibles.');
  return downloads;
};

export default {
  name: 'facebook',
  aliases: ['fb', 'fbdl'],
  description: 'Descarga videos de Facebook en calidad HD y SD.',
  async execute(m, { personality, args, text, prefix }) {
    const url = (args[0] || text || '').trim();
    if (!url || !/facebook\.com|fb\.watch|fb\.gg/i.test(url)) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un enlace válido de Facebook.\nEjemplo: *${prefix}fb* <enlace>`);
    }
    await m.react('🕓');
    try {
      const downloads = await fdown(url);
      const best = downloads.find(d => !d.isRender && /720p|hd/i.test(d.resolution))
        || downloads.find(d => !d.isRender)
        || downloads[0];
      if (!best?.url) throw new Error('No se encontró un enlace de transmisión directa.');
      await m.reply({ video: { url: best.url } });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
