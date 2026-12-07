export default {
  name: 'self',
  aliases: ['selfmode'],
  description: 'Activa o desactiva el modo privado en un Sub-Bot.',
  async execute(m, { args, bot, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!bot.isSubbot) {
      return m.reply(`> ${e2} Esta función solo aplica para sesiones de *Sub-Bot*.`);
    }

    if (!m.isSubbotOwner && !m.isOwner) {
      return m.reply(`> ${e2} Solo el titular de este Sub-Bot puede cambiar el modo privado.`);
    }

    const opt = (args[0] || '').toLowerCase();

    if (opt === 'on' || opt === 'off') {
      const enabled = opt === 'on';
      bot.setSelfMode(enabled);
      await m.react('✅');
      const text = enabled
        ? `${e1} Se ha *activado* el modo privado ${e3}\n> ${e2} Este Sub-Bot responderá únicamente a su titular.`
        : `${e1} Se ha *desactivado* el modo privado ${e3}\n> ${e2} Este Sub-Bot responderá a cualquier usuario.`;
      return m.reply(text);
    }

    const estado = bot.selfMode ? 'Privado' : 'Público';
    const text = `${e1} *Modo Privado* ${e3}
> ${e2} *Estado:* \`${estado}\`
> • *${prefix}self on* / *${prefix}self off*`;
    return m.reply(text);
  },
};
