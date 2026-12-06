export default {
  name: 'hidetag',
  aliases: ['notificar', 'n', 'tag'],
  description: 'Notifica a todos los miembros del grupo en texto o multimedia.',
  group: true,
  admin: true,
  async execute(m, { personality, bot, text }) {
    const mentions = [...new Set((m.groupMetadata?.participants || []).map(p => p.id).filter(Boolean))];
    if (!mentions.length) {
      return m.reply(`> ${personality.emoji('🌳')} No se encontraron participantes en este grupo.`);
    }
    const mediaTypes = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'];
    const mediaSource = mediaTypes.includes(m.type) ? m : (mediaTypes.includes(m.quoted?.type) ? m.quoted : null);
    const caption = (text || m.quoted?.body || '').trim();
    if (!mediaSource && !caption) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un texto o cita un archivo multimedia para notificar.`);
    }
    await m.react('🕓');
    try {
      if (mediaSource) {
        const buffer = await mediaSource.download();
        if (!buffer?.length) throw new Error('No se pudo descargar el archivo multimedia.');
        const type = mediaSource.type;
        const mimetype = mediaSource.msg?.mimetype;
        if (type === 'imageMessage') {
          await bot.sock.sendMessage(m.chat, { image: buffer, caption, mentions });
        } else if (type === 'videoMessage') {
          await bot.sock.sendMessage(m.chat, { video: buffer, caption, mimetype: mimetype || 'video/mp4', mentions });
        } else if (type === 'audioMessage') {
          await bot.sock.sendMessage(m.chat, { audio: buffer, mimetype: mimetype || 'audio/mp4', ptt: Boolean(mediaSource.msg?.ptt), mentions });
          if (caption) await bot.sock.sendMessage(m.chat, { text: caption, mentions });
        } else if (type === 'stickerMessage') {
          await bot.sock.sendMessage(m.chat, { sticker: buffer, mentions });
          if (caption) await bot.sock.sendMessage(m.chat, { text: caption, mentions });
        } else if (type === 'documentMessage') {
          await bot.sock.sendMessage(m.chat, {
            document: buffer,
            caption,
            fileName: mediaSource.msg?.fileName || 'documento',
            mimetype: mimetype || 'application/octet-stream',
            mentions,
          });
        }
      } else {
        await bot.sock.sendMessage(m.chat, { text: caption, mentions });
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
