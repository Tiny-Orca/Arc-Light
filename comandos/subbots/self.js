export default {
  name: 'self',
  aliases: ['selfmode'],
  description: 'Activa o desactiva el modo privado en un Sub-Bot.',
  async execute(m, { args, bot, prefix }) {
    if (!bot.isSubbot) {
      return m.reply('❀ Esta función se encuentra disponible únicamente para sesiones de *Sub-Bot*.');
    }

    if (!m.isSubbotOwner && !m.isOwner) {
      return m.reply('❀ No cuenta con los permisos necesarios. Solo el titular de este Sub-Bot puede modificar el modo privado.');
    }

    const opt = (args[0] || '').toLowerCase();

    if (opt === 'on' || opt === 'off') {
      const enabled = opt === 'on';
      bot.setSelfMode(enabled);
      await m.react('✅');
      const text = enabled
        ? '❀ Se ha *activado* el modo privado. A partir de ahora este Sub-Bot responderá únicamente a su titular.'
        : '❀ Se ha *desactivado* el modo privado. A partir de ahora este Sub-Bot responderá a cualquier usuario.';
      return m.reply(text);
    }

    const estado = bot.selfMode ? 'Activado (solo titular)' : 'Desactivado (público)';
    const text = `❀ *Configuración de Modo Privado*
> • *Estado actual:* ${estado}
> • *Activar:* ${prefix}self on
> • *Desactivar:* ${prefix}self off`;
    return m.reply(text);
  },
};
