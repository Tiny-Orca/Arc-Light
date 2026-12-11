import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { setTimeout as sleep } from 'timers/promises';

import {
  createCallManager,
  createAudioPlayer,
  createAudioResource,
  createVideoPlayer,
  createVideoResource,
  AudioPlayerStatus,
  VideoPlayerStatus,
  StreamType,
  VideoStreamType,
  CallStatus,
} from 'baileys-voip';
import { getLocalRecognizer, runGroupVoiceAgent } from '../../libreria/call-agent.js';

const exec = promisify(execFile);
const managers = new WeakMap();
const busy = new WeakSet();
const activeAgents = new WeakMap();

const FPS = 15;
const BITRATE = 600000;
const MAX_DURATION = 480;
const MAX_SIZE = 32 * 1024 ** 2;

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

const formats = [
  'mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2',
  'matroska', 'webm', 'avi', 'asf', 'flv',
  'mpeg', 'mpegts', 'ogg', 'mp3', 'wav',
  'flac', 'aac', 'amr', 'aiff', 'opus',
].join(',');

function getManager(bot) {
  const sock = bot.sock;

  if (!sock?.signalRepository?.lidMapping) {
    throw new Error(
      'El socket de Bugleys no es compatible con baileys-voip.'
    );
  }

  if (!managers.has(sock)) {
    const manager = createCallManager(sock);

    manager.on('error', error => {
      console.error('[CallTwo]', error);
    });

    managers.set(sock, manager);
  }

  return managers.get(sock);
}

function isMedia(m) {
  return (
    ['videoMessage', 'audioMessage'].includes(m?.type) ||
    /^(audio|video)\//i.test(m?.msg?.mimetype || '')
  );
}

function getGroupJid(m) {
  return [
    m.key?.remoteJid,
    m.chat,
    m.remoteJid,
    m.from,
    m.key?.remoteJidAlt,
    m.raw?.key?.remoteJid,
    m.message?.key?.remoteJid,
  ].find(
    jid => typeof jid === 'string' && jid.endsWith('@g.us')
  ) || null;
}

async function inspect(file) {
  const { stdout } = await exec(FFPROBE, [
    '-v', 'error',
    '-protocol_whitelist', 'file,pipe',
    '-format_whitelist', formats,
    '-show_streams',
    '-show_format',
    '-of', 'json',
    file,
  ], {
    timeout: 15000,
    maxBuffer: 2 * 1024 ** 2,
  });

  const data = JSON.parse(stdout);

  const video = data.streams?.find(
    s => s.codec_type === 'video' && !s.disposition?.attached_pic
  );

  const audio = data.streams?.find(
    s => s.codec_type === 'audio'
  );

  const duration = Math.max(
    ...[
      data.format?.duration,
      video?.duration,
      audio?.duration,
    ].map(Number).filter(Number.isFinite),
    0
  );

  if (!video && !audio) {
    throw new Error('El archivo no contiene audio ni video.');
  }

  if (!duration || duration > MAX_DURATION) {
    throw new Error(
      `El archivo debe durar como máximo ${MAX_DURATION / 60} minutos.`
    );
  }

  const rotation = Number(
    video?.side_data_list?.find(s => s.rotation !== undefined)?.rotation ??
    video?.tags?.rotate ??
    0
  );

  const rotated = Math.abs(rotation) % 180 === 90;

  const portrait = rotated
    ? video?.width > video?.height
    : video?.height > video?.width;

  return {
    video,
    audio,
    duration,
    width: portrait ? 360 : 640,
    height: portrait ? 640 : 360,
  };
}

async function prepare(input, dir, info) {
  const audioPath = path.join(dir, 'audio.pcm');
  const videoPath = path.join(dir, 'video.h264');

  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel', 'error',
    '-y',
    '-protocol_whitelist', 'file,pipe',
    '-format_whitelist', formats,
    '-filter_threads', '2',
    '-threads', '2',
    '-copyts',
    '-start_at_zero',
    '-i', input,
  ];

  if (info.video) {
    args.push(
      '-map', `0:${info.video.index}`,
      '-an',
      '-sn',
      '-dn',
      '-vf',
      [
        `fps=${FPS}:start_time=0`,
        `scale=${info.width}:${info.height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
        `pad=${info.width}:${info.height}:(ow-iw)/2:(oh-ih)/2`,
        'setsar=1',
        'format=yuv420p',
      ].join(','),
      '-c:v', 'libx264',
      '-profile:v', 'baseline',
      '-level:v', '3.1',
      '-preset', 'veryfast',
      '-tune', 'zerolatency',
      '-pix_fmt', 'yuv420p',
      '-b:v', String(BITRATE),
      '-maxrate', String(BITRATE),
      '-bufsize', String(BITRATE / 2),
      '-g', String(FPS),
      '-keyint_min', String(FPS),
      '-bf', '0',
      '-sc_threshold', '0',
      '-x264-params', 'repeat-headers=1:aud=1',
      '-threads', '2',
      '-t', String(MAX_DURATION),
      '-f', 'h264',
      videoPath
    );
  }

  if (info.audio) {
    args.push(
      '-map', `0:${info.audio.index}`,
      '-vn',
      '-sn',
      '-dn',
      '-af', 'aresample=16000:async=1:first_pts=0',
      '-ac', '1',
      '-ar', '16000',
      '-c:a', 'pcm_s16le',
      '-t', String(MAX_DURATION),
      '-f', 's16le',
      audioPath
    );
  }

  await exec(FFMPEG, args, {
    timeout: 120000,
    maxBuffer: 2 * 1024 ** 2,
  });

  for (const file of [
    info.audio ? audioPath : null,
    info.video ? videoPath : null,
  ].filter(Boolean)) {
    if (!(await fs.stat(file)).size) {
      throw new Error('No se pudo preparar la multimedia.');
    }
  }

  return { audioPath, videoPath };
}

async function waitUntil(check, timeout, message) {
  const deadline = performance.now() + timeout;

  while (!check()) {
    if (performance.now() >= deadline) {
      throw new Error(message);
    }

    await sleep(20);
  }
}

export default {
  name: 'calltwo',
  aliases: [],
  description: 'Realiza llamadas de voz o video reproduciendo multimedia.',

  async execute(m, { args = [], bot, personality, prefix }) {
    const tokens = (Array.isArray(args) ? args.join(' ') : String(args))
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    if (tokens.some(t => /^(--stop|stop)$/i.test(t))) {
      const ac = activeAgents.get(bot);
      if (!ac) return m.reply(`> ${personality.emoji('🌳')} No hay ningún agente de voz activo.`);
      ac.abort();
      return m.reply(`> ${personality.emoji('🌳')} Deteniendo el agente de voz...`);
    }

    const groupMode = tokens.some(arg => arg.toLowerCase() === '--group') ||
      String(m.text || '').split(/\s+/).some(arg => arg.toLowerCase() === '--group');

    const groupJid = groupMode ? getGroupJid(m) : null;

    if (groupMode && !groupJid) {
      return m.reply(
        `> ${personality.emoji('🌳')} La opción *--group* solo puede utilizarse dentro de un grupo.`
      );
    }

    const target = isMedia(m)
      ? m
      : isMedia(m.quoted)
        ? m.quoted
        : null;

    const agentMode = groupMode && !target;

    if (!target && !agentMode) {
      return m.reply(
        `> ${personality.emoji('🌳')} Envía o responde a un audio o video con *${prefix}calltwo*, o usa *${prefix}calltwo --group* para iniciar el agente de voz.`
      );
    }

    const jid = groupMode
      ? groupJid
      : (
          m.key?.participant ||
          m.sender ||
          m.key?.remoteJid ||
          ''
        ).replace(/:\d+@/, '@');

    if (
      m.key?.fromMe ||
      (!groupMode && !/^\d+@(s\.whatsapp\.net|lid)$/.test(jid))
    ) {
      return m.reply(
        `> ${personality.emoji('🌳')} No se pudo identificar al usuario de la llamada.`
      );
    }

    if (busy.has(bot)) {
      return m.reply(
        `> ${personality.emoji('🌳')} Actualmente hay otra llamada en proceso.`
      );
    }

    if (agentMode) {
      busy.add(bot);
      const ac = new AbortController();
      activeAgents.set(bot, ac);
      let call;
      let audioPlayer;
      let failure;
      let started = false;
      const voiceArg = tokens.find(t => t.toLowerCase().startsWith('--voice='))?.slice(8);
      const systemPrompt = tokens.filter(t => !t.startsWith('--')).join(' ').trim();

      try {
        const manager = getManager(bot);
        if (manager.active.size || manager.ringing.size) {
          throw new Error('Hay otra llamada activa o pendiente.');
        }
        if (typeof manager.placeGroupCall !== 'function') {
          throw new Error('La versión instalada de baileys-voip no admite llamadas grupales.');
        }

        const fail = error => { failure ||= error; };
        audioPlayer = createAudioPlayer();
        audioPlayer.on('error', fail);

        await m.react('🕓');
        await getLocalRecognizer();

        await m.react('📞');
        call = await manager.placeGroupCall(groupJid, { video: false });
        call.on('error', fail);

        await waitUntil(() => {
          if (failure) throw failure;
          if (ac.signal.aborted || call.state.status === CallStatus.Ended) {
            throw new Error('La llamada fue rechazada o finalizada.');
          }
          return call.state.status === CallStatus.Active;
        }, 45000, 'Ningún participante contestó la llamada.');

        call.subscribe(audioPlayer);
        await waitUntil(() => {
          if (failure) throw failure;
          if (ac.signal.aborted || call.state.status === CallStatus.Ended) {
            throw new Error('La llamada fue finalizada.');
          }
          return audioPlayer.playable > 0;
        }, 10000, 'No se pudo establecer el canal de audio.');

        started = true;
        await m.react('🎙️');
        await runGroupVoiceAgent({
          call,
          audioPlayer,
          createAudioResource,
          StreamType,
          AudioPlayerStatus,
          CallStatus,
          signal: ac.signal,
          voice: voiceArg,
          systemPrompt,
        });
        await m.react('✅');
      } catch (error) {
        if (started && !failure && (ac.signal.aborted || call?.state.status === CallStatus.Ended)) {
          await m.react('✅').catch(() => {});
        } else {
          await m.react('❌').catch(() => {});
          await m.reply(`> ${personality.emoji('🌳')} Error: ${error.message}`).catch(() => {});
        }
      } finally {
        activeAgents.delete(bot);
        audioPlayer?.stop();
        if (call && call.state.status !== CallStatus.Ended) {
          await call.hangup().catch(() => {});
        }
        busy.delete(bot);
      }
      return;
    }

    busy.add(bot);

    let dir;
    let call;
    let audioPlayer;
    let videoPlayer;
    let audioResource;
    let videoResource;
    let failure;
    let started = false;

    try {
      await m.react('🕓');

      const buffer = await target.download();

      if (!buffer?.length) {
        throw new Error('No se pudo descargar el archivo.');
      }

      if (buffer.length > MAX_SIZE) {
        throw new Error('El archivo supera los 32 MiB.');
      }

      dir = await fs.mkdtemp(
        path.join(os.tmpdir(), 'calltwo-')
      );

      const input = path.join(dir, 'source');

      await fs.writeFile(input, buffer);

      const info = await inspect(input);
      const files = await prepare(input, dir, info);

      const manager = getManager(bot);

      if (manager.active.size || manager.ringing.size) {
        throw new Error('Hay otra llamada activa o pendiente.');
      }

      const fail = error => {
        failure ||= error;
      };

      if (info.audio) {
        audioPlayer = createAudioPlayer();

        audioPlayer.on('error', fail);

        audioResource = createAudioResource(
          files.audioPath,
          { inputType: StreamType.Raw }
        );
      }

      if (info.video) {
        videoPlayer = createVideoPlayer();

        videoPlayer.on('error', fail);

        videoResource = createVideoResource(
          files.videoPath,
          {
            inputType: VideoStreamType.H264,
            width: info.width,
            height: info.height,
            fps: FPS,
          }
        );
      }

      const resources = [
        audioResource,
        videoResource,
      ].filter(Boolean);

      await waitUntil(() => {
        for (const resource of resources) {
          if (resource.error) throw resource.error;

          if (resource.ended && !resource.readable) {
            throw new Error('Recurso multimedia vacío.');
          }
        }

        return resources.every(resource => resource.readable);
      }, 10000, 'No se pudieron cargar los recursos.');

      await m.react('📞');

      if (groupMode) {
        if (typeof manager.placeGroupCall !== 'function') {
          throw new Error(
            'La versión instalada de baileys-voip no admite llamadas grupales.'
          );
        }

        call = await manager.placeGroupCall(jid, {
          video: Boolean(info.video),
          fps: FPS,
        });
      } else {
        call = await manager.place(jid, {
          video: Boolean(info.video),
          fps: FPS,
        });
      }

      call.on('error', fail);

      await waitUntil(() => {
        if (failure) throw failure;

        if (call.state.status === CallStatus.Ended) {
          throw new Error('La llamada fue rechazada o finalizada.');
        }

        return call.state.status === CallStatus.Active;
      }, 45000, groupMode
        ? 'Ningún participante contestó la llamada.'
        : 'El usuario no contestó la llamada.'
      );

      if (audioPlayer) call.subscribe(audioPlayer);
      if (videoPlayer) call.subscribe(videoPlayer);

      const players = [
        audioPlayer,
        videoPlayer,
      ].filter(Boolean);

      await waitUntil(() => {
        if (failure) throw failure;

        if (call.state.status === CallStatus.Ended) {
          throw new Error('La llamada fue finalizada.');
        }

        return players.every(player => player.playable > 0);
      }, 10000, 'No se pudo establecer el canal multimedia.');

      if (videoPlayer) {
        videoPlayer.play(videoResource);
      }

      if (audioPlayer) {
        audioPlayer.play(audioResource);
      }

      started = true;

      const deadline = performance.now() +
        info.duration * 1000 + 20000;

      while (call.state.status !== CallStatus.Ended) {
        if (failure) throw failure;

        const audioDone =
          !audioPlayer ||
          audioPlayer.state.status === AudioPlayerStatus.Idle;

        const videoDone =
          !videoPlayer ||
          videoPlayer.state.status === VideoPlayerStatus.Idle;

        if (audioDone && videoDone) {
          await sleep(800);

          if (failure) throw failure;

          break;
        }

        if (performance.now() > deadline) {
          throw new Error('La reproducción excedió el tiempo esperado.');
        }

        await sleep(100);
      }

      await m.react('✅');
    } catch (error) {
      if (
        started &&
        !failure &&
        call?.state.status === CallStatus.Ended
      ) {
        await m.react('✅').catch(() => {});
      } else {
        await m.react('❌').catch(() => {});
        await m.reply(
          `> ${personality.emoji('🌳')} Error: ${error.message}`
        ).catch(() => {});
      }
    } finally {
      audioPlayer?.stop();
      videoPlayer?.stop();

      audioResource?.destroy();
      videoResource?.destroy();

      if (call && call.state.status !== CallStatus.Ended) {
        await call.hangup().catch(() => {});
      }

      if (dir) {
        await fs.rm(dir, {
          recursive: true,
          force: true,
        }).catch(() => {});
      }

      busy.delete(bot);
    }
  },
};
