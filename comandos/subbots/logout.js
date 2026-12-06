export default {
  name: 'logout',
  aliases: ['delbot', 'stopbot'],
  description: 'Desconecta y elimina una sesión de Sub-Bot.',
  async execute(m, { args, subbots, personality }) {
    if (!subbots) return m.reply(`> ${personality.emoji('🌳')} _El gestor de Sub-Bots no está disponible._`);
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('✨');

    const targetArg = m.isOwner
      ? (m.mentionedJid[0] || m.quoted?.sender || args[0] || m.senderNumber)
      : m.senderNumber;
    const num = String(targetArg || '').split(':')[0].split('@')[0].replace(/\D/g, '');

    if (!num) return m.reply(`> ${e2} _No pude identificar el número de la sesión._`);

    const stopped = await subbots.stop(num, { deleteSession: true });
    if (!stopped) {
      return m.reply(`> ${e2} _No se encontró ninguna sesión de Sub-Bot para_ \`+${num}\``);
    }

    await m.react('✅');
    return m.reply(`${e1} Sesión de Sub-Bot \`+${num}\` *cerrada y eliminada* ${e3}`);
  },
};
