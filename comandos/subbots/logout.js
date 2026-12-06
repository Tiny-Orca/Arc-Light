export default {
  name: 'logout',
  aliases: ['delbot', 'stopbot'],
  description: 'Desconecta y elimina una sesión de Sub-Bot.',
  async execute(m, { args, bot, subbots, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!subbots) {
      return m.reply(`> ${e2} El gestor de Sub-Bots no se encuentra disponible en este momento.`);
    }

    let num = '';
    if (m.isOwner) {
      const raw = m.mentionedJid[0] || m.quoted?.sender || args[0] || (bot.isSubbot ? bot.number : m.senderNumber);
      num = subbots.resolveTargetNumber(m, raw);
    } else if (bot.isSubbot && m.isSubbotOwner) {
      num = bot.number;
    } else if (m.senderJid?.endsWith('@s.whatsapp.net')) {
      num = m.senderNumber;
    }

    if (!num) {
      return m.reply(`> ${e2} No fue posible verificar su número. Por favor, ejecute este comando directamente desde su propio Sub-Bot.`);
    }

    const stopped = await subbots.stop(num, { deleteSession: true });
    if (!stopped) {
      return m.reply(`> ${e2} No se encontró ninguna sesión de Sub-Bot activa asociada a \`+${num}\`.`);
    }

    await m.react('✅');
    return m.reply(`${e1} La sesión de Sub-Bot \`+${num}\` ha sido *desconectada y eliminada* correctamente ${e3}`);
  },
};
