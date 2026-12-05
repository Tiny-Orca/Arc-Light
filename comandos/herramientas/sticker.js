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

const MAX_SECONDS = 15;
const MAX_BYTES = 850 * 1024;
const AUDIO_MIME = 'audio/ogg; codecs=opus';

export default {
  name: 's',
  aliases: ['sticker'],
  description: 'Crea stickers animados con audio sincronizado y reforzado.',

  async execute(m, { personality, bot, args, prefix }) {
    const target = m.quoted || m;
    const isImage = target.type === 'imageMessage';
    const isVideo = target.type === 'videoMessage';
    const isSticker = target.type === 'stickerMessage';

    if (!isImage && !isVideo && !isSticker) {
      return m.reply(
        `> ${personality.emoji('🌳')} Responde o envía una imagen, video de hasta 15 segundos o sticker. Usa *${prefix}s2 -noaudio* para eliminar el audio.`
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
      const { noAudio, meta } = stk.parseArgs(args, personality);
      const sock = bot.sock;
      const quoted = stk.getQuoted(m);
      const downloaded = await target.download();

      if (!downloaded?.length) {
        throw new StickerError('No se pudo descargar el archivo.');
      }

      const buffer = Buffer.from(downloaded);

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
          !noAudio && !target.msg?.gifPlayback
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
    '-analyzeduration', '20M',
    '-probesize', '20M'
  ];

  #stages = [
    { fps: 30, quality: 75, detail: 512 },
    { fps: 24, quality: 60, detail: 512 },
    { fps: 20, quality: 50, detail: 512 },
    { fps: 15, quality: 40, detail: 448 },
    { fps: 12, quality: 30, detail: 384 },
    { fps: 12, quality: 18, detail: 256 },
    { fps: 12, quality: 8, detail: 128 }
  ];

  parseArgs(args = [], personality) {
    const values = args.map(String);

    const noAudio = values.some(
      value => value.toLowerCase() === '-noaudio'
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
      meta: {
        packname: packname || personality.name,
        author,
        emoji
      }
    };
  }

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

  #rate(value) {
    const [n, d] = String(value || '').split('/').map(Number);
    const rate = d ? n / d : n;

    return Number.isFinite(rate) && rate > 0
      ? rate
      : null;
  }

  async #run(command, args, timeout = 60000) {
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
        stdout = (stdout + data).slice(-1048576);
      });

      proc.stderr.on('data', data => {
        stderr = (stderr + data).slice(-65536);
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
          `${command}: ${reason}\n${stderr.slice(-1500)}`
        );

        error.stderr = stderr;

        reject(error);
      });
    });
  }

  #ffmpeg(args, timeout = 60000) {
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

  async #firstVideoTimestamp(file, index, fallback) {
    try {
      const output = await this.#run(
        'ffprobe',
        [
          '-v', 'error',
          '-select_streams', String(index),
          '-read_intervals', '%+#32',
          '-show_frames',
          '-show_entries', 'frame=best_effort_timestamp_time,pts_time',
          '-of', 'json',
          file
        ],
        10000
      );

      const data = JSON.parse(output);

      for (const frame of data.frames || []) {
        const timestamp =
          this.#num(frame.best_effort_timestamp_time) ??
          this.#num(frame.pts_time);

        if (timestamp !== null) {
          return timestamp;
        }
      }
    } catch {}

    return fallback;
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
        15000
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

      const videoStart = video
        ? await this.#firstVideoTimestamp(
            file,
            video.index,
            this.#num(video.start_time)
          )
        : null;

      const timeBase = this.#rate(video?.time_base);
      const durationTs = this.#num(video?.duration_ts);

      const duration = [
        this.#num(video?.duration),
        durationTs !== null && timeBase
          ? durationTs * timeBase
          : null
      ].find(value => value > 0) ?? null;

      const fps =
        this.#rate(video?.avg_frame_rate) ||
        this.#rate(video?.r_frame_rate) ||
        25;

      return {
        ok: true,
        hasVideo: Boolean(video),
        hasAudio: Boolean(audio),
        videoMap: video ? `0:${video.index}` : '0:v:0',
        audioMap: audio ? `0:${audio.index}` : '0:a:0',
        duration,
        formatDuration: this.#num(data.format?.duration),
        fps,
        videoStart,
        vShift: (videoStart ?? fileStart) - fileStart
      };
    } catch {
      return {
        ok: false,
        hasVideo: true,
        hasAudio: true,
        videoMap: '0:v:0',
        audioMap: '0:a:0',
        duration: null,
        formatDuration: null,
        fps: 25,
        videoStart: null,
        vShift: 0
      };
    }
  }

  async #measureDuration(file, info) {
    let lastError;

    for (const pre of [[], this.#tolerant]) {
      try {
        const output = await this.#ffmpeg([
          ...pre,
          '-i', file,
          '-map', info.videoMap,
          '-an',
          '-sn',
          '-dn',
          '-vf', 'setpts=PTS-STARTPTS',
          '-fps_mode', 'passthrough',
          '-t', String(MAX_SECONDS + 0.25),
          '-progress', 'pipe:1',
          '-f', 'null',
          '-'
        ], 30000);

        const timestamps = [
          ...output.matchAll(/^out_time_us=(\d+)$/gm)
        ];

        const frames = [
          ...output.matchAll(/^frame=\s*(\d+)$/gm)
        ];

        const frameCount = Number(
          frames.at(-1)?.[1] || 0
        );

        if (!timestamps.length || frameCount < 1) {
          throw new Error(
            'No se pudo medir la duración del video.'
          );
        }

        const lastTimestamp = Number(
          timestamps.at(-1)[1]
        ) / 1000000;

        const frameDuration =
          1 / Math.max(1, info.fps);

        return {
          lastTimestamp,
          duration: lastTimestamp + frameDuration,
          frames: frameCount
        };
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError;
  }

  async #checkDuration(file, info) {
    if (
      info.duration !== null &&
      info.duration > 0 &&
      info.duration <= MAX_SECONDS
    ) {
      return info.duration;
    }

    let measured;

    try {
      measured = await this.#measureDuration(file, info);
    } catch (err) {
      console.warn('[sticker2] Duración:', err.message);

      throw new StickerError(
        'No pude comprobar la duración real del video.'
      );
    }

    if (measured.lastTimestamp > MAX_SECONDS + 0.05) {
      throw new StickerError(
        'El video supera los 15 segundos permitidos.'
      );
    }

    return Math.min(
      measured.duration,
      MAX_SECONDS
    );
  }

  #scale(size, flags = 'bilinear') {
    return [
      `scale=w='max(2,2*trunc(if(gte(dar,1),${size},${size}*dar)/2))'`,
      `h='max(2,2*trunc(if(gte(dar,1),${size}/dar,${size})/2))'`,
      `flags=${flags}`
    ].join(':');
  }

  #geometry(detail = 512) {
    const filters = [
      this.#scale(detail),
      'setsar=1'
    ];

    if (detail < 512) {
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
    buffer,
    {
      packname = 'Arc | © By Naut, SoyMaycol',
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

      for (const quality of [85, 65, 40, 20, 5]) {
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
            '-compression_level', '3',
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

  async #toWebp(source, output, stage, encoder) {
    const filters = [
      'setpts=PTS-STARTPTS',
      `fps=${stage.fps}:round=near`,
      ...this.#geometry(stage.detail)
    ].join(',');

    await fs.rm(output, {
      force: true
    }).catch(() => {});

    await this.#ffmpeg([
      ...source.pre,
      '-copyts',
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
      '-compression_level', '2',
      '-loop', '0',
      '-f', 'webp',
      output
    ]);

    await this.#assertFile(output);

    const sticker = await fs.readFile(output);
    const info = this.inspectWebp(sticker);

    if (!info.animated) {
      throw new Error('El resultado no contiene animación.');
    }

    if (info.width !== 512 || info.height !== 512) {
      throw new Error('Resolución WebP inválida.');
    }

    if (
      info.milliseconds <= 0 ||
      info.milliseconds > MAX_SECONDS * 1000 + 85
    ) {
      throw new Error('Duración WebP inválida.');
    }

    return {
      sticker,
      seconds: info.seconds,
      frames: info.frames,
      fps: info.fps
    };
  }

  #selectStages(duration) {
    if (!duration || duration <= 4) {
      return this.#stages;
    }

    if (duration <= 8) {
      return this.#stages.slice(1);
    }

    return this.#stages.slice(2);
  }

  #plans(raw, dir, info) {
    return [
      {
        name: 'normal',
        prepare: async () => ({
          file: raw,
          map: info.videoMap,
          pre: [],
          videoStart: info.videoStart
        })
      },
      {
        name: 'tolerante',
        prepare: async () => ({
          file: raw,
          map: info.videoMap,
          pre: [
            '-threads', '1',
            ...this.#tolerant
          ],
          videoStart: info.videoStart
        })
      },
      {
        name: 'remux',
        prepare: async () => {
          const file = path.join(dir, 'remux.mkv');

          await this.#ffmpeg([
            ...this.#tolerant,
            '-copyts',
            '-i', raw,
            '-map', info.videoMap,
            '-c:v', 'copy',
            '-an',
            '-sn',
            '-dn',
            '-map_metadata', '-1',
            '-avoid_negative_ts', 'disabled',
            '-f', 'matroska',
            file
          ], 30000);

          await this.#assertFile(file);

          return {
            file,
            map: '0:v:0',
            pre: [],
            videoStart: info.videoStart
          };
        }
      }
    ];
  }

  async #fit(raw, dir, meta, info) {
    const output = path.join(dir, 'output.webp');
    const stages = this.#selectStages(info.duration);
    const plans = this.#plans(raw, dir, info);

    let encoder = 'libwebp_anim';
    let lastError;
    let decoded = false;

    for (const plan of plans) {
      let source;

      try {
        source = await plan.prepare();
      } catch (err) {
        lastError = err;
        continue;
      }

      let strategyWorked = false;

      for (let index = 0; index < stages.length; index++) {
        const stage = stages[index];

        try {
          let result;

          try {
            result = await this.#toWebp(
              source,
              output,
              stage,
              encoder
            );
          } catch (err) {
            if (
              encoder === 'libwebp_anim' &&
              /unknown encoder|encoder not found/i.test(err.message)
            ) {
              encoder = 'libwebp';

              result = await this.#toWebp(
                source,
                output,
                stage,
                encoder
              );
            } else {
              throw err;
            }
          }

          decoded = true;
          strategyWorked = true;

          console.log(
            `[sticker2] ${plan.name} | ` +
            `${stage.fps} FPS | ` +
            `Q${stage.quality} | ` +
            `${result.seconds.toFixed(3)}s | ` +
            `${(result.sticker.length / 1024).toFixed(1)} KiB`
          );

          if (result.sticker.length <= MAX_BYTES) {
            const sticker = await this.addExif(
              result.sticker,
              meta
            );

            if (sticker.length <= MAX_BYTES) {
              return {
                ...result,
                sticker,
                videoStart: source.videoStart
              };
            }
          }

          const ratio =
            result.sticker.length / MAX_BYTES;

          if (ratio > 2.5 && index < stages.length - 2) {
            index++;
          }
        } catch (err) {
          lastError = err;

          console.warn(
            `[sticker2] ${plan.name}:`,
            err.message
          );

          if (!strategyWorked) {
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
        'El video es demasiado complejo para crear un sticker. Prueba con uno más corto.'
      );
    }

    console.error('[sticker2] WebP:', lastError);

    throw new StickerError(
      'No se pudo procesar ese video.'
    );
  }

  async #validateAudio(file, seconds) {
    await this.#assertFile(file);

    const buffer = await fs.readFile(file);

    if (
      buffer.length < 100 ||
      buffer.toString('ascii', 0, 4) !== 'OggS' ||
      !buffer.includes(Buffer.from('OpusHead'))
    ) {
      throw new Error('Audio Opus inválido.');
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
        10000
      );
    } catch {
      return buffer;
    }

    const data = JSON.parse(output);

    const stream = (data.streams || []).find(
      item => item.codec_type === 'audio'
    );

    if (
      stream?.codec_name !== 'opus' ||
      Number(stream.sample_rate) !== 48000 ||
      Number(stream.channels) !== 1
    ) {
      throw new Error('Formato Opus incompatible.');
    }

    const actual = this.#num(data.format?.duration);

    if (
      actual !== null &&
      Math.abs(actual - seconds) > 0.04
    ) {
      throw new Error(
        `Audio desincronizado: ${actual}s frente a ${seconds}s.`
      );
    }

    return buffer;
  }

  async #audio(raw, seconds, info, dir) {
    const output = path.join(dir, 'audio.ogg');
    const duration = seconds.toFixed(3);

    const absolute = info.videoStart !== null &&
      info.videoStart !== undefined;

    const origin = absolute
      ? info.videoStart
      : info.vShift ?? 0;

    const baseFilters = [
      `asetpts=PTS-(${origin.toFixed(6)})/TB`,
      'aresample=48000:async=1:first_pts=0',
      'aformat=channel_layouts=mono'
    ];

    const endFilters = [
      'apad',
      `atrim=duration=${duration}`,
      'asetpts=N/SR/TB'
    ];

    const compressor =
      'acompressor=mode=upward:threshold=0.125:ratio=3:attack=8:release=120:makeup=3.2:detection=rms';

    const limiter =
      'alimiter=limit=0.85:attack=5:release=50:level=false:latency=true';

    const fallbackLimiter =
      'alimiter=limit=0.85:attack=5:release=50:level=false';

    const compensateLimiter = [
      'atrim=start=0.005',
      'asetpts=N/SR/TB'
    ];

    const strategies = [
      {
        pre: [],
        filters: [
          compressor,
          limiter
        ],
        encoder: [
          '-c:a', 'libopus',
          '-b:a', '64k',
          '-vbr', 'on',
          '-application', 'audio',
          '-compression_level', '3',
          '-frame_duration', '20'
        ]
      },
      {
        pre: this.#tolerant,
        filters: [
          compressor,
          fallbackLimiter,
          ...compensateLimiter
        ],
        encoder: [
          '-c:a', 'libopus',
          '-b:a', '48k',
          '-application', 'audio',
          '-compression_level', '3'
        ]
      },
      {
        pre: this.#tolerant,
        filters: [
          'acompressor=threshold=0.125:ratio=3:attack=8:release=120:makeup=3.2',
          fallbackLimiter,
          ...compensateLimiter
        ],
        encoder: [
          '-c:a', 'libopus',
          '-b:a', '48k',
          '-compression_level', '3'
        ]
      },
      {
        pre: this.#tolerant,
        filters: [
          'volume=10dB',
          fallbackLimiter,
          ...compensateLimiter
        ],
        encoder: [
          '-c:a', 'opus',
          '-strict', '-2',
          '-b:a', '48k'
        ]
      }
    ];

    let lastError;

    for (let index = 0; index < strategies.length; index++) {
      const strategy = strategies[index];

      try {
        await fs.rm(output, {
          force: true
        }).catch(() => {});

        const filters = [
          ...baseFilters,
          ...strategy.filters,
          ...endFilters
        ].join(',');

        await this.#ffmpeg([
          ...strategy.pre,
          ...(absolute ? ['-copyts'] : []),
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
        ], 30000);

        const audio = await this.#validateAudio(
          output,
          seconds
        );

        console.log(
          `[sticker2] Audio sincronizado | ` +
          `Origen: ${origin.toFixed(6)}s | ` +
          `Duración: ${duration}s | ` +
          `Estrategia: ${index + 1} | ` +
          `${(audio.length / 1024).toFixed(1)} KiB`
        );

        return audio;
      } catch (err) {
        lastError = err;

        console.warn(
          `[sticker2] Audio estrategia ${index + 1}:`,
          err.message
        );

        if (
          /matches no streams|does not contain any stream/i.test(
            err.stderr || err.message
          )
        ) {
          return null;
        }
      }
    }

    throw lastError || new Error(
      'No se pudo extraer el audio.'
    );
  }

  async fromVideo(buffer, meta, includeAudio) {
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

      info.duration = await this.#checkDuration(
        raw,
        info
      );

      console.log(
        `[sticker2] Video: ${info.duration.toFixed(3)}s | ` +
        `Contenedor: ${info.formatDuration ?? 'desconocido'}s | ` +
        `Origen: ${info.videoStart ?? 'desconocido'}s`
      );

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
            {
              ...info,
              videoStart: result.videoStart
            },
            dir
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