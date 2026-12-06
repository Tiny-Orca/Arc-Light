export default {
  name: 'get',
  aliases: ['fetch'],
  description: 'Descarga cualquier contenido de una URL y lo envía según su tipo.',
  async execute(m, { text, personality, prefix }) {
    const url = text.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa una URL válida (http/https). Ejemplo: *${prefix}get https://ejemplo.com*`);
    }

    await m.react('🕓');
    try {
      const { buffer, contentType } = await safeDownload(url, { maxBytes: 1024 * 1024 * 1024 });
      if (!buffer?.length) throw new Error('La URL devolvió un contenido vacío.');

      const type = detectFileType(buffer, contentType);

      if (!type) {
        const rawText = buffer.toString('utf-8');
        if (rawText.includes('<html') || rawText.includes('<!DOCTYPE')) {
          const clean = rawText
            .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
            .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 4000);

          await m.reply(`${personality.emoji('🍙')} *Contenido extraído (HTML):*\n\n${clean || 'No se pudo extraer texto limpio.'}`);
        } else {
          await m.reply(`${personality.emoji('🍙')} *Texto plano:*\n\n${rawText.slice(0, 4000)}`);
        }
      } else if (type.mime.startsWith('image/')) {
        await m.reply({
          image: buffer,
          caption: `> ${personality.emoji('🌳')} *Tipo:* ${type.ext.toUpperCase()}`,
        });
      } else if (type.mime.startsWith('video/')) {
        await m.reply({
          video: buffer,
          mimetype: type.mime,
          caption: `> ${personality.emoji('🌳')} *Tipo:* ${type.ext.toUpperCase()}`,
        });
      } else if (type.mime.startsWith('audio/')) {
        await m.reply({
          audio: buffer,
          mimetype: type.mime,
        });
      } else {
        await m.reply({
          document: buffer,
          mimetype: type.mime,
          fileName: `file.${type.ext}`,
        });
      }

      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error al obtener el contenido: ${err.message}`);
    }
  },
};

const MAX_BYTES_DEFAULT = 1024 * 1024 * 1024;

const isPrivateHost = hostname => {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^(fc|fd|fe80)/i.test(h)) return true;
  return false;
};

const safeDownload = async (rawUrl, { maxBytes = MAX_BYTES_DEFAULT } = {}) => {
  const parsed = new URL(rawUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Protocolo no permitido.');
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error('Host local o privado no permitido.');
  }

  const res = await fetch(parsed.href, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
      accept: '*/*',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(300000),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const finalHost = new URL(res.url).hostname;
  if (isPrivateHost(finalHost)) {
    throw new Error('Redirección a host privado bloqueada.');
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error(`El archivo supera el límite de ${(maxBytes / 1024 / 1024).toFixed(0)} MB.`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    const arr = Buffer.from(await res.arrayBuffer());
    if (arr.length > maxBytes) throw new Error('Archivo demasiado grande.');
    return { buffer: arr, contentType: res.headers.get('content-type') || '' };
  }

  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`El archivo supera el límite de ${(maxBytes / 1024 / 1024).toFixed(0)} MB.`);
    }
    chunks.push(Buffer.from(value));
  }

  return {
    buffer: Buffer.concat(chunks, total),
    contentType: res.headers.get('content-type') || '',
  };
};

const EXT_FROM_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
};

const detectFileType = (buf, contentType = '') => {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return { mime: 'audio/wav', ext: 'wav' };
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { mime: 'audio/ogg', ext: 'ogg' };
  }
  if (buf.length >= 3 && (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))) {
    return { mime: 'audio/mpeg', ext: 'mp3' };
  }
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand.startsWith('M4A')) return { mime: 'audio/mp4', ext: 'm4a' };
    return { mime: 'video/mp4', ext: 'mp4' };
  }
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { mime: 'video/webm', ext: 'webm' };
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf' };
  }
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return { mime: 'application/zip', ext: 'zip' };
  }

  const cleanMime = contentType.split(';')[0].trim().toLowerCase();
  if (cleanMime && !cleanMime.startsWith('text/') && !cleanMime.includes('json') && !cleanMime.includes('xml') && !cleanMime.includes('javascript')) {
    return { mime: cleanMime, ext: EXT_FROM_MIME[cleanMime] || cleanMime.split('/')[1] || 'bin' };
  }
  return null;
};
