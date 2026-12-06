export default {
  name: 'logout',
  aliases: ['delbot', 'stopbot'],
  description: 'Desconecta y elimina una sesión de Sub-Bot.',
  async execute(m, { args, bot, subbots, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!subbots) return m.reply(`> ${e2} El gestor de Sub-Bots no está disponible.`);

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
      return m.reply(`> ${e2} No se pudo verificar tu número. Ejecuta este comando desde tu propio Sub-Bot.`);
    }

    const stopped = await subbots.stop(num, { deleteSession: true });
    if (!stopped) {
      return m.reply(`> ${e2} No se encontró ninguna sesión de Sub-Bot activa para \`+${num}\`.`);
    }

    await m.react('✅');
    const text = `${e1} Sesión de Sub-Bot \`+${num}\` *desconectada y eliminada correctamente* ${e3}`;
    return m.reply(text);
  },
};
