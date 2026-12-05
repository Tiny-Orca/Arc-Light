import { Impit } from 'impit';

const sendAlbum = async (sock, jid, items, quoted) => {
  const parent = await sock.sendMessage(jid, {
    album: { expectedImageCount: items.length, expectedVideoCount: 0 },
  }, { quoted });
  for (const item of items) {
    await sock.sendMessage(jid, { ...item, albumParentKey: parent.key });
  }
};

export default {
  name: 'facebook',
  aliases: ['fb', 'fbdl'],
  description: 'Descarga videos y fotos de Facebook en calidad HD o SD.',
  async execute(m, { personality, bot, args, text, prefix }) {
    const url = args.find(a => /(facebook\.com|fb\.watch|fb\.me)/i.test(a)) || (text || '').trim();
    if (!url || !/(facebook\.com|fb\.watch|fb\.me)/i.test(url)) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un enlace válido de Facebook.\nEjemplo: *${prefix}fb* <enlace> [hd|sd]`);
    }
    const quality = args.find(a => /^(hd|sd)$/i.test(a))?.toLowerCase() || 'hd';
    await m.react('🕓');
    try {
      const data = await facebook(url, quality);
      const caption = [
        data.titulo && `${personality.emoji('🍙')} *${data.titulo}*`,
        data.autor?.nombre && `\`Autor:\` ${data.autor.nombre}`,
        data.duracion && `\`Duración:\` ${data.duracion}`,
        data.calidad && `\`Calidad:\` ${data.calidad}`,
        data.estadisticas?.vistas && `\`Vistas:\` ${data.estadisticas.vistas}`,
        `\`Enlace:\` ${data.enlace}`,
      ].filter(Boolean).join('\n');
      if (data.tipo === 'video') {
        await m.reply({ video: { url: data.url }, fileName: data.archivo, caption });
      } else if (data.imagenes.length > 1) {
        const items = data.imagenes.map((img, i) => ({ image: { url: img.url }, ...(i === 0 && { caption }) }));
        await sendAlbum(bot.sock, m.chat, items, m.raw);
      } else {
        await m.reply({ image: { url: data.imagenes[0].url }, caption });
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36';

const VIDEO_PATH = /\/(reel|reels|videos|watch)(\/|\?|$)/i;
const IMAGE_FIELD = /"(?:photo_image|image)":\{([^{}]*?"uri":"(?:\\.|[^"])+?"[^{}]*?)\}/g;
const MEDIASET_PHOTO = /"__typename":"Photo","__isMedia":"Photo","image":\{([^{}]*?"uri":"(?:\\.|[^"])+?"[^{}]*?)\}/g;

function decode(value = '') {
  return value
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function unescape(value) {
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return null;
  }
}

function getMeta(html, property) {
  const tag = html
    .match(/<meta\b[^>]*>/gi)
    ?.find(item => new RegExp(`property=["']${property}["']`, 'i').test(item));
  return decode(tag?.match(/content=["']([^"']*)/i)?.[1] || '') || null;
}

function getString(html, keys) {
  for (const key of [].concat(keys)) {
    const value = html.match(new RegExp(`"${key}":"((?:\\\\.|[^"])*)"`))?.[1];
    const parsed = value && unescape(value);
    if (parsed) return parsed;
  }
  return null;
}

function getNumber(html, keys) {
  for (const key of [].concat(keys)) {
    const value = html.match(new RegExp(`"${key}":(\\d+(?:\\.\\d+)?)`))?.[1];
    if (value !== undefined) return Number(value);
  }
  return null;
}

function windowAfter(html, key, length = 400) {
  const start = html.indexOf(`"${key}":`);
  return start < 0 ? '' : html.slice(start, start + length);
}

function* windowsAfter(html, key, length = 400) {
  let from = 0;
  for (let i = 0; i < 12; i++) {
    const start = html.indexOf(`"${key}":`, from);
    if (start < 0) return;
    yield html.slice(start, start + length);
    from = start + 1;
  }
}

function decodeEfg(url) {
  const raw = url?.match(/[?&]efg=([A-Za-z0-9_-]+)/)?.[1];
  if (!raw) return null;
  try {
    return JSON.parse(Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function getDimensions(url, html) {
  const etiqueta = decodeEfg(url)?.vencode_tag || '';
  const ladoCorto = Number(etiqueta.match(/[_.](\d{3,4})p(?:$|[_.])/)?.[1]);
  const aspecto = getNumber(windowAfter(html, 'playback_video', 200), 'aspect_ratio');
  if (ladoCorto && aspecto) {
    return aspecto < 1
      ? { ancho: ladoCorto, alto: Math.round(ladoCorto / aspecto) }
      : { ancho: Math.round(ladoCorto * aspecto), alto: ladoCorto };
  }
  const origen = [
    windowAfter(html, 'playback_video', 200),
    windowAfter(html, 'original_dimensions', 120),
    windowAfter(html, 'videoDeliveryLegacyFields', 400),
  ].find(texto => getNumber(texto, 'width')) || '';
  return { ancho: getNumber(origen, 'width'), alto: getNumber(origen, 'height') };
}

function formatDuration(seconds) {
  seconds = Math.floor(Number(seconds) || 0);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remaining = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`
    : `${minutes}:${String(remaining).padStart(2, '0')}`;
}

function maxResolution(url) {
  return url
    .replace(/[?&]ctp=[^&]*/, match => (match[0] === '?' ? '?' : ''))
    .replace(/\?&/, '?');
}

function getPhotos(html) {
  const photos = [];
  const vistas = new Set();
  for (const bloque of html.matchAll(IMAGE_FIELD)) {
    const directa = unescape(bloque[1].match(/"uri":"((?:\\.|[^"])*)"/)?.[1] || '');
    if (!directa || !directa.includes('fbcdn')) continue;
    const fin = bloque.index + bloque[0].length;
    const visor =
      html.slice(fin, fin + 2000).match(/^[\s\S]{0,120}?"viewer_image":\{([^{}]*)\}/)?.[1] ??
      html.slice(Math.max(0, bloque.index - 800), bloque.index).match(/"viewer_image":\{([^{}]*)\}[\s\S]{0,250}$/)?.[1];
    if (!visor) continue;
    const url = maxResolution(unescape(visor.match(/"uri":"((?:\\.|[^"])*)"/)?.[1] || '') || directa);
    if (vistas.has(url)) continue;
    vistas.add(url);
    photos.push({
      url,
      ancho: getNumber(visor, 'width') ?? getNumber(bloque[1], 'width'),
      alto: getNumber(visor, 'height') ?? getNumber(bloque[1], 'height'),
    });
  }
  return photos;
}

function getMediaSetPhotos(html) {
  const photos = [];
  const vistas = new Set();
  for (const [, cuerpo] of html.matchAll(MEDIASET_PHOTO)) {
    const directa = unescape(cuerpo.match(/"uri":"((?:\\.|[^"])*)"/)?.[1] || '');
    if (!directa || !directa.includes('fbcdn')) continue;
    const url = maxResolution(directa);
    if (vistas.has(url)) continue;
    vistas.add(url);
    const maximo = url.match(/cstp=mx(\d+)x(\d+)/);
    photos.push({
      url,
      ancho: maximo ? Number(maximo[1]) : getNumber(cuerpo, 'width'),
      alto: maximo ? Number(maximo[2]) : getNumber(cuerpo, 'height'),
    });
  }
  return photos;
}

function getAuthor(html, canonical) {
  let bloque = '';
  buscar: for (const clave of ['video_owner', 'owning_profile', 'owner', 'actor']) {
    for (const ventana of windowsAfter(html, clave)) {
      if (getString(ventana, 'name')) {
        bloque = ventana;
        break buscar;
      }
    }
  }
  const nombre = getString(bloque, 'name');
  if (!nombre) return null;
  const perfil = canonical?.match(/^(https:\/\/(?:www\.)?facebook\.com\/[^/?#]+)\/(?:posts|videos|photos|reel)/i)?.[1];
  return {
    nombre,
    id: getString(bloque, 'id') || getString(html, ['content_owner_id_new', 'page_id']),
    verificado: /"is_verified":true/.test(bloque),
    url: getString(bloque, 'url') || perfil || null,
  };
}

function getCount(html, keys, inner = 'count') {
  for (const key of [].concat(keys)) {
    const value = html.match(new RegExp(`"${key}":\\{"${inner}":(\\d+)`))?.[1];
    if (value !== undefined) return Number(value);
  }
  return null;
}

function* statScopes(html, id) {
  if (id) {
    for (const match of html.matchAll(/"id":"((?:Uzpf|ZmVlZGJhY2s6)[A-Za-z0-9+/=_-]{16,})"/g)) {
      let decoded;
      try {
        decoded = Buffer.from(match[1], 'base64').toString('utf8');
      } catch {
        continue;
      }
      if (decoded.includes(id)) {
        yield html.slice(Math.max(0, match.index - 2500), match.index + 2500);
      }
    }
  }
  yield html;
}

function getStats(html, id) {
  const vistas = getMeta(html, 'og:image:alt')
    ?.match(/^([\d.,]+\s*(?:[KMB]|mil|mill\.?|k)?)\s*(?:views?|visualizaciones|reproducciones)/i)?.[1];
  const stats = {
    vistas: vistas ? vistas.trim() : null,
    reacciones: null,
    comentarios: null,
    compartidos: null,
  };
  for (const scope of statScopes(html, id)) {
    stats.reacciones ??= getCount(scope, ['unified_reactors', 'likers', 'reaction_count']);
    stats.comentarios ??= getNumber(scope, 'total_comment_count') ?? getCount(scope, 'comments', 'total_count');
    stats.compartidos ??= getCount(scope, 'share_count') ?? getString(scope, 'share_count_reduced');
    if (stats.reacciones !== null && stats.comentarios !== null && stats.compartidos !== null) break;
  }
  return stats;
}

function isLoginWall(html) {
  return !/property=["']og:(?:image|url)["']/i.test(html) && /login_form|checkpoint|captcha/i.test(html);
}

function assertReadable(html) {
  if (isLoginWall(html)) {
    throw Object.assign(
      new Error('Facebook pidió inicio de sesión para esta publicación. Probá con el enlace público del post o del reel.'),
      { statusCode: 403 },
    );
  }
}

function getAlbumPhotoById(html, fbid) {
  const marca = new RegExp(`"id":"${fbid}"`);
  for (const match of html.matchAll(MEDIASET_PHOTO)) {
    const cuerpo = match[1];
    const directa = unescape(cuerpo.match(/"uri":"((?:\\.|[^"])*)"/)?.[1] || '');
    if (!directa || !directa.includes('fbcdn')) continue;
    if (!marca.test(html.slice(match.index + match[0].length, match.index + match[0].length + 2000))) continue;
    const url = maxResolution(directa);
    const maximo = url.match(/cstp=mx(\d+)x(\d+)/);
    return {
      url,
      ancho: maximo ? Number(maximo[1]) : getNumber(cuerpo, 'width'),
      alto: maximo ? Number(maximo[2]) : getNumber(cuerpo, 'height'),
    };
  }
  return null;
}

async function facebook(input, quality = 'hd') {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw Object.assign(new Error('Debes enviar una URL válida de Facebook.'), { statusCode: 400 });
  }
  if (!/(^|\.)(facebook\.com|fb\.watch|fb\.me)$/i.test(url.hostname)) {
    throw Object.assign(new Error('Debes enviar una URL válida de Facebook.'), { statusCode: 400 });
  }
  quality = String(quality || 'hd').trim().toLowerCase();
  if (!['hd', 'sd'].includes(quality)) {
    throw Object.assign(new Error('La calidad debe ser hd o sd.'), { statusCode: 400 });
  }
  const client = new Impit({ browser: 'chrome' });
  const pedir = async target => {
    const response = await client.fetch(target, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-US,es;q=0.9',
      },
      signal: AbortSignal.timeout(60000),
    });
    if (response.status !== 200) {
      throw new Error(`Facebook respondió HTTP ${response.status}.`);
    }
    return response.text();
  };
  const html = await pedir(url.toString());
  if (isLoginWall(html)) {
    const set = url.searchParams.get('set');
    const fbid = url.searchParams.get('fbid');
    if (set && fbid) {
      const album = await pedir(`https://www.facebook.com/media/set/?set=${encodeURIComponent(set)}&type=3`);
      const foto = getAlbumPhotoById(album, fbid);
      if (foto) {
        return {
          id: fbid,
          tipo: 'foto',
          titulo: getMeta(album, 'og:title'),
          descripcion: getMeta(album, 'og:description'),
          miniatura: foto.url,
          autor: getAuthor(album, `https://www.facebook.com/${set.split('.')[1] || ''}`),
          fecha: null,
          enlace: url.toString(),
          estadisticas: getStats(album, fbid),
          cantidad: 1,
          imagenes: [foto],
        };
      }
    }
  }
  assertReadable(html);
  const canonical = getMeta(html, 'og:url') || getString(html, 'shareable_url') || url.toString();
  const hd = getString(html, 'browser_native_hd_url');
  const sd = getString(html, 'browser_native_sd_url');
  const esRutaDeVideo = VIDEO_PATH.test(canonical) || VIDEO_PATH.test(url.pathname);
  const respaldoHd = !hd && esRutaDeVideo ? getString(html, 'playable_url_quality_hd') : null;
  const respaldoSd = !sd && esRutaDeVideo ? getString(html, 'playable_url') : null;
  const mejorHd = hd || respaldoHd;
  const mejorSd = sd || respaldoSd;
  const videoUrl = quality === 'hd' ? mejorHd || mejorSd : mejorSd || mejorHd;
  let photos = videoUrl ? [] : getPhotos(html);
  const miniatura = getMeta(html, 'og:image');
  const total = getCount(html, 'all_subattachments');
  const album = getString(html, 'mediaset_token');
  if (!videoUrl && album && total > photos.length) {
    try {
      const completas = getMediaSetPhotos(
        await pedir(`https://www.facebook.com/media/set/?set=${encodeURIComponent(album)}`),
      );
      if (completas.length > photos.length) photos = completas;
    } catch {}
  }
  if (!videoUrl && photos.length === 0 && miniatura) {
    photos.push({ url: miniatura, ancho: null, alto: null });
  }
  if (!videoUrl && photos.length === 0) {
    throw new Error('No se encontró contenido descargable o la publicación no es pública.');
  }
  const canonicalUrl = new URL(canonical);
  const id =
    canonical.match(/\/(?:reel|reels|videos|posts|photos?)\/(?:[^/?#]*\/)?(\d{6,})/)?.[1] ||
    canonicalUrl.searchParams.get('fbid') ||
    canonicalUrl.searchParams.get('v') ||
    url.searchParams.get('fbid') ||
    canonicalUrl.pathname.match(/(\d{8,})/)?.[1] ||
    url.pathname.match(/(\d{8,})/)?.[1] ||
    null;
  const creado = getNumber(html, 'creation_time') || getNumber(html, 'publish_time');
  const base = {
    id,
    titulo: getMeta(html, 'og:title'),
    descripcion: getMeta(html, 'og:description'),
    miniatura,
    autor: getAuthor(html, canonical),
    fecha: creado ? new Date(creado * 1000).toISOString() : null,
    enlace: canonical,
    estadisticas: getStats(html, id),
  };
  if (!videoUrl) {
    return {
      ...base,
      tipo: 'foto',
      cantidad: photos.length,
      imagenes: photos,
    };
  }
  const duracion = (getNumber(html, 'playable_duration_in_ms') ?? (getNumber(html, 'length_in_second') ?? 0) * 1000) / 1000;
  const { ancho, alto } = getDimensions(videoUrl, html);
  return {
    ...base,
    tipo: 'video',
    duracion: `${Math.round(duracion)} ( ${formatDuration(duracion)} )`,
    ancho,
    alto,
    archivo: `${id || 'facebook-video'}.mp4`,
    extension: '.mp4',
    calidad: videoUrl === mejorHd ? 'HD' : 'SD',
    url: videoUrl,
  };
}
