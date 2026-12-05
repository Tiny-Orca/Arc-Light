export default {
  name: 'tiktok',
  aliases: ['tt', 'ttdl', 'tiktok'],
  description: 'Descarga videos de TikTok en calidad HD o SD.',
  async execute(m, { personality, args, text, prefix }) {
    const url = args.find(a => /tiktok\.com/i.test(a)) || (text || '').trim();
    if (!url || !/tiktok\.com/i.test(url)) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un enlace válido de TikTok.\nEjemplo: *${prefix}tiktok* <enlace>`);
    }
    await m.react('🕓');
    try {
      const data = await tiktok(url);
      const autor = data.autor?.nombre
        ? `${data.autor.nombre}${data.autor.usuario ? ` (@${data.autor.usuario})` : ''}`
        : null;
      const caption = [
        data.titulo && `${personality.emoji('🍙')} *${data.titulo}*`,
        autor && `\`Autor:\` ${autor}`,
        data.datos?.calidad && `\`Calidad:\` ${data.datos.calidad}`,
        data.estadisticas?.vistas ? `\`Vistas:\` ${data.estadisticas.vistas.toLocaleString('es-ES')}` : null,
        data.estadisticas?.likes ? `\`Likes:\` ${data.estadisticas.likes.toLocaleString('es-ES')}` : null,
      ].filter(Boolean).join('\n');
      await m.reply({
        video: { url: data.datos.url },
        fileName: data.datos.archivo,
        caption,
      });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

const baseUrl = 'https://ttkdownloader.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';

const headers = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Origin: baseUrl,
  Referer: `${baseUrl}/`,
};

function withTimeout(signal, ms) {
  return signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
}

function fail(message, statusCode) {
  const error = new Error(message);
  if (statusCode) error.statusCode = statusCode;
  return error;
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function parseNumber(value) {
  const digits = String(value || '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function validarUrl(input) {
  let url;
  try {
    url = new URL(String(input || '').trim());
  } catch {
    throw fail('Debes enviar una URL válida de TikTok.', 400);
  }
  if (!/(^|\.)tiktok\.com$/i.test(url.hostname) || !/^https?:$/.test(url.protocol)) {
    throw fail('Debes enviar una URL válida de TikTok.', 400);
  }
  return url;
}

async function resolverUrl(url, signal) {
  let current = url;
  for (let i = 0; i < 5; i += 1) {
    if (/^(www\.)?tiktok\.com$/i.test(current.hostname) && /\/(video|photo)\/\d+/.test(current.pathname)) break;
    const response = await fetch(current, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': UA },
      signal: withTimeout(signal, 20000),
    });
    response.body?.cancel?.();
    const location = response.headers.get('location');
    if (!location) break;
    current = new URL(location, current);
  }
  const match = current.pathname.match(/^(\/@[^/]+\/(?:video|photo)\/\d+)/);
  if (!match) throw fail('No se pudo resolver la URL al video de TikTok.', 400);
  return { target: `https://www.tiktok.com${match[1]}`, id: match[1].match(/(\d+)$/)[1] };
}

async function tiktok(input, signal) {
  const url = validarUrl(input);
  const { target, id } = await resolverUrl(url, signal);
  const home = await fetch(`${baseUrl}/`, {
    headers,
    signal: withTimeout(signal, 30000),
  });
  const homeHtml = await home.text();
  const nonce = homeHtml.match(/name="tiktok_downloader_nonce" value="([a-f0-9]+)"/)?.[1];
  if (!nonce) throw fail('ttkdownloader cambió el sitio: no se encontró el nonce del formulario.', 502);
  const response = await fetch(`${baseUrl}/`, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      tiktok_downloader_nonce: nonce,
      _wp_http_referer: '/',
      tiktok_url: target,
    }),
    redirect: 'follow',
    signal: withTimeout(signal, 60000),
  });
  const html = (await response.text()).replace(/&#0*38;|&amp;/g, '&');
  const links = {};
  const linkRe = /admin-post\.php\?action=tiktok_force_download&key=([a-f0-9]+)&q=(sd|hd)&_wpnonce=([a-f0-9]+)/g;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    links[m[2]] = `${baseUrl}/wp-admin/admin-post.php?action=tiktok_force_download&key=${m[1]}&q=${m[2]}&_wpnonce=${m[3]}`;
  }
  if (!links.hd && !links.sd) {
    const errorMsg = html.match(/class="tt-error">([^<]+)</)?.[1];
    if (errorMsg) throw fail(`ttkdownloader: ${decodeEntities(errorMsg)}`, 502);
    throw fail(`ttkdownloader no devolvió enlaces de descarga (HTTP ${response.status}).`, 502);
  }
  const titulo = decodeEntities(html.match(/<div class="tt-details">\s*<h3>([\s\S]*?)<\/h3>/)?.[1]) || null;
  const autorLinea = decodeEntities(html.match(/<strong>Author:<\/strong>([^<]+)</)?.[1]);
  const autorMatch = autorLinea.match(/^(.*?)\s*\(@([^)]+)\)$/);
  const coverTag = html.match(/<img[^>]*class="tt-cover"[^>]*>/)?.[0] || '';
  const statsBlock = html.match(/<div class="tt-stats">([\s\S]*?)<\/div>/)?.[1] || '';
  return {
    id,
    tipo: 'video',
    titulo,
    region: null,
    duracion: 0,
    portada: coverTag.match(/src="([^"]+)"/)?.[1] || null,
    autor: {
      usuario: autorMatch?.[2] || null,
      nombre: autorMatch?.[1] || autorLinea || null,
      avatar: null,
    },
    estadisticas: {
      vistas: parseNumber(statsBlock.match(/▶\s*([\d.,]+)/)?.[1]),
      likes: parseNumber(statsBlock.match(/❤\s*([\d.,]+)/)?.[1]),
      comentarios: parseNumber(statsBlock.match(/💬\s*([\d.,]+)/)?.[1]),
      compartidos: parseNumber(statsBlock.match(/🔄\s*([\d.,]+)/)?.[1]),
      favoritos: 0,
    },
    musica: {
      titulo: null,
      autor: null,
      url: null,
    },
    datos: {
      tipo: 'video',
      archivo: `${id}.mp4`,
      extension: '.mp4',
      calidad: links.hd ? 'HD' : 'SD',
      url: links.hd || links.sd,
    },
  };
}
