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
          viewOnceMessage: {
            message: {
              messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
              interactiveMessage: {
                header: { title: ': ̗̀「𝐈𝐬𝐨𝐥𝐚𝐭𝐞𝐝𝐋𝐚𝐛𝐬」', hasMediaAttachment: false },
                body: { text: 'ꕥ Qwen está procesando tu respuesta...' },
                footer: { text: 'IsolatedLabs' },
                nativeFlowMessage: {
                  buttons: [{
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({ display_text: 'Listo', id: 'al_ok' }),
                  }],
                  messageParamsJson: '',
                },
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
            },
          },
        }),
        {},
      );
      const isGroup = m.chat.endsWith('@g.us');
      const additionalNodes = [{
        tag: 'biz',
        attrs: {},
        content: [{
          tag: 'interactive',
          attrs: { type: 'native_flow', v: '1' },
          content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
        }],
      }];
      if (!isGroup) additionalNodes.push({ tag: 'bot', attrs: { biz_bot: '1' } });
      await bot.sock.relayMessage(m.chat, content.message, { messageId: content.key.id, additionalNodes });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> ${personality.emoji('🌳')} Error: ${err.message}`);
    }
  },
};
