import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import webp from 'node-webpmux';
import { proto, prepareWAMessageMedia } from 'bugleys';
import config from '../../config.js';

const MAX_SECONDS = 25;
const MAX_ANIMATED_BYTES = 500000;
const MAX_STATIC_BYTES = 100000;
const AUDIO_MIME = 'audio/ogg; codecs=opus';

export default {
  name: 's2',
  aliases: ['sticker2'],
  description: 'Crea stickers de imágenes, videos de hasta 25 segundos y stickers con audio.',

  async execute(m, { personality, bot, args, prefix }) {
    const target = m.quoted || m;
    const isImage = target.type === 'imageMessage';
    const isVideo = target.type === 'videoMessage';
    const isSticker = target.type === 'stickerMessage';

    if (!isImage && !isVideo && !isSticker) {
      return m.reply(
        `> ${personality.emoji('🌳')} Responde o envía una imagen, video de hasta ${MAX_SECONDS}s o sticker. Usa *${prefix}s2 -noaudio* para videos sin audio.`
      );
    }

    if (isVideo && Number(target.msg?.seconds || 0) > MAX_SECONDS) {
      return m.reply(
        `> ${personality.emoji('🌳')} El video no debe durar más de *${MAX_SECONDS} segundos*.`
      );
    }

    const react = async emoji => {
      try {
        await m.react(emoji);
      } catch {}
    };

    await react('🕓');

    const stk = new Sticker();
    const { noAudio, meta } = stk.parseArgs(args, personality);

    try {
      const downloaded = await target.download();

      if (!downloaded?.length) {
        throw new StickerError('No se pudo descargar el archivo multimedia.');
      }

      const buffer = Buffer.from(downloaded);

      if (isImage) {
        const sticker = await stk.fromImage(buffer, meta);

        await m.reply({
          sticker
        });
      } else if (isSticker) {
        const sticker = await stk.addExif(buffer, meta);

        await m.reply({
          sticker,
          isAnimated: stk.inspectWebp(sticker).animated
        });
      } else {
        const video = await stk.fromVideo(
          buffer,
          meta,
          !noAudio && !target.msg?.gifPlayback
        );

        let sent = false;

        if (video.audio) {
          try {
            await stk.sendAudioSticker(
              bot.sock,
              m.chat,
              video.audio,
              video.sticker,
              video.seconds,
              meta
            );

            sent = true;
          } catch (err) {
            console.warn('[sticker2] AudioSticker:', err.message);
          }
        }

        if (!sent) {
          await m.reply({
            sticker: video.sticker,
            isAnimated: true
          });
        }
      }

      await react('✅');
    } catch (err) {
      console.error('[sticker2]', err);

      await react('❌');

      await m.reply(
        err instanceof StickerError
          ? `> ❎ ${err.message}`
          : '> ❎ No pude crear el sticker con ese archivo. Prueba con otro.'
      );
    }
  }
};

class StickerError extends Error {}

class Sticker {
  #maxSec = MAX_SECONDS;

  #maxBytes = MAX_ANIMATED_BYTES;

  #exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00,
    0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00,
    0x00, 0x00
  ]);

  #tolerant = [
    '-fflags', '+genpts+discardcorrupt',
    '-err_detect', 'ignore_err',
    '-analyzeduration', '50M',
    '-probesize', '50M'
  ];

  #stages = [
    { period: 50, quality: 80, detail: 512 },
    { period: 50, quality: 60, detail: 512 },
    { period: 100, quality: 55, detail: 512 },
    { period: 100, quality: 40, detail: 512 },
    { period: 125, quality: 30, detail: 512 },
    { period: 200, quality: 25, detail: 512 },
    { period: 200, quality: 18, detail: 384 },
    { period: 250, quality: 15, detail: 320 },
    { period: 250, quality: 10, detail: 256 },
    { period: 500, quality: 8, detail: 192 },
    { period: 500, quality: 5, detail: 128 }
  ];

  parseArgs(args = [], personality) {
    const values = args.map(String);

    const noAudio = values.some(
      t => t.toLowerCase() === '-noaudio'
    );

    const raw = values
      .filter(t => t.toLowerCase() !== '-noaudio')
      .join(' ')
      .trim();

    const emoji = personality.emoji('✨');

    if (!raw) {
      return {
        noAudio,
        meta: {
          packname: personality.name,
          author: personality.name,
          emoji
        }
      };
    }

    const [packname, author = ''] = raw
      .split('|')
      .map(s => s.trim());

    return {
      noAudio,
      meta: {
        packname: packname || personality.name,
        author,
        emoji
      }
    };
  }

  #num(value) {
    if (
      value === null ||
      value === undefined ||
      value === '' ||
      value === 'N/A'
    ) {
      return null;
    }

    const number = Number(value);

    return Number.isFinite(number) ? number : null;
  }

  #tail(stderr) {
    return String(stderr)
      .split(/\r?\n|\r/)
      .map(line => line.trim())
      .filter(Boolean)
      .slice(-10)
      .join(' | ')
      .slice(-1500);
  }

  async #run(command, args, timeout = 120000) {
    return new Promise((resolve, reject) => {
      const proc = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill('SIGKILL');
      }, timeout);

      proc.stdout.on('data', data => {
        stdout = (stdout + data.toString()).slice(-1048576);
      });

      proc.stderr.on('data', data => {
        stderr = (stderr + data.toString()).slice(-65536);
      });

      proc.once('error', err => {
        clearTimeout(timer);

        reject(
          err.code === 'ENOENT'
            ? new Error(`${command} no está instalado o no está en el PATH.`)
            : err
        );
      });

      proc.once('close', (code, signal) => {
        clearTimeout(timer);

        if (code === 0 && !timedOut) {
          return resolve(stdout);
        }

        const reason = timedOut
          ? 'tiempo de espera agotado'
          : signal
            ? `terminó por ${signal}`
            : `código ${code}`;

        const err = new Error(
          `${command}: ${reason}. ${this.#tail(stderr)}`
        );

        err.stderr = stderr;

        reject(err);
      });
    });
  }

  #ffmpeg(args, timeout = 120000) {
    return this.#run(
      'ffmpeg',
      [
        '-hide_banner',
        '-nostdin',
        '-nostats',
        '-v', 'error',
        '-y',
        '-filter_threads', '1',
        ...args
      ],
      timeout
    );
  }

  async #assertFile(file, label) {
    const stat = await fs.stat(file).catch(() => null);

    if (!stat?.size) {
      throw new Error(`No se generó ${label}.`);
    }
  }

  inspectWebp(buffer) {
    if (
      buffer.length < 12 ||
      buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WEBP'
    ) {
      throw new Error('El archivo WebP no es válido.');
    }

    const end = buffer.readUInt32LE(4) + 8;

    if (end > buffer.length) {
      throw new Error('El WebP está incompleto.');
    }

    let offset = 12;
    let milliseconds = 0;
    let frames = 0;
    let width = null;
    let height = null;
    let hasAnimation = false;

    while (offset + 8 <= end) {
      const id = buffer.toString(
        'ascii',
        offset,
        offset + 4
      );

      const size = buffer.readUInt32LE(offset + 4);
      const start = offset + 8;

      if (start + size > end) {
        throw new Error('El WebP contiene un bloque incompleto.');
      }

      if (id === 'VP8X' && size >= 10) {
        width = buffer.readUIntLE(start + 4, 3) + 1;
        height = buffer.readUIntLE(start + 7, 3) + 1;
      }

      if (id === 'ANIM') {
        hasAnimation = true;
      }

      if (id === 'ANMF') {
        if (size < 16) {
          throw new Error('El WebP contiene un frame inválido.');
        }

        const duration = buffer.readUIntLE(start + 12, 3);

        if (duration < 8) {
          throw new Error('El WebP contiene frames demasiado cortos.');
        }

        milliseconds += duration;
        frames++;
      }

      offset = start + size + (size & 1);
    }

    return {
      animated: hasAnimation && frames > 0,
      frames,
      width,
      height,
      milliseconds,
      seconds: milliseconds / 1000
    };
  }

  async #probe(file) {
    try {
      const output = await this.#run(
        'ffprobe',
        [
          '-v', 'error',
          '-show_format',
          '-show_streams',
          '-of', 'json',
          file
        ],
        30000
      );

      const data = JSON.parse(output);
      const streams = data.streams || [];

      const video = streams.find(
        stream =>
          stream.codec_type === 'video' &&
          !stream.disposition?.attached_pic
      );

      const audio = streams.find(
        stream => stream.codec_type === 'audio'
      );

      const fileStart =
        this.#num(data.format?.start_time) ?? 0;

      const videoStart =
        this.#num(video?.start_time) ?? fileStart;

      const videoDuration = this.#num(video?.duration);
      const formatDuration = this.#num(data.format?.duration);

      const duration = [
        videoDuration,
        formatDuration
      ].find(value => value > 0) ?? null;

      return {
        ok: true,
        hasVideo: Boolean(video),
        hasAudio: Boolean(audio),
        videoMap: video ? `0:${video.index}` : '0:v:0',
        audioMap: audio ? `0:${audio.index}` : '0:a:0',
        duration,
        videoStart,
        fileStart,
        vShift: videoStart - fileStart
      };
    } catch (err) {
      console.warn('[sticker2] ffprobe:', err.message);

      return {
        ok: false,
        hasVideo: true,
        hasAudio: true,
        videoMap: '0:v:0',
        audioMap: '0:a:0',
        duration: null,
        videoStart: 0,
        fileStart: 0,
        vShift: 0
      };
    }
  }

  #scale(size) {
    return [
      `scale=w='max(2,2*trunc(if(gte(dar,1),${size},${size}*dar)/2))'`,
      `h='max(2,2*trunc(if(gte(dar,1),${size}/dar,${size})/2))'`,
      'flags=bicubic'
    ].join(':');
  }

  #geometry(detail = 512) {
    const filters = [
      this.#scale(detail),
      'setsar=1'
    ];

    if (detail !== 512) {
      filters.push(
        this.#scale(512),
        'setsar=1'
      );
    }

    filters.push(
      'format=bgra',
      'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0',
      'setsar=1'
    );

    return filters;
  }

  async addExif(
    webpBuf,
    {
      packname = config.botName,
      author = 'Naut, SoyMaycol',
      emoji = '✨'
    } = {}
  ) {
    const packId = crypto
      .createHash('sha256')
      .update(`${packname}|${author}`)
      .digest('hex')
      .slice(0, 32);

    const json = Buffer.from(
      JSON.stringify({
        'sticker-pack-id': packId,
        'sticker-pack-name': String(packname).slice(0, 128),
        'sticker-pack-publisher': String(author).slice(0, 128),
        emojis: [String(emoji)]
      })
    );

    const exif = Buffer.concat([
      this.#exifHeader,
      json
    ]);

    exif.writeUIntLE(json.length, 14, 4);

    const img = new webp.Image();

    await img.load(webpBuf);

    img.exif = exif;

    const result = Buffer.from(await img.save(null));

    this.inspectWebp(result);

    return result;
  }

  async fromImage(buffer, meta) {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'arc-sticker-image-')
    );

    const input = path.join(dir, 'input');
    const output = path.join(dir, 'output.webp');

    let lastError;

    try {
      await fs.writeFile(input, buffer);

      for (const quality of [90, 75, 60, 45, 30, 15, 8]) {
        try {
          await this.#ffmpeg([
            '-i', input,
            '-map', '0:v:0',
            '-frames:v', '1',
            '-an',
            '-sn',
            '-dn',
            '-vf', this.#geometry().join(','),
            '-c:v', 'libwebp',
            '-lossless', '0',
            '-compression_level', '6',
            '-quality', String(quality),
            '-f', 'webp',
            output
          ]);

          await this.#assertFile(output, 'la imagen WebP');

          const sticker = await this.addExif(
            await fs.readFile(output),
            meta
          );

          if (sticker.length <= MAX_STATIC_BYTES) {
            return sticker;
          }
        } catch (err) {
          lastError = err;
        }
      }

      if (lastError) {
        console.warn('[sticker2] Imagen:', lastError.message);
      }

      throw new StickerError(
        'No se pudo crear un sticker compatible con esa imagen.'
      );
    } finally {
      await fs.rm(dir, {
        recursive: true,
        force: true
      }).catch(() => {});
    }
  }

  async #toWebp(source, output, stage, meta) {
    const { period, quality, detail } = stage;

    const filters = [
      'setpts=PTS-STARTPTS',
      `fps=1000/${period}:round=up`,
      ...this.#geometry(detail)
    ].join(',');

    let lastError;

    for (const encoder of ['libwebp_anim', 'libwebp']) {
      try {
        await fs.rm(output, {
          force: true
        }).catch(() => {});

        await this.#ffmpeg([
          ...source.pre,
          '-i', source.file,
          '-map', source.map,
          '-an',
          '-sn',
          '-dn',
          '-map_metadata', '-1',
          '-t', String(this.#maxSec),
          '-vf', filters,
          '-c:v', encoder,
          '-lossless', '0',
          '-compression_level', '4',
          '-quality', String(quality),
          '-loop', '0',
          '-f', 'webp',
          output
        ], 180000);

        await this.#assertFile(output, 'el WebP animado');

        const sticker = await this.addExif(
          await fs.readFile(output),
          meta
        );

        const info = this.inspectWebp(sticker);

        if (!info.animated || info.frames < 1) {
          throw new Error('El encoder produjo un WebP estático.');
        }

        if (info.width !== 512 || info.height !== 512) {
          throw new Error('La resolución del sticker es inválida.');
        }

        if (
          info.milliseconds <= 0 ||
          info.milliseconds > this.#maxSec * 1000
        ) {
          throw new Error('La duración del WebP es inválida.');
        }

        return {
          sticker,
          seconds: info.seconds,
          frames: info.frames
        };
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error(
      'No se pudo codificar el WebP.'
    );
  }

  #plans(raw, dir, info) {
    return [
      {
        name: 'normal',
        prepare: async () => ({
          file: raw,
          pre: [],
          map: info.videoMap
        })
      },
      {
        name: 'tolerante',
        prepare: async () => ({
          file: raw,
          pre: this.#tolerant,
          map: info.videoMap
        })
      },
      {
        name: 'un hilo',
        prepare: async () => ({
          file: raw,
          pre: [
            '-threads', '1',
            ...this.#tolerant
          ],
          map: info.videoMap
        })
      },
      {
        name: 'remux',
        prepare: async () => {
          const file = path.join(dir, 'remux.mkv');

          await this.#ffmpeg([
            ...this.#tolerant,
            '-i', raw,
            '-map', info.videoMap,
            '-c:v', 'copy',
            '-an',
            '-sn',
            '-dn',
            '-map_metadata', '-1',
            '-avoid_negative_ts', 'make_zero',
            '-f', 'matroska',
            file
          ]);

          await this.#assertFile(file, 'el remux');

          return {
            file,
            pre: [],
            map: '0:v:0'
          };
        }
      }
    ];
  }

  #selectStages(duration) {
    if (!duration || duration <= 8) {
      return this.#stages;
    }

    if (duration <= 15) {
      return this.#stages.slice(1);
    }

    return this.#stages.slice(2);
  }

  async #fit(plans, dir, meta, duration) {
    const output = path.join(dir, 'output.webp');
    const stages = this.#selectStages(duration);

    let validOutput = false;
    let lastError;

    for (const plan of plans) {
      let source;

      try {
        source = await plan.prepare();
      } catch (err) {
        lastError = err;

        console.warn(
          `[sticker2] ${plan.name}:`,
          err.message
        );

        continue;
      }

      let decoded = false;

      for (const stage of stages) {
        try {
          const result = await this.#toWebp(
            source,
            output,
            stage,
            meta
          );

          validOutput = true;
          decoded = true;

          console.log(
            `[sticker2] ${plan.name} | ` +
            `${1000 / stage.period} FPS | ` +
            `Q${stage.quality} | ` +
            `${result.seconds.toFixed(3)}s | ` +
            `${result.frames} frames | ` +
            `${(result.sticker.length / 1000).toFixed(1)} KB`
          );

          if (result.sticker.length <= this.#maxBytes) {
            return result;
          }
        } catch (err) {
          lastError = err;

          console.warn(
            `[sticker2] ${plan.name} Q${stage.quality}:`,
            err.message
          );

          if (!decoded) {
            break;
          }
        }
      }

      if (decoded) {
        break;
      }
    }

    if (validOutput) {
      throw new StickerError(
        'El video es demasiado complejo para crear un sticker compatible. Prueba con uno más sencillo o corto.'
      );
    }

    console.error('[sticker2] WebP:', lastError?.message);

    throw new StickerError(
      'No se pudo procesar ese video. Prueba con otro.'
    );
  }

  async #validateAudio(file, seconds) {
    await this.#assertFile(file, 'el audio');

    const buffer = await fs.readFile(file);

    if (
      buffer.length < 100 ||
      buffer.toString('ascii', 0, 4) !== 'OggS' ||
      !buffer.includes(Buffer.from('OpusHead'))
    ) {
      throw new Error('El audio no contiene un Ogg Opus válido.');
    }

    const output = await this.#run(
      'ffprobe',
      [
        '-v', 'error',
        '-show_streams',
        '-show_format',
        '-of', 'json',
        file
      ],
      30000
    );

    const data = JSON.parse(output);
    const streams = data.streams || [];

    const stream = streams.find(
      item => item.codec_type === 'audio'
    );

    if (
      streams.length !== 1 ||
      stream?.codec_name !== 'opus' ||
      Number(stream.sample_rate) !== 48000 ||
      Number(stream.channels) !== 1
    ) {
      throw new Error('El formato del audio no es compatible.');
    }

    const actual = this.#num(data.format?.duration);

    if (
      actual !== null &&
      Math.abs(actual - seconds) > 0.1
    ) {
      throw new Error('La duración del audio no coincide con el sticker.');
    }

    return buffer;
  }

  async #audio(raw, seconds, info, dir) {
    const output = path.join(dir, 'audio.ogg');
    const duration = seconds.toFixed(3);

    const filters = [
      `asetpts=PTS-(${info.vShift.toFixed(6)})/TB`,
      'aresample=48000:async=1000:first_pts=0',
      'apad',
      `atrim=duration=${duration}`,
      'asetpts=PTS-STARTPTS'
    ].join(',');

    const strategies = [
      {
        pre: [],
        encoder: [
          '-c:a', 'libopus',
          '-b:a', '64k',
          '-vbr', 'on',
          '-application', 'audio',
          '-compression_level', '10',
          '-frame_duration', '20'
        ]
      },
      {
        pre: this.#tolerant,
        encoder: [
          '-c:a', 'libopus',
          '-b:a', '48k',
          '-application', 'audio',
          '-frame_duration', '20'
        ]
      },
      {
        pre: this.#tolerant,
        encoder: [
          '-c:a', 'libopus',
          '-b:a', '32k',
          '-application', 'audio'
        ]
      },
      {
        pre: this.#tolerant,
        encoder: [
          '-c:a', 'opus',
          '-strict', '-2',
          '-b:a', '48k'
        ]
      }
    ];

    let lastError;

    for (const strategy of strategies) {
      try {
        await fs.rm(output, {
          force: true
        }).catch(() => {});

        await this.#ffmpeg([
          ...strategy.pre,
          '-i', raw,
          '-map', info.audioMap,
          '-vn',
          '-sn',
          '-dn',
          '-map_metadata', '-1',
          '-af', filters,
          '-t', duration,
          '-ac', '1',
          '-ar', '48000',
          ...strategy.encoder,
          '-f', 'ogg',
          output
        ]);

        return await this.#validateAudio(
          output,
          seconds
        );
      } catch (err) {
        lastError = err;

        console.warn(
          '[sticker2] Audio:',
          err.message
        );
      }
    }

    throw lastError || new Error(
      'No se pudo extraer el audio.'
    );
  }

  async fromVideo(buffer, meta, includeAudio) {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'arc-sticker-video-')
    );

    const raw = path.join(dir, 'input');

    try {
      await fs.writeFile(raw, buffer);

      const info = await this.#probe(raw);

      if (info.ok && !info.hasVideo) {
        throw new StickerError(
          'El archivo no contiene video.'
        );
      }

      if (
        info.duration !== null &&
        info.duration > this.#maxSec + 0.05
      ) {
        throw new StickerError(
          `El video no debe durar más de ${this.#maxSec} segundos.`
        );
      }

      const result = await this.#fit(
        this.#plans(raw, dir, info),
        dir,
        meta,
        info.duration
      );

      let audio = null;

      if (includeAudio && info.hasAudio) {
        try {
          audio = await this.#audio(
            raw,
            result.seconds,
            info,
            dir
          );
        } catch (err) {
          console.warn(
            '[sticker2] No se pudo incorporar el audio:',
            err.message
          );
        }
      }

      return {
        sticker: result.sticker,
        seconds: result.seconds,
        frames: result.frames,
        audio
      };
    } finally {
      await fs.rm(dir, {
        recursive: true,
        force: true
      }).catch(() => {});
    }
  }

  #validatePayload(payload) {
    const encoded = proto.Message.encode(payload).finish();
    const decoded = proto.Message.decode(encoded);

    const sticker =
      decoded.audioStickerMessage?.message?.stickerMessage;

    const audio = sticker?.audioMessage;

    if (!sticker || !audio) {
      throw new Error(
        'La versión instalada de Baileys no serializa AudioSticker correctamente.'
      );
    }

    if (decoded.stickerMessage) {
      throw new Error(
        'El mensaje contiene un sticker duplicado.'
      );
    }

    if (
      !sticker.mediaKey?.length ||
      !sticker.directPath ||
      !sticker.fileSha256?.length ||
      !audio.mediaKey?.length ||
      !audio.directPath ||
      !audio.fileSha256?.length
    ) {
      throw new Error(
        'El sticker o el audio no tienen metadatos multimedia válidos.'
      );
    }

    if (
      audio.mimetype !== AUDIO_MIME ||
      !sticker.isAnimated ||
      !audio.seconds
    ) {
      throw new Error(
        'El mensaje AudioSticker contiene propiedades incompatibles.'
      );
    }

    return true;
  }

  async sendAudioSticker(
    sock,
    jid,
    audio,
    sticker,
    seconds,
    meta = {}
  ) {
    if (
      !sock?.waUploadToServer ||
      !sock?.relayMessage
    ) {
      throw new Error(
        'La conexión no permite enviar stickers con audio.'
      );
    }

    const info = this.inspectWebp(sticker);

    if (!info.animated) {
      throw new Error('El sticker no contiene una animación válida.');
    }

    if (sticker.length > this.#maxBytes) {
      throw new Error('El sticker supera el límite de tamaño.');
    }

    const duration = Math.max(
      1,
      Math.min(
        this.#maxSec,
        Math.ceil(info.seconds || seconds)
      )
    );

    const options = {
      upload: sock.waUploadToServer
    };

    const [audioMedia, stickerMedia] = await Promise.all([
      prepareWAMessageMedia(
        {
          audio,
          mimetype: AUDIO_MIME,
          ptt: false,
          seconds: duration
        },
        options
      ),

      prepareWAMessageMedia(
        {
          sticker,
          mimetype: 'image/webp',
          isAnimated: true,
          width: 512,
          height: 512
        },
        options
      )
    ]);

    if (
      !audioMedia?.audioMessage ||
      !stickerMedia?.stickerMessage
    ) {
      throw new Error(
        'No se pudo preparar el contenido multimedia.'
      );
    }

    const audioMessage = audioMedia.audioMessage;

    audioMessage.mimetype = AUDIO_MIME;
    audioMessage.seconds = duration;
    audioMessage.ptt = false;

    const stickerMessage = stickerMedia.stickerMessage;

    stickerMessage.isAnimated = true;
    stickerMessage.width = 512;
    stickerMessage.height = 512;
    stickerMessage.mimetype = 'image/webp';
    stickerMessage.stickerSentTs = Date.now();
    stickerMessage.emojis = String(meta.emoji || '✨');
    stickerMessage.audioMessage = audioMessage;

    const payload = Object.assign(
      Object.create({
        stickerMessage
      }),
      {
        audioStickerMessage: {
          message: {
            stickerMessage
          }
        },
        messageContextInfo: {
          messageSecret: crypto.randomBytes(32)
        }
      }
    );

    this.#validatePayload(payload);

    await sock.relayMessage(
      jid,
      payload,
      {}
    );
  }
}