export default {
  name: 'kick',
  aliases: ['expulsar', 'sacar', 'remove'],
  description: 'Expulsa a un miembro del grupo mediante mención o respuesta.',
  group: true,
  admin: true,
  botAdmin: true,
  async execute(m, { personality, bot, utils }) {
    const target = m.mentionedJid[0] || m.quoted?.sender;
    if (!target) {
      return m.reply(`> ${personality.emoji('🌳')} Menciona o cita al usuario que deseas expulsar.`);
    }
    const participants = m.groupMetadata?.participants || [];
    const { jid, tag, part } = utils.mentionOf(target, participants);
    const targetIds = new Set([jid, target, part?.id, part?.lid, part?.phoneNumber].filter(Boolean).map(v => utils.extractNumber(v)));
    const botIds = [bot.number, bot.sock.user?.id, bot.sock.user?.lid].filter(Boolean).map(v => utils.extractNumber(v));
    const senderIds = [m.senderNumber, m.sender, m.senderLid].filter(Boolean).map(v => utils.extractNumber(v));
    if (botIds.some(id => targetIds.has(id))) return m.reply(`> ${personality.emoji('🌳')} No me puedo expulsar a mí mismo.`);
    if (senderIds.some(id => targetIds.has(id))) return m.reply(`> ${personality.emoji('🌳')} No te puedes expulsar a ti mismo.`);
    if (part?.admin) return m.reply(`> ${personality.emoji('🌳')} No puedes expulsar a otro administrador.`);
    await m.react('🚫');
    try {
      await bot.sock.groupParticipantsUpdate(m.chat, [jid], 'remove');
      await m.reply({ text: `> ${personality.emoji('🌳')} Usuario ${tag} expulsado del grupo.`, mentions: [jid] });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
