import { randomBytes } from 'crypto';
import { prepareWAMessageMedia } from 'bugleys';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sendStickerReact(sock, chat, parentMessageKey, base64) {
  const buffer = Buffer.from(base64, 'base64');
  const media = await prepareWAMessageMedia({ sticker: buffer }, { upload: sock.waUploadToServer });
  const stickerMessage = media?.stickerMessage;
  if (!stickerMessage) throw new Error('No se pudo preparar el sticker.');
  stickerMessage.premium = 1;
  stickerMessage.isAiSticker = false;
  for (let i = 0; i < 3; i++) {
    await sock.relayMessage(chat, {
      messageContextInfo: { messageAssociation: { associationType: 11, parentMessageKey } },
      stickerMessage,
    }, { messageId: `3EB0${randomBytes(8).toString('hex').toUpperCase()}` });
    await sleep(350);
  }
}

export default {
  name: 'reacts',
  aliases: ['sreaccion', 'stickreact'],
  description: 'Guarda stickers y reacciona con ellos a mensajes.',
  async before(m, { bot, db }) {
    if (m.type !== 'reactionMessage' || !m.msg?.text || !m.msg?.key) return;
    const user = db.getUser(m.sender);
    if (!user.autoReact) return;
    const sticker = user.stickers?.[m.msg.text];
    if (!sticker) return;
    const k = m.msg.key;
    await sendStickerReact(bot.sock, m.chat, {
      remoteJid: k.remoteJid || m.chat,
      id: k.id,
      participant: k.participant || m.chat,
      fromMe: Boolean(k.fromMe),
    }, sticker).catch(() => {});
  },
  async execute(m, { personality, bot, db, args, prefix }) {
    const user = db.getUser(m.sender);
    const stickers = { ...(user.stickers || {}) };
    const sub = args[0]?.toLowerCase();
    const name = args[1]?.trim();

    if (sub === 'on' || sub === 'off') {
      const autoReact = sub === 'on';
      db.updateUser(m.sender, { autoReact });
      await m.react('âœ…');
      return m.reply(`> ${personality.emoji('ðŸŒ³')} Auto-reacciÃ³n *${autoReact ? 'activada' : 'desactivada'}*.`);
    }

    if (sub === 'save' || sub === 'add') {
      if (m.quoted?.type !== 'stickerMessage') {
        return m.reply(`> ${personality.emoji('ðŸŒ³')} Cita un sticker para guardarlo.\nEjemplo: *${prefix}reacts save* feliz`);
      }
      if (!name) return m.reply(`> ${personality.emoji('ðŸŒ³')} Escribe un nombre o emoji.\nEjemplo: *${prefix}reacts save* ðŸ˜Ž`);
      if (stickers[name]) return m.reply(`> ${personality.emoji('ðŸŒ³')} Ya existe un sticker guardado como *${name}*.`);
      await m.react('ðŸ•“');
      try {
        const buffer = await m.quoted.download();
        if (!buffer?.length) throw new Error('No se pudo descargar el sticker.');
        stickers[name] = buffer.toString('base64');
        db.updateUser(m.sender, { stickers });
        await m.react('âœ…');
        return m.reply(`> ${personality.emoji('ðŸŒ³')} Sticker guardado como *${name}*.`);
      } catch (err) {
        await m.react('âŒ');
        return m.reply(`> Error: ${err.message}`);
      }
    }

    if (sub === 'list' || sub === 'lista') {
      const keys = Object.keys(stickers);
      if (!keys.length) return m.reply(`> ${personality.emoji('ðŸŒ³')} No tienes stickers guardados.`);
      const state = user.autoReact ? 'Activado' : 'Desactivado';
      const list = keys.map(k => `â€¢ ${k}`).join('\n');
      return m.reply(`${personality.emoji('ðŸ™')} *Tus stickers:*\n\n${list}\n\n> *Auto-reacciÃ³n:* ${state}`);
    }

    if (sub === 'del' || sub === 'delete' || sub === 'remove') {
      if (!name) return m.reply(`> ${personality.emoji('ðŸŒ³')} Escribe el nombre o emoji a borrar.`);
      if (!stickers[name]) return m.reply(`> ${personality.emoji('ðŸŒ³')} No existe el sticker *${name}*.`);
      delete stickers[name];
      db.updateUser(m.sender, { stickers });
      await m.react('âœ…');
      return m.reply(`> ${personality.emoji('ðŸŒ³')} Sticker *${name}* eliminado.`);
    }

    const key = args[0]?.trim();
    if (!key) {
      return m.reply(
        `> ${personality.emoji('ðŸŒ³')} *Uso de ${prefix}reacts*\n` +
        `â€¢ *${prefix}reacts save <nombre>* (citando sticker)\n` +
        `â€¢ *${prefix}reacts <nombre>* (citando mensaje)\n` +
        `â€¢ *${prefix}reacts list* Â· *del <nombre>* Â· *on/off*`
      );
    }
    if (!stickers[key]) return m.reply(`> ${personality.emoji('ðŸŒ³')} No tienes guardado el sticker *${key}*.`);
    if (!m.quoted) return m.reply(`> ${personality.emoji('ðŸŒ³')} Cita el mensaje al que quieres reaccionar.`);

    await m.react('ðŸ•“');
    try {
      await sendStickerReact(bot.sock, m.chat, {
        remoteJid: m.chat,
        id: m.quoted.id,
        participant: m.quoted.sender || m.chat,
        fromMe: false,
      }, stickers[key]);
      await m.react('âœ…');
    } catch (err) {
      await m.react('âŒ');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
