import { proto, generateWAMessageFromContent } from 'bugleys';

export default {
  name: 'al',
  aliases: ['isolated'],
  description: 'Envía un mensaje interactivo de prueba de IsolatedLabs.',
  async execute(m, { personality, bot }) {
    try {
      const content = generateWAMessageFromContent(
        m.chat,
        proto.Message.fromObject({
          interactiveMessage: {
            header: { title: ': ̗̀「𝐈𝐬𝐨𝐥𝐚𝐭𝐞𝐝𝐋𝐚𝐛𝐬」' },
            body: { text: 'ꕥ Qwen está procesando tu respuesta...' },
            contextInfo: {
              isForwarded: true,
              forwardingScore: 999,
              forwardedNewsletterMessageInfo: {
                newsletterJid: '120363000000000000@newsletter',
                newsletterName: 'IsolatedLabs Channel',
                serverMessageId: 1,
              },
            },
          },
        }),
        {},
      );
      await bot.sock.relayMessage(m.chat, content.message, { messageId: content.key.id });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> ${personality.emoji('🌳')} Error: ${err.message}`);
    }
  },
};
