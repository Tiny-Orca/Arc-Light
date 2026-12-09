import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { Agent } from 'undici';
import { fileTypeFromFile } from 'file-type';
import ipaddr from 'ipaddr.js';
import mime from 'mime-types';

const exec = promisify(execFile);
const MAX_SIZE = 64 * 1024 ** 2;
const MAX_REDIRECTS = 5;

const isPublic = address => {
  try {
    const ip = ipaddr.process(address);

    return ip.range() === 'unicast' &&
      (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3));
  } catch {
    return false;
  }
};

const publicLookup = (hostname, options, callback) => {
  lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err);

    if (!addresses.length || addresses.some(a => !isPublic(a.address))) {
      return callback(new Error('Dirección de red no permitida.'));
    }

    const records = addresses.filter(
      a => !options.family || a.family === options.family
    );

    if (!records.length) {
      return callback(new Error('No se encontró una dirección compatible.'));
    }

    if (options.all) return callback(null, records);

    callback(null, records[0].address, records[0].family);
  });
};

const validateURL = value => {
  const url = new URL(value);

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error('URL no permitida.');
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');

  if (isIP(host) && !isPublic(host)) {
    throw new Error('Dirección de red no permitida.');
  }

  return url;
};

async function request(value, dispatcher) {
  let url = validateURL(value);
  const signal = AbortSignal.timeout(180000);

  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const res = await fetch(url, {
      dispatcher,
      signal,
      redirect: 'manual',
      headers: {
        accept: '*/*',
        'user-agent': 'Mozilla/5.0',
      },
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');

      await res.body?.cancel();

      if (!location) {
        throw new Error('Redirección inválida.');
      }

      url = validateURL(new URL(location, url).href);
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`El servidor respondió ${res.status}.`);
    }

    return { res, url };
  }

  throw new Error('Demasiadas redirecciones.');
}

const decode = value => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

function getFilename(res, url) {
  const disposition = res.headers.get('content-disposition') || '';

  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const normal = disposition.match(/filename="?([^";]+)"?/i);

  const name = decode(
    encoded?.[1] ||
    normal?.[1] ||
    url.pathname.split('/').pop() ||
    'file'
  );

  return path.basename(name.replaceAll('\\', '/'))
    .replace(/[\x00-\x1f\x7f]/g, '')
    .slice(0, 180) || 'file';
}

async function download(res, destination) {
  if (Number(res.headers.get('content-length')) > MAX_SIZE) {
    await res.body?.cancel();
    throw new Error('El archivo supera el límite de 64 MiB.');
  }

  if (!res.body) {
    throw new Error('El servidor no devolvió ningún archivo.');
  }

  let size = 0;

  await pipeline(
    Readable.fromWeb(res.body),
    new Transform({
      transform(chunk, encoding, callback) {
        size += chunk.length;

        if (size > MAX_SIZE) {
          return callback(
            new Error('El archivo supera el límite de 64 MiB.')
          );
        }

        callback(null, chunk);
      },
    }),
    createWriteStream(destination)
  );

  if (!size) throw new Error('El archivo está vacío.');

  return size;
}

const convertible = new Set([
  'jpg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff',
  'avif', 'heic', 'heif',
  'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi',
  'flv', 'wmv', 'mpg', 'mpeg', '3gp', '3g2',
  'mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus',
  'flac', 'aac', 'aiff', 'amr', 'wma',
]);

const formats = [
  'image2', 'jpeg_pipe', 'png_pipe', 'webp_pipe',
  'bmp_pipe', 'tiff_pipe', 'gif', 'mov',
  'mp4', 'm4a', '3gp', '3g2', 'mj2',
  'matroska', 'webm', 'avi', 'flv', 'asf',
  'mpeg', 'mpegts', 'mp3', 'wav', 'ogg',
  'flac', 'aac', 'aiff', 'amr',
].join(',');

async function convert(input, output, params) {
  await exec('ffmpeg', [
    '-nostdin',
    '-hide_banner',
    '-loglevel', 'error',
    '-y',
    '-protocol_whitelist', 'file,pipe',
    '-format_whitelist', formats,
    '-threads', '2',
    '-i', input,
    ...params,
    '-threads', '2',
    '-fs', String(MAX_SIZE),
    output,
  ], {
    timeout: 120000,
    maxBuffer: 1024 ** 2,
  });

  const { size } = await fs.stat(output);

  if (!size || size >= MAX_SIZE - 65536) {
    throw new Error('Resultado multimedia inválido.');
  }

  return output;
}

async function sendMedia(send, file, dir, filename, type, detected) {
  const source = { url: file };

  const document = () => send({
    document: source,
    mimetype: type,
    fileName: filename,
  });

  try {
    if (type === 'image/gif' && detected?.ext === 'gif') {
      const output = await convert(
        file,
        path.join(dir, 'animation.mp4'),
        [
          '-an',
          '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-c:v', 'libx264',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
        ]
      );

      return await send({
        video: { url: output },
        mimetype: 'video/mp4',
        gifPlayback: true,
      });
    }

    if (['image/jpeg', 'image/png'].includes(type)) {
      return await send({
        image: source,
        mimetype: type,
      });
    }

    if (type.startsWith('image/') && convertible.has(detected?.ext)) {
      const output = await convert(
        file,
        path.join(dir, 'image.png'),
        ['-frames:v', '1']
      );

      return await send({
        image: { url: output },
        mimetype: 'image/png',
      });
    }

    if (type === 'video/mp4') {
      return await send({
        video: source,
        mimetype: type,
      });
    }

    if (type.startsWith('video/') && convertible.has(detected?.ext)) {
      const output = await convert(
        file,
        path.join(dir, 'video.mp4'),
        [
          '-map', '0:v:0',
          '-map', '0:a?',
          '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '23',
          '-pix_fmt', 'yuv420p',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-movflags', '+faststart',
        ]
      );

      return await send({
        video: { url: output },
        mimetype: 'video/mp4',
      });
    }

    if (['audio/mpeg', 'audio/mp4'].includes(type)) {
      return await send({
        audio: source,
        mimetype: type,
        ptt: false,
      });
    }

    if (type.startsWith('audio/') && convertible.has(detected?.ext)) {
      const output = await convert(
        file,
        path.join(dir, 'audio.m4a'),
        [
          '-vn',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-movflags', '+faststart',
        ]
      );

      return await send({
        audio: { url: output },
        mimetype: 'audio/mp4',
        ptt: false,
      });
    }
  } catch {}

  return document();
}

export default {
  name: 'fetch',
  aliases: ['get', 'download'],
  description: 'Descarga y envía archivos desde una URL directa.',

  async execute(m, { personality, bot, args = [], prefix }) {
    const text = args.join(' ') || m.quoted?.text || '';
    const link = text.match(/https?:\/\/[^\s]+/i)?.[0];

    if (!link) {
      return m.reply(
        `> ${personality.emoji('🌳')} Ingresa o responde a una URL.\n\n` +
        `> Ejemplo: *${prefix}fetch https://example.com/file.mp3*`
      );
    }

    await m.react('🕓');

    const dispatcher = new Agent({
      connect: { lookup: publicLookup },
    });

    let dir;

    try {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fetch-'));

      const { res, url } = await request(link, dispatcher);
      const file = path.join(dir, 'source');

      await download(res, file);

      const detected = await fileTypeFromFile(file).catch(() => null);

      let filename = getFilename(res, url);

      const header = res.headers.get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase();

      const type =
        detected?.mime ||
        (header && header !== 'application/octet-stream' ? header : null) ||
        mime.lookup(filename) ||
        'application/octet-stream';

      if (!path.extname(filename)) {
        filename += `.${detected?.ext || mime.extension(type) || 'bin'}`;
      }

      const jid = m.chat || m.key?.remoteJid || m.from;

      const send = content =>
        bot.sendMessage(jid, content, { quoted: m });

      await sendMedia(
        send,
        file,
        dir,
        filename,
        type,
        detected
      );

      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    } finally {
      await dispatcher.destroy().catch(() => {});

      if (dir) {
        await fs.rm(dir, {
          recursive: true,
          force: true,
        }).catch(() => {});
      }
    }
  },
};
