const findAudio = node => {
  let cur = node;
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i++) {
    if (cur.audioMessage) return cur.audioMessage;
    if (cur.stickerMessage?.audioMessage) return cur.stickerMessage.audioMessage;
    const next =
      cur.audioStickerMessage?.message ||
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.associatedChildMessage?.message ||
      cur.editedMessage?.message ||
      cur.message;
    if (!next) break;
    cur = next;
  }
  return null;
};

const extractEmbeddedOgg = buf => {
  if (!Buffer.isBuffer(buf)) return null;
  const idx = buf.indexOf('OggS');
  if (idx < 0) return null;
  return buf.subarray(idx);
};

export default {
  name: 'stickeraudio',
  aliases: ['saudio', 'asticker', "sa", "stickeraudio"],
  description: 'Extrae el audio de un sticker con audio y lo envía.',
  async execute(m, { personality, bot, utils }) {
    const isSticker = m.quoted?.type === 'stickerMessage' || m.quoted?.type === 'audioStickerMessage';
    if (!isSticker) {
      return m.reply(`> ${personality.emoji('🌳')} Responde a un sticker que contenga audio.`);
    }
    const stored = bot.getMessage?.({ remoteJid: m.chat, id: m.quoted.id });
    const rawQuoted = m.msg?.contextInfo?.quotedMessage;
    const audioMsg = findAudio(m.quoted.msg) || findAudio(rawQuoted) || findAudio(stored);

    await m.react('🕓');
    try {
      let audio = null;
      let mimetype = 'audio/ogg; codecs=opus';

      if (audioMsg && (audioMsg.url || audioMsg.directPath)) {
        audio = await utils.downloadMediaBuffer(audioMsg, 'audio');
        mimetype = audioMsg.mimetype || mimetype;
      } else {
        const stickerBuf = await m.quoted.download?.().catch(() => null);
        audio = extractEmbeddedOgg(stickerBuf);
      }

      if (!audio?.length) {
        await m.react('❌');
        return m.reply(
          `> ${personality.emoji('🌳')} No se encontró audio en este sticker${!stored ? ' (si se envió antes de encender el bot, reenvía el sticker)' : ''}.`
        );
      }

      await m.reply({ audio, mimetype, ptt: false });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
