export default {
  name: 'logout',
  aliases: ['delbot', 'stopbot'],
  description: 'Desconecta y elimina una sesión de Sub-Bot.',
  async execute(m, { args, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    if (!subbots) return m.reply(`> ${e2} El gestor de Sub-Bots no está disponible.`);

    const target = m.isOwner
      ? (m.mentionedJid[0] || m.quoted?.sender || args[0] || m.senderNumber)
      : (args[0] || (m.senderJid?.endsWith('@s.whatsapp.net') ? m.senderNumber : ''));
    const num = String(target || '').split(':')[0].split('@')[0].replace(/\D/g, '');

    if (!num) {
      return m.reply(`> ${e2} No se pudo detectar tu número real. Indícalo así:\n> *${prefix}logout 504xxxxxxx*`);
    }

    const stopped = await subbots.stop(num, { deleteSession: true });
    if (!stopped) return m.reply(`> ${e2} No se encontró ninguna sesión de Sub-Bot activa para \`+${num}\`.`);

    await m.react('✅');
    return m.reply(`${e1} Sesión de Sub-Bot \`+${num}\` *desconectada y eliminada correctamente* ${e3}`);
  },
};
