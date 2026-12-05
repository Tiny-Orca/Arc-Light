export default {
  name: 'dmsg',
  aliases: ['delother', 'revokemsg'],
  description: 'Elimina mensajes de otros usuarios en grupos sin necesidad de rol admin (Bypass Protocol).',
  owner: true,
  group: true,
  async execute(m, { personality, bot }) {
    if (!m.quoted) {
      return m.reply(`> ${personality.emoji('🌳')} Cita el mensaje o estado que deseas eliminar.`);
    }

    const sock = bot.sock;
    const chatId = m.chat;

    await m.react('🕓');

    try {
      const targetsToDelete = [m.quoted.id];

      if (m.raw?.key?.id && m.raw.key.id !== m.quoted.id) {
        targetsToDelete.push(m.raw.key.id);
      }

      const rawQuoted = m.msg?.contextInfo?.quotedMessage;
      const isGroupStatus = Boolean(
        rawQuoted?.groupStatusMessageV2 ||
        rawQuoted?.groupStatusMessage ||
        m.quoted.type === 'groupStatusMessageV2' ||
        m.quoted.type === 'groupStatusMessage'
      );
      const qType = m.quoted.type || Object.keys(rawQuoted || {})[0];

      let emptyEdit = {};
      if (isGroupStatus) {
        emptyEdit = {
          groupStatusMessageV2: {
            message: {
              extendedTextMessage: {
                text: '\0',
                contextInfo: { isGroupStatus: true },
              },
            },
          },
        };
      } else if (qType === 'imageMessage') {
        emptyEdit = {
          imageMessage: {
            url: '',
            mimetype: 'image/jpeg',
            fileSha256: Buffer.alloc(32),
            fileLength: 0,
            mediaKey: Buffer.alloc(32),
            fileEncSha256: Buffer.alloc(32),
          },
        };
      } else if (qType === 'videoMessage') {
        emptyEdit = {
          videoMessage: {
            url: '',
            mimetype: 'video/mp4',
            fileSha256: Buffer.alloc(32),
            fileLength: 0,
            mediaKey: Buffer.alloc(32),
            fileEncSha256: Buffer.alloc(32),
          },
        };
      } else {
        emptyEdit = {
          extendedTextMessage: {
            text: '\0',
            contextInfo: { isGroupStatus: false },
          },
        };
      }

      const tempsToCleanup = [];

      for (const targetId of targetsToDelete) {
        const tempId = await sock.relayMessage(
          chatId,
          {
            groupStatusMessageV2: {
              message: {
                extendedTextMessage: {
                  text: '',
                  contextInfo: { isGroupStatus: true },
                },
              },
            },
          },
          {}
        );

        const tempId2 = await sock.relayMessage(
          chatId,
          {
            protocolMessage: {
              key: {
                jid: chatId,
                remoteJid: chatId,
                fromMe: true,
                id: tempId,
              },
              type: 14,
              editedMessage: emptyEdit,
            },
          },
          { messageId: targetId }
        );

        tempsToCleanup.push(tempId, tempId2);

        await new Promise(resolve => setTimeout(resolve, 150));
      }

      await Promise.allSettled(
        tempsToCleanup.map(id =>
          sock.sendMessage(chatId, {
            delete: {
              remoteJid: chatId,
              id,
              fromMe: true,
            },
          })
        )
      );

      await m.react('✅');
    } catch (e) {
      await m.react('❌');
      await m.reply(`> Error: ${e?.message || e}`);
    }
  },
};
