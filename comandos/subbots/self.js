export default {
  name: 'self',
  aliases: ['selfmode'],
  description: 'Activa o desactiva el modo privado (solo responder a sí mismo) en un Sub-Bot.',
  async execute(m, { args, bot, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!bot.isSubbot) {
      return m.reply(`> ${e2} Este comando solo funciona en un *Sub-Bot*.`);
    }

    if (!m.isSubbotOwner && !m.isOwner) {
      return m.reply(`> ${e2} Solo el dueño de este Sub-Bot puede cambiar el modo *self*.`);
    }

    const opt = (args[0] || '').toLowerCase();

    if (opt === 'on' || opt === 'off') {
      const enabled = opt === 'on';
      bot.setSelfMode(enabled);
      await m.react('✅');
      const text = `${e1} *Modo Self* \`${enabled ? 'activado' : 'desactivado'}\` ${e3}
> ${e2} _${enabled ? 'Ahora este Sub-Bot solo te responderá a ti.' : 'Ahora este Sub-Bot responderá a cualquier usuario.'}_`;
      return m.reply(text);
    }

    const estado = bot.selfMode ? 'Activado (solo tú)' : 'Desactivado (todos)';
    const text = `${e1} *Modo Self del Sub-Bot* ${e3}
> ${e2} *Estado:* \`${estado}\`
> • *${prefix}self on* — _Solo responde a ti_
> • *${prefix}self off* — _Responde a cualquier usuario_`;
    return m.reply(text);
  },
};
