export default {
  name: 'stickeraudio',
  aliases: ['saudio', 'asticker'],
  description: 'Extrae el audio de un sticker con audio y lo envía.',
  async execute(m, { personality, bot, utils }) {
    if (m.quoted?.type !== 'stickerMessage') {
      return m.reply(`> ${personality.emoji('🌳')} Responde a un sticker que contenga audio.`);
    }
    const stored = bot.getMessage?.({ remoteJid: m.chat, id: m.quoted.id });
    const audioMsg = m.quoted.msg?.audioMessage || stored?.stickerMessage?.audioMessage;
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
