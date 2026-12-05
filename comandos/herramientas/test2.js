import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import webp from 'node-webpmux';
import {
  proto,
  prepareWAMessageMedia,
  generateWAMessageFromContent
} from 'bugleys';
import config from '../../config.js';

const MAX_SECONDS = 25;
const MAX_BYTES = 850 * 1024;
const AUDIO_MIME = 'audio/ogg; codecs=opus';

export default {
  name: 's2',
  aliases: ['sticker2'],
  description: 'Crea stickers animados de hasta 25 segundos con audio y FPS adaptativos.',

  async execute(m, { personality, bot, args, prefix }) {
    const target = m.quoted || m;
    const isImage = target.type === 'imageMessage';
    const isVideo = target.type === 'videoMessage';
    const isSticker = target.type === 'stickerMessage';

    if (!isImage && !isVideo && !isSticker) {
      return m.reply(
        `> ${personality.emoji('🌳')} Responde o envía una imagen, video de hasta 25 segundos o sticker.\n\n` +
        `> *${prefix}s2 -st* Audio reforzado.\n` +
        `> *${prefix}s2 -noaudio* Sin audio.`
      );
    }

    if (isVideo && Number(target.msg?.seconds || 0) > MAX_SECONDS) {
      return m.reply(
        `> ${personality.emoji('🌳')} El video no debe durar más de *25 segundos*.`
      );
    }

    const react = async emoji => {
      try {
        await m.react(emoji);
      } catch {}
    };

    await react('🕓');

    const stk = new Sticker();

    try {
      const { noAudio, strongAudio, meta } = stk.parseArgs(
        args,
        personality
      );

      const sock = bot.sock;
      const quoted = stk.getQuoted(m);
      const data = await target.download();

      if (!data?.length) {
        throw new StickerError('No se pudo descargar el archivo.');
      }

      const buffer = Buffer.from(data);

      if (isImage) {
        const sticker = await stk.fromImage(buffer, meta);

        await sock.sendMessage(
          m.chat,
          { sticker },
          { quoted }
        );
      } else if (isSticker) {
        const sticker = await stk.addExif(buffer, meta);

        await sock.sendMessage(
          m.chat,
          {
            sticker,
            isAnimated: stk.inspectWebp(sticker).animated
          },
          { quoted }
        );
      } else {
        const video = await stk.fromVideo(
          buffer,
          meta,
          !noAudio && !target.msg?.gifPlayback,
          strongAudio
        );

        let sent = false;

        if (video.audio) {
          try {
            await stk.sendAudioSticker(
              sock,
              m.chat,
              video.audio,
              video.sticker,
              video.seconds,
              quoted
            );

            sent = true;
          } catch (err) {
            console.warn('[sticker2] AudioSticker:', err.message);
          }
        }

        if (!sent) {
          await sock.sendMessage(
            m.chat,
            {
              sticker: video.sticker,
              isAnimated: true
            },
            { quoted }
          );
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
    { fps: 30, quality: 80, detail: 512 },
    { fps: 30, quality: 60, detail: 512 },
    { fps: 25, quality: 65, detail: 512 },
    { fps: 24, quality: 55, detail: 512 },
    { fps: 20, quality: 55, detail: 512 },
    { fps: 18, quality: 45, detail: 512 },
    { fps: 15, quality: 45, detail: 512 },
    { fps: 12, quality: 45, detail: 512 },
    { fps: 12, quality: 35, detail: 448 },
    { fps: 12, quality: 25, detail: 384 },
    { fps: 12, quality: 18, detail: 320 },
    { fps: 12, quality: 12, detail: 256 },
    { fps: 12, quality: 8, detail: 192 },
    { fps: 12, quality: 4, detail: 128 }
  ];

  getQuoted(m) {
    for (const candidate of [m.raw, m.fakeObj, m]) {
      if (candidate?.key?.id && candidate?.message) {
        return {
          key: {
            ...candidate.key,
            remoteJid: candidate.key.remoteJid || m.chat
          },
          message: candidate.message,
          participant:
            candidate.participant ||
            candidate.key.participant ||
            m.sender
        };
      }
    }

    if (m.key?.id && m.type && m.msg) {
      return {
        key: {
          ...m.key,
          remoteJid: m.key.remoteJid || m.chat
        },
        message: {
          [m.type]: m.msg
        },
        participant: m.key.participant || m.sender
      };
    }

    if (m.id && m.chat && typeof m.text === 'string') {
      return {
        key: {
          id: m.id,
          remoteJid: m.chat,
          participant: m.isGroup ? m.sender : undefined,
          fromMe: Boolean(m.fromMe)
        },
        message: {
          conversation: m.text
        },
        participant: m.sender
      };
    }

    throw new StickerError(
      'No se pudo identificar el mensaje original.'
    );
  }

  parseArgs(args = [], personality) {
    const values = args.map(String);

    const noAudio = values.some(
      value => value.toLowerCase() === '-noaudio'
    );

    const strongAudio = values.some(
      value => value.toLowerCase() === '-st'
    );

    const raw = values
      .filter(value =>
        !['-noaudio', '-st'].includes(value.toLowerCase())
      )
      .join(' ')
      .trim();

    const emoji = personality.emoji('✨');

    if (!raw) {
      return {
        noAudio,
        strongAudio,
        meta: {
          packname: personality.name,
          author: personality.name,
          emoji
        }
      };
    }

    const [packname, author = ''] = raw
      .split('|')
      .map(value => value.trim());

    return {
      noAudio,
      strongAudio,
      meta: {
        packname: packname || personality.name,
        author,
        emoji
      }
    };
  }

  #num(value) {
    if (
      value === undefined ||
      value === null ||
      value === '' ||
      value === 'N/A'
    ) {
      return null;
    }

    const number = Number(value);

    return Number.isFinite(number) ? number : null;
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
        reject(err);
      });

      proc.once('close', (code, signal) => {
        clearTimeout(timer);

        if (code === 0 && !timedOut) {
          return resolve(stdout);
        }

        const reason = timedOut
          ? 'tiempo agotado'
          : signal || code;

        const error = new Error(
          `${command}: ${reason}\n${stderr.slice(-2000)}`
        );

        error.stderr = stderr;

        reject(error);
      });
    });
  }

  #ffmpeg(args, timeout = 180000) {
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

  async #assertFile(file) {
    const stat = await fs.stat(file).catch(() => null);

    if (!stat?.size) {
      throw new Error('No se generó el archivo multimedia.');
    }
  }

  inspectWebp(buffer) {
    if (
      buffer.length < 12 ||
      buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WEBP'
    ) {
      throw new Error('WebP inválido.');
    }

    const end = buffer.readUInt32LE(4) + 8;

    if (end > buffer.length) {
      throw new Error('WebP incompleto.');
    }

    let offset = 12;
    let milliseconds = 0;
    let frames = 0;
    let width = null;
    let height = null;
    let animated = false;

    while (offset + 8 <= end) {
      const id = buffer.toString(
        'ascii',
        offset,
        offset + 4
      );

      const size = buffer.readUInt32LE(offset + 4);
      const start = offset + 8;

      if (start + size > end) {
        throw new Error('Bloque WebP inválido.');
      }

      if (id === 'VP8X' && size >= 10) {
        width = buffer.readUIntLE(start + 4, 3) + 1;
        height = buffer.readUIntLE(start + 7, 3) + 1;
      }

      if (id === 'ANIM') {
        animated = true;
      }

      if (id === 'ANMF') {
        if (size < 16) {
          throw new Error('Fotograma WebP inválido.');
        }

        const duration = buffer.readUIntLE(start + 12, 3);

        if (duration <= 0) {
          throw new Error('Duración de fotograma inválida.');
        }

        milliseconds += duration;
        frames++;
      }

      offset = start + size + (size & 1);
    }

    return {
      animated: animated && frames > 0,
      frames,
      width,
      height,
      milliseconds,
      seconds: milliseconds / 1000,
      fps: milliseconds > 0
        ? frames * 1000 / milliseconds
        : 0
    };
  }

  async #probe(file) {
    try {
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

      const duration = [
        this.#num(video?.duration),
        this.#num(data.format?.duration)
      ].find(value => value > 0) ?? null;

      return {
        ok: true,
        hasVideo: Boolean(video),
        hasAudio: Boolean(audio),
        videoMap: video ? `0:${video.index}` : '0:v:0',
        audioMap: audio ? `0:${audio.index}` : '0:a:0',
        duration,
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
        vShift: 0
      };
    }
  }

  #scale(size, flags = 'bicubic') {
    return [
      `scale=w='max(2,2*trunc(if(gte(dar,1),${size},${size}*dar)/2))'`,
      `h='max(2,2*trunc(if(gte(dar,1),${size}/dar,${size})/2))'`,
      `flags=${flags}`
    ].join(':');
  }

  #geometry(detail = 512) {
    const filters = [
      this.#scale(detail, 'lanczos'),
      'setsar=1'
    ];

    if (detail < 512) {
      filters.push(
        this.#scale(512, 'bicubic'),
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
    buffer,
    {
      packname = config.botName,
      author = 'Naut, SoyMaycol',
      emoji = '✨'
    } = {}
  ) {
    const id = crypto
      .createHash('sha256')
      .update(`${packname}|${author}`)
      .digest('hex')
      .slice(0, 32);

    const json = Buffer.from(
      JSON.stringify({
        'sticker-pack-id': id,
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

    const image = new webp.Image();

    await image.load(buffer);

    image.exif = exif;

    const result = Buffer.from(
      await image.save(null)
    );

    this.inspectWebp(result);

    return result;
  }

  async fromImage(buffer, meta) {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'sticker2-image-')
    );

    const input = path.join(dir, 'input');
    const output = path.join(dir, 'output.webp');

    try {
      await fs.writeFile(input, buffer);

      for (const quality of [95, 85, 75, 60, 45, 30, 15, 5]) {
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
            '-quality', String(quality),
            '-compression_level', '6',
            '-f', 'webp',
            output
          ]);

          await this.#assertFile(output);

          const sticker = await this.addExif(
            await fs.readFile(output),
            meta
          );

          if (sticker.length <= 100000) {
            return sticker;
          }
        } catch (err) {
          console.warn('[sticker2] Imagen:', err.message);
        }
      }

      throw new StickerError(
        'No se pudo crear el sticker con esa imagen.'
      );
    } finally {
      await fs.rm(dir, {
        recursive: true,
        force: true
      }).catch(() => {});
    }
  }

  async #toWebp(source, output, stage, meta) {
    const filters = [
      'setpts=PTS-STARTPTS',
      `fps=${stage.fps}:round=near`,
      ...this.#geometry(stage.detail)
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
          '-t', String(MAX_SECONDS),
          '-vf', filters,
          '-c:v', encoder,
          '-lossless', '0',
          '-quality', String(stage.quality),
          '-compression_level', '4',
          '-loop', '0',
          '-f', 'webp',
          output
        ]);

        await this.#assertFile(output);

        const sticker = await this.addExif(
          await fs.readFile(output),
          meta
        );

        const info = this.inspectWebp(sticker);

        if (!info.animated) {
          throw new Error('El resultado no contiene animación.');
        }

        if (info.width !== 512 || info.height !== 512) {
          throw new Error('Resolución inválida.');
        }

        if (
          info.milliseconds <= 0 ||
          info.milliseconds > MAX_SECONDS * 1000 + 85
        ) {
          throw new Error('Duración inválida.');
        }

        return {
          sticker,
          seconds: info.seconds,
          frames: info.frames,
          fps: info.fps,
          targetFps: stage.fps
        };
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error(
      'No se pudo generar la animación.'
    );
  }

  #plans(raw, dir, info) {
    return [
      {
        name: 'normal',
        prepare: async () => ({
          file: raw,
          map: info.videoMap,
          pre: []
        })
      },
      {
        name: 'tolerante',
        prepare: async () => ({
          file: raw,
          map: info.videoMap,
          pre: this.#tolerant
        })
      },
      {
        name: 'un hilo',
        prepare: async () => ({
          file: raw,
          map: info.videoMap,
          pre: [
            '-threads', '1',
            ...this.#tolerant
          ]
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

          await this.#assertFile(file);

          return {
            file,
            map: '0:v:0',
            pre: []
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

    return this.#stages.slice(3);
  }

  async #fit(raw, dir, meta, info) {
    const output = path.join(dir, 'output.webp');
    const plans = this.#plans(raw, dir, info);
    const stages = this.#selectStages(info.duration);

    let decoded = false;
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

      let strategyWorked = false;
      let consecutiveErrors = 0;

      for (const stage of stages) {
        try {
          const result = await this.#toWebp(
            source,
            output,
            stage,
            meta
          );

          decoded = true;
          strategyWorked = true;
          consecutiveErrors = 0;

          console.log(
            `[sticker2] ${plan.name} | ` +
            `${stage.fps} FPS objetivo | ` +
            `${result.fps.toFixed(2)} FPS WebP | ` +
            `${result.frames} frames | ` +
            `Q${stage.quality} | ` +
            `${result.seconds.toFixed(3)}s | ` +
            `${(result.sticker.length / 1024).toFixed(2)} KiB`
          );

          if (result.sticker.length <= MAX_BYTES) {
            return result;
          }
        } catch (err) {
          lastError = err;
          consecutiveErrors++;

          console.warn(
            `[sticker2] ${plan.name}:`,
            err.message
          );

          if (!strategyWorked && consecutiveErrors >= 2) {
            break;
          }
        }
      }

      if (strategyWorked) {
        break;
      }
    }

    if (decoded) {
      throw new StickerError(
        'El video supera el tamaño permitido incluso a 12 FPS. Prueba con uno más corto.'
      );
    }

    console.error('[sticker2] WebP:', lastError);

    throw new StickerError(
      'No se pudo procesar ese video.'
    );
  }

  async #validateAudio(file, seconds) {
    await this.#assertFile(file);

    const audio = await fs.readFile(file);

    if (
      audio.length < 100 ||
      audio.toString('ascii', 0, 4) !== 'OggS' ||
      !audio.includes(Buffer.from('OpusHead'))
    ) {
      throw new Error('Audio Ogg Opus inválido.');
    }

    let output;

    try {
      output = await this.#run(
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
    } catch {
      return audio;
    }

    const data = JSON.parse(output);
    const streams = data.streams || [];

    const stream = streams.find(
      item => item.codec_type === 'audio'
    );

    if (
      stream?.codec_name !== 'opus' ||
      Number(stream.sample_rate) !== 48000 ||
      Number(stream.channels) !== 1
    ) {
      throw new Error('Formato de audio incompatible.');
    }

    const actual = this.#num(data.format?.duration);

    if (
      actual !== null &&
      Math.abs(actual - seconds) > 0.15
    ) {
      throw new Error(
        'La duración del audio no coincide con la animación.'
      );
    }

    return audio;
  }

  async #audio(
    raw,
    seconds,
    info,
    dir,
    strongAudio = false
  ) {
    const output = path.join(dir, 'audio.ogg');
    const duration = seconds.toFixed(3);

    const baseFilters = [
      `asetpts=PTS-(${info.vShift.toFixed(6)})/TB`,
      'aresample=48000:async=1000:first_pts=0',
      'apad',
      `atrim=duration=${duration}`,
      'asetpts=PTS-STARTPTS'
    ];

    const audioFilters = strongAudio
      ? [
          [
            ...baseFilters,
            'loudnorm=I=-16:TP=-2:LRA=11'
          ],
          baseFilters
        ]
      : [baseFilters];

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
          '-c:a', 'opus',
          '-strict', '-2',
          '-b:a', '48k'
        ]
      }
    ];

    let lastError;

    for (const filters of audioFilters) {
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
            '-af', filters.join(','),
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
    }

    throw lastError || new Error(
      'No se pudo extraer el audio.'
    );
  }

  async fromVideo(
    buffer,
    meta,
    includeAudio,
    strongAudio = false
  ) {
    const dir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'sticker2-video-')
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
        info.duration > MAX_SECONDS + 0.05
      ) {
        throw new StickerError(
          'El video no debe durar más de 25 segundos.'
        );
      }

      const result = await this.#fit(
        raw,
        dir,
        meta,
        info
      );

      let audio = null;

      if (includeAudio && info.hasAudio) {
        try {
          audio = await this.#audio(
            raw,
            result.seconds,
            info,
            dir,
            strongAudio
          );
        } catch (err) {
          console.warn(
            '[sticker2] Audio:',
            err.message
          );
        }
      }

      return {
        ...result,
        audio
      };
    } finally {
      await fs.rm(dir, {
        recursive: true,
        force: true
      }).catch(() => {});
    }
  }

  async sendAudioSticker(
    sock,
    jid,
    audio,
    sticker,
    seconds,
    quoted
  ) {
    if (
      !sock?.waUploadToServer ||
      !sock?.relayMessage
    ) {
      throw new Error('Conexión incompatible.');
    }

    const duration = Math.max(
      1,
      Math.min(
        MAX_SECONDS,
        Math.round(seconds)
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
        'No se pudo preparar el sticker con audio.'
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
    stickerMessage.audioMessage = audioMessage;
    stickerMessage.stickerSentTs = Date.now();

    const generated = generateWAMessageFromContent(
      jid,
      { stickerMessage },
      {
        quoted,
        userJid: sock.user?.id
      }
    );

    const quotedSticker =
      generated.message?.stickerMessage;

    if (!quotedSticker?.contextInfo?.stanzaId) {
      throw new Error(
        'No se pudo incorporar la cita al sticker.'
      );
    }

    const payload = Object.assign(
      Object.create({
        stickerMessage: quotedSticker
      }),
      {
        audioStickerMessage: {
          message: {
            stickerMessage: quotedSticker
          }
        },
        messageContextInfo: {
          messageSecret: crypto.randomBytes(32)
        }
      }
    );

    const decoded = proto.Message.decode(
      proto.Message.encode(payload).finish()
    );

    const nested =
      decoded.audioStickerMessage?.message?.stickerMessage;

    if (
      !nested?.audioMessage ||
      nested.contextInfo?.stanzaId !== quoted.key.id ||
      decoded.stickerMessage
    ) {
      throw new Error(
        'No se pudo serializar el sticker con audio y cita.'
      );
    }

    await sock.relayMessage(
      jid,
      payload,
      {
        messageId: generated.key.id
      }
    );
  }
}