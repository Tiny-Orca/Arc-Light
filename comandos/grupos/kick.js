export default {
  name: 'kick',
  aliases: ['expulsar', 'sacar', 'remove'],
  description: 'Expulsa a un miembro del grupo mediante mención o respuesta.',
  group: true,
  admin: true,
  botAdmin: true,
  async execute(m, { personality, bot }) {
    const target = m.mentionedJid[0] || m.quoted?.sender;
    if (!target) {
      return m.reply(`> ${personality.emoji('🌳')} Menciona o cita al usuario que deseas expulsar.`);
    }
    const botNum = (bot.sock.user?.id || '').split(':')[0].split('@')[0];
    const targetNum = target.split(':')[0].split('@')[0];
    if (targetNum === botNum) return m.reply(`> ${personality.emoji('🌳')} No me puedo expulsar a mí mismo.`);
    if (target === m.sender) return m.reply(`> ${personality.emoji('🌳')} No te puedes expulsar a ti mismo.`);
    const participants = m.groupMetadata?.participants || [];
    const part = participants.find(p => [p.id, p.phoneNumber, p.lid].filter(Boolean).some(id => id.split(':')[0].split('@')[0] === targetNum));
    if (part?.admin) return m.reply(`> ${personality.emoji('🌳')} No puedes expulsar a otro administrador.`);
    await m.react('🚫');
    try {
      await bot.sock.groupParticipantsUpdate(m.chat, [part?.id || target], 'remove');
      await m.reply({ text: `> ${personality.emoji('🌳')} Usuario @${targetNum} expulsado del grupo.`, mentions: [part?.id || target] });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
