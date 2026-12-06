const findAudio = node =>
  node?.audioStickerMessage?.message?.stickerMessage?.audioMessage ||
  node?.message?.stickerMessage?.audioMessage ||
  node?.stickerMessage?.audioMessage ||
  node?.audioMessage ||
  null;

export default {
  name: 'stickeraudio',
  aliases: ['saudio', 'asticker'],
  description: 'Extrae el audio de un sticker con audio y lo envía.',
  async execute(m, { personality, bot, utils }) {
    const isSticker = m.quoted?.type === 'stickerMessage' || m.quoted?.type === 'audioStickerMessage';
    if (!isSticker) {
      return m.reply(`> ${personality.emoji('🌳')} Responde a un sticker que contenga audio.`);
    }
    const stored = bot.getMessage?.({ remoteJid: m.chat, id: m.quoted.id });
    const rawQuoted = m.msg?.contextInfo?.quotedMessage;
    const audioMsg = findAudio(m.quoted.msg) || findAudio(rawQuoted) || findAudio(stored);
    if (!audioMsg || (!audioMsg.url && !audioMsg.directPath)) {
      return m.reply(`> ${personality.emoji('🌳')} Ese sticker no contiene audio.`);
    }
    await m.react('🕓');
    try {
      const audio = await utils.downloadMediaBuffer(audioMsg, 'audio');
      if (!audio?.length) throw new Error('El audio extraído está vacío.');
      await m.reply({
        audio,
        mimetype: audioMsg.mimetype || 'audio/ogg; codecs=opus',
        ptt: false,
      });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
