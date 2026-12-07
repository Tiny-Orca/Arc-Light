export default {
  name: 'promote',
  aliases: ['demote', 'daradmin', 'quitaradmin'],
  description: 'Otorga o retira privilegios de administrador en el grupo.',
  group: true,
  admin: true,
  botAdmin: true,
  async execute(m, { personality, bot, utils, prefix }) {
    const invoked = m.body.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase();
    const isPromote = ['promote', 'daradmin'].includes(invoked);
    const target = m.mentionedJid[0] || m.quoted?.sender;
    if (!target) {
      return m.reply(`> ${personality.emoji('🌳')} Menciona o cita al usuario que deseas ${isPromote ? 'promover' : 'degradar'}.`);
    }
    const participants = m.groupMetadata?.participants || [];
    const { jid, tag, part } = utils.mentionOf(target, participants);
    const botNum = bot.number || (bot.sock.user?.id || '').split(':')[0].split('@')[0];
    const targetNum = utils.extractNumber(part?.phoneNumber || target);
    const ownerNum = (m.groupMetadata?.owner || '').split(':')[0].split('@')[0];
    if (targetNum === botNum) return m.reply(`> ${personality.emoji('🌳')} No puedo cambiar mis propios permisos.`);
    if (ownerNum && targetNum === ownerNum) return m.reply(`> ${personality.emoji('🌳')} No puedes modificar los permisos del creador del grupo.`);
    await m.react('🕓');
    try {
      await bot.sock.groupParticipantsUpdate(m.chat, [jid], isPromote ? 'promote' : 'demote');
      await m.reply({
        text: `> ${personality.emoji('🌳')} ${tag} ${isPromote ? 'ahora es administrador.' : 'dejó de ser administrador.'}`,
        mentions: [jid],
      });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
