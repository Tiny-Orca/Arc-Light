export default {
  name: 'rvo',
  aliases: ['vv', 'viewonce', 'readviewonce'],
  description: 'Revela una imagen, video o audio de una sola vista (ViewOnce).',
  async execute(m, { bot, utils, personality, prefix }) {
    if (!m.quoted) {
      return m.reply(`> ${personality.emoji('🌳')} Responde a un mensaje de una sola vista con *${prefix}rvo*.`);
    }

    const rawQuoted = m.msg?.contextInfo?.quotedMessage;
    const stored = bot.getMessage?.({ remoteJid: m.chat, id: m.quoted.id });
    const resolved =
      (MEDIA_TYPES[m.quoted.type] && m.quoted.msg
        ? { protoType: m.quoted.type, mediaType: MEDIA_TYPES[m.quoted.type], node: m.quoted.msg }
        : null) ||
      resolveMedia(rawQuoted) ||
      resolveMedia(stored);

    if (!resolved?.node) {
      return m.reply(`> ${personality.emoji('🌳')} El mensaje citado no contiene una imagen, video o audio válido.`);
    }

    await m.react('🕓');
    try {
      let buffer = await m.quoted.download?.().catch(() => null);
      if (!buffer?.length) {
        buffer = await utils.downloadMediaBuffer(resolved.node, resolved.mediaType).catch(() => null);
      }
      if (!buffer?.length && stored) {
        const storedMedia = resolveMedia(stored);
        if (storedMedia?.node) {
          buffer = await utils.downloadMediaBuffer(storedMedia.node, storedMedia.mediaType).catch(() => null);
        }
      }

      if (!buffer?.length) {
        await m.react('❌');
        return m.reply(`> ${personality.emoji('🌳')} No se pudo descargar el archivo ViewOnce.`);
      }

      const mime = resolved.node.mimetype || '';
      const originalCaption = resolved.node.caption ? `\n> ${personality.emoji('🌳')} *Texto:* ${resolved.node.caption}` : '';
      const caption =
        `${personality.emoji('🍙')} *ViewOnce Revelado*\n` +
        `> ${personality.emoji('🌳')} *Solicitado por:* @${m.senderNumber}${originalCaption}`;

      if (resolved.protoType === 'imageMessage' || mime.startsWith('image/')) {
        await m.reply({ image: buffer, caption, mentions: [m.sender] });
      } else if (resolved.protoType === 'videoMessage' || mime.startsWith('video/')) {
        await m.reply({ video: buffer, caption, mentions: [m.sender] });
      } else if (resolved.protoType === 'audioMessage' || mime.startsWith('audio/')) {
        await m.reply({
          audio: buffer,
          mimetype: mime || 'audio/mp4',
          ptt: resolved.node.ptt ?? true,
        });
      } else {
        await m.reply({
          document: buffer,
          mimetype: mime || 'application/octet-stream',
          fileName: resolved.node.fileName || 'viewonce_revealed.bin',
          caption,
          mentions: [m.sender],
        });
      }

      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

const MEDIA_TYPES = {
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  documentMessage: 'document',
};

const WRAPPERS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'deviceSentMessage',
  'editedMessage',
];

const unwrap = message => {
  let cur = message;
  for (let i = 0; i < 8 && cur && typeof cur === 'object'; i++) {
    const key = WRAPPERS.find(w => cur[w]?.message);
    if (!key) break;
    cur = cur[key].message;
  }
  return cur;
};

const resolveMedia = message => {
  const content = unwrap(message);
  if (!content || typeof content !== 'object') return null;
  for (const [protoType, mediaType] of Object.entries(MEDIA_TYPES)) {
    if (content[protoType]) {
      return { protoType, mediaType, node: content[protoType] };
    }
  }
  return null;
};
