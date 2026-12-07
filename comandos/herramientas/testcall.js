import {
  registerCallCleanup,
  startVoiceAgent,
  stopVoiceAgent,
  getVoiceAgent,
  getVoiceAgentKey,
  callWithVoiceAgent,
} from '../../libreria/calls.js';
import {
  DEFAULT_VIDEO_URL,
  downloadToTemp,
  fetchPinImage,
  fetchYtAudio,
  streamVideoToCall,
  boostAudioVolume,
} from '../../libreria/testcall-media.js';

const stripUser = (jid = '') => String(jid).split('@')[0].split(':')[0];
const IMAGE_URL_RE = /\.(?:jpe?g|png|webp|gif|bmp)(?:\?.*)?$/i;
const MAX_GROUP_CALL_PARTICIPANTS = 15;

export function parseMediaArgs(rest = []) {
  const url = rest.find((a) => /^https?:\/\//i.test(a)) || null;
  const usePin = rest.includes('--pin');
  const targetArg = rest
    .filter((a) => !/^https?:\/\//i.test(a) && !a.startsWith('--'))
    .join(' ')
    .trim();
  return { url, usePin, targetArg };
}

export function resolvePeerTarget(m, arg = '') {
  if (m?.mentionedJid?.[0]) return m.mentionedJid[0];
  if (arg && !/^https?:\/\//i.test(arg)) {
    const trimmed = String(arg).trim();
    if (/@(?:s\.whatsapp\.net|lid)$/i.test(trimmed)) return trimmed;
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 8) return `${digits}@s.whatsapp.net`;
  }
  if (m?.quoted?.sender) return m.quoted.sender;
  if (!m?.isGroup) return m?.chat || m?.sender || null;
  return null;
}

export async function resolveGroupParticipants(participants = [], sock, priorityJids = []) {
  const me = new Set(
    [sock?.user?.id, sock?.user?.lid, sock?.authState?.creds?.me?.id, sock?.authState?.creds?.me?.lid]
      .filter(Boolean)
      .map(stripUser)
  );
  const priority = new Set(priorityJids.filter(Boolean).map(stripUser));
  const preferred = [];
  const others = [];

  for (const p of participants) {
    const ids = [p?.id, p?.phoneNumber, p?.lid].filter(Boolean).map(stripUser);
    if (!ids.length || ids.some((id) => me.has(id))) continue;

    let lid = p?.lid || (p?.id?.endsWith('@lid') ? p.id : null);
    if (!lid && sock?.signalRepository?.lidMapping?.getLIDForPN) {
      const pn = p.phoneNumber || (p.id?.endsWith('@s.whatsapp.net') ? p.id : null);
      if (pn) {
        try {
          lid = await sock.signalRepository.lidMapping.getLIDForPN(pn);
        } catch {}
      }
    }
    if (!lid) continue;
    const entry = { jid: lid };
    if (ids.some((id) => priority.has(id))) preferred.push(entry);
    else others.push(entry);
  }
  return [...preferred, ...others].slice(0, MAX_GROUP_CALL_PARTICIPANTS);
}

function attachCleanup(calls, callId, cleanups, abortController, inFlightPromises = [], onEarlyEnd) {
  const startedAt = Date.now();
  let cleaned = false;
  const cleanAll = async () => {
    if (cleaned) return;
    cleaned = true;
    unregister();
    calls.events?.off?.('voip_call_ended', onEnded);
    abortController?.abort();
    await Promise.allSettled(inFlightPromises);
    for (const fn of cleanups) await fn().catch(() => {});
  };
  const onEnded = (call) => {
    if (call?.callId !== callId) return;
    if (onEarlyEnd && Date.now() - startedAt < 5000) {
      void Promise.resolve(onEarlyEnd(call)).catch(() => {});
    }
    void cleanAll();
  };
  const unregister = registerCallCleanup(calls, cleanAll);
  calls.events?.on?.('voip_call_ended', onEnded);
  return cleanAll;
}

export default {
  name: 'testcall',
  aliases: ['calltest', 'tcall'],
  description: 'Prueba llamadas privadas (voz/video) y grupales usando Mooncore.',
  async execute(m, { personality, bot, args = [], prefix = '.' }) {
    const emoji = personality?.emoji?.('🌳') || '📞';
    const calls = bot?.calls;
    if (!calls?.voip || !bot?.sock || bot.sock.ws?.isOpen === false) {
      return m.reply(`> ${emoji} Mooncore Calls no está listo o el bot no está conectado.`);
    }

    const sub = (args[0] || '').toLowerCase();
    const { url, usePin, targetArg } = parseMediaArgs(args.slice(1));

    if (sub === 'estado') {
      const active = calls.voip.getCalls();
      if (!active.length) return m.reply(`> ${emoji} No hay llamadas activas.`);
      const lines = active.map(
        (c) => `• \`${c.callId}\` | ${c.isGroupCall ? 'grupal' : 'privada'} | ${c.mediaType || 'audio'} | ${c.stateData?.state || '?'}`
      );
      return m.reply(`> ${emoji} *Llamadas activas:*\n${lines.join('\n')}`);
    }

    if (sub === 'colgar') {
      const active = calls.voip.getCalls();
      if (!active.length) return m.reply(`> ${emoji} No hay llamadas activas para colgar.`);
      for (const c of active) {
        await calls.voip.endCall(c.callId).catch(() => {});
      }
      await m.react('✅').catch(() => {});
      return m.reply(`> ${emoji} Se colgaron ${active.length} llamada(s).`);
    }

    if (sub === 'agente') {
      const action = (args[1] || 'estado').toLowerCase();
      const buildAgentOpts = (apiKey) => ({
        apiKey,
        instruction:
          'Eres ArcLight en WhatsApp. Responde siempre en español, muy breve (1 o 2 frases cortas), natural y directa. Si buscan al dueño, toma el recado.',
        greet: 'Saluda brevemente en español como ArcLight y pregunta en qué puedes ayudar.',
        onMessage: ({ callerName, message }) => {
          void bot.sock
            .sendMessage(m.chat, {
              text: `> ${emoji} *Recado de ${callerName || 'llamada'}:*\n${message}`,
            })
            .catch(() => {});
        },
        onEnd: ({ reason, transcript }) => {
          const lines = (transcript || [])
            .slice(-6)
            .map((t) => `• *${t.who === 'assistant' ? 'ArcLight' : 'Usuario'}:* ${t.text}`)
            .join('\n');
          void bot.sock
            .sendMessage(m.chat, {
              text: `> ${emoji} Llamada con agente terminada (\`${reason}\`).${lines ? `\n${lines}` : ''}`,
            })
            .catch(() => {});
        },
      });

      if (action === 'off') {
        const stopped = stopVoiceAgent(calls);
        return m.reply(
          stopped
            ? `> ${emoji} Agente de voz desactivado.`
            : `> ${emoji} El agente de voz no estaba activo.`
        );
      }
      if (action === 'llamar') {
        const keyArg = args.slice(2).find((a) => /^AIza|^AQ\./i.test(a)) || null;
        const targetText = args
          .slice(2)
          .filter((a) => a !== keyArg)
          .join(' ')
          .trim();
        const peerJid = resolvePeerTarget(m, targetText);
        if (!peerJid) {
          return m.reply(`> ${emoji} Indica un número, mención o responde a un mensaje.`);
        }
        const apiKey = keyArg || getVoiceAgentKey(calls);
        if (!apiKey && !getVoiceAgent(calls)) {
          return m.reply(
            `> ${emoji} Falta la API key. Actívalo primero con *${prefix}testcall agente on <API_KEY>* o pásala al final.`
          );
        }
        try {
          await m.react('📞').catch(() => {});
          const { callId } = await callWithVoiceAgent(calls, peerJid, buildAgentOpts(apiKey));
          await m.react('✅').catch(() => {});
          return m.reply(`> ${emoji} Llamando con el agente de voz (\`${callId}\`) → ${peerJid}`);
        } catch (err) {
          await m.react('❌').catch(() => {});
          return m.reply(`> ${emoji} Error llamando con agente: ${err.message}`);
        }
      }
      if (action === 'on') {
        const apiKey = args[2] || getVoiceAgentKey(calls);
        if (!apiKey) {
          return m.reply(`> ${emoji} Falta la API key. Usa: *${prefix}testcall agente on <GEMINI_API_KEY>*`);
        }
        try {
          await startVoiceAgent(calls, buildAgentOpts(apiKey));
          await m.react('✅').catch(() => {});
          return m.reply(
            `> ${emoji} Agente de voz activado. Contesta llamadas entrantes o usa *${prefix}testcall agente llamar <número|mención>* (desactívalo con *${prefix}testcall agente off*).`
          );
        } catch (err) {
          await m.react('❌').catch(() => {});
          return m.reply(`> ${emoji} Error iniciando agente de voz: ${err.message}`);
        }
      }
      const current = getVoiceAgent(calls);
      return m.reply(
        `> ${emoji} Agente de voz: *${current ? 'ACTIVO' : 'INACTIVO'}*\nUsa *${prefix}testcall agente on <API_KEY>*, *llamar <número>* o *off*.`
      );
    }

    if (!['voz', 'video', 'grupo'].includes(sub)) {
      return m.reply(
        [
          `> ${emoji} *Uso de ${prefix}testcall:*`,
          `• *${prefix}testcall voz* <número|mención> [url_mp3]`,
          `• *${prefix}testcall video* <número|mención> [url_mp4|--pin]`,
          `• *${prefix}testcall grupo* [url_mp3]`,
          `• *${prefix}testcall agente* <on [api_key]|llamar <número>|off|estado>`,
          `• *${prefix}testcall estado* | *colgar*`,
        ].join('\n')
      );
    }

    const cleanups = [];
    const ac = new AbortController();
    let activeCallId = null;

    const notifyEarlyEnd = (call) => {
      const reason = call?.stateData?.endReason || 'desconocida';
      return m.reply(`> ${emoji} La llamada \`${call?.callId}\` terminó enseguida (razón: \`${reason}\`).`).catch(() => {});
    };

    try {
      await m.react('📞').catch(() => {});

      if (sub === 'voz') {
        const peerJid = resolvePeerTarget(m, targetArg);
        if (!peerJid) return m.reply(`> ${emoji} Indica un número, mención o responde a un mensaje.`);
        const audio = url ? await downloadToTemp(url, '.mp3') : await fetchYtAudio();
        cleanups.push(audio.cleanup);
        const boosted = await boostAudioVolume(audio.filePath);
        cleanups.push(boosted.cleanup);

        activeCallId = await calls.voip.startCall({ peerJid });
        const loadP = calls.voip.loadAudio(activeCallId, boosted.filePath);
        attachCleanup(calls, activeCallId, cleanups, ac, [loadP], notifyEarlyEnd);
        await loadP;
        await m.react('✅').catch(() => {});
        return m.reply(`> ${emoji} Llamada de voz iniciada (\`${activeCallId}\`) → ${peerJid}\nAudio: *${audio.title || url}*`);
      }

      if (sub === 'video') {
        const peerJid = resolvePeerTarget(m, targetArg);
        if (!peerJid) return m.reply(`> ${emoji} Indica un número, mención o responde a un mensaje.`);

        let sourceUrl = url || DEFAULT_VIDEO_URL;
        let isImage = Boolean(url && IMAGE_URL_RE.test(url));
        if (usePin && !url) {
          sourceUrl = await fetchPinImage();
          isImage = true;
        }
        const media = await downloadToTemp(sourceUrl, isImage ? '.jpg' : '.mp4');
        cleanups.push(media.cleanup);

        let audioPath = media.filePath;
        if (isImage) {
          const yt = await fetchYtAudio();
          cleanups.push(yt.cleanup);
          audioPath = yt.filePath;
        }
        const boosted = await boostAudioVolume(audioPath);
        cleanups.push(boosted.cleanup);

        activeCallId = await calls.voip.startCall({ peerJid, isVideo: true });
        const loadP = calls.voip.loadAudio(activeCallId, boosted.filePath).catch(async () => {
          if (isImage) return;
          const yt = await fetchYtAudio().catch(() => null);
          if (yt) {
            cleanups.push(yt.cleanup);
            const ytBoosted = await boostAudioVolume(yt.filePath);
            cleanups.push(ytBoosted.cleanup);
            await calls.voip.loadAudio(activeCallId, ytBoosted.filePath).catch(() => {});
          }
        });
        const videoP = streamVideoToCall(calls, activeCallId, media.filePath, { isImage, signal: ac.signal }).catch((err) => {
          console.error('[testcall video]', err.message);
        });
        attachCleanup(calls, activeCallId, cleanups, ac, [loadP, videoP], notifyEarlyEnd);
        await loadP;
        await m.react('✅').catch(() => {});
        return m.reply(`> ${emoji} Videollamada iniciada (\`${activeCallId}\`) → ${peerJid}`);
      }

      if (sub === 'grupo') {
        if (!m.isGroup) return m.reply(`> ${emoji} Este subcomando solo funciona dentro de un grupo.`);
        const meta = m.groupMetadata || (await bot.sock.groupMetadata(m.chat));
        const mentioned = (m.mentionedJid || []).map(stripUser);
        const rawParticipants = mentioned.length
          ? (meta?.participants || []).filter((p) =>
              [p?.id, p?.phoneNumber, p?.lid].filter(Boolean).map(stripUser).some((id) => mentioned.includes(id))
            )
          : meta?.participants || [];
        const participants = await resolveGroupParticipants(
          rawParticipants,
          bot.sock,
          [m.sender, ...(m.mentionedJid || [])]
        );
        if (!participants.length) {
          return m.reply(`> ${emoji} No se encontraron LIDs de otros participantes en este grupo.`);
        }
        const audio = url ? await downloadToTemp(url, '.mp3') : await fetchYtAudio();
        cleanups.push(audio.cleanup);
        const boosted = await boostAudioVolume(audio.filePath);
        cleanups.push(boosted.cleanup);

        activeCallId = await calls.voip.startCall({ groupJid: m.chat, participants });
        const loadP = calls.voip.loadAudio(activeCallId, boosted.filePath);
        attachCleanup(calls, activeCallId, cleanups, ac, [loadP], notifyEarlyEnd);
        await loadP;
        await m.react('✅').catch(() => {});
        return m.reply(
          `> ${emoji} Llamada grupal iniciada (\`${activeCallId}\`) con ${participants.length} participante(s).\nAudio: *${audio.title || url}*`
        );
      }
    } catch (err) {
      ac.abort();
      if (activeCallId) {
        await calls.voip.endCall(activeCallId).catch(() => {});
      }
      for (const fn of cleanups) await fn().catch(() => {});
      await m.react('❌').catch(() => {});
      return m.reply(`> ${emoji} Error en testcall: ${err.message}`).catch(() => {});
    }
  },
};
