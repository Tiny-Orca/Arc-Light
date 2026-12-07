export default {
  name: 'antibot',
  aliases: ['antibots'],
  description: 'Activa o desactiva la protección contra bots externos en el grupo.',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Esta acción está reservada para administradores.`);
    }

    const opt = (args[0] || '').toLowerCase();

    if (opt === 'on' || opt === 'off') {
      const antibot = opt === 'on';
      db.updateGroup(m.chat, { antibot });
      await m.react('✅');
      const text = antibot
        ? `${e1} Se ha *activado* el Anti-Bot en este grupo ${e3}\n> ${e2} Los bots externos serán eliminados automáticamente.`
        : `${e1} Se ha *desactivado* el Anti-Bot en este grupo ${e3}\n> ${e2} Ya no se bloquearán otros bots.`;
      return m.reply(text);
    }

    const group = db.getGroup(m.chat);
    const text = `${e1} *Anti-Bot* ${e3}
> ${e2} *Estado:* \`${group.antibot ? 'Activado' : 'Desactivado'}\`
> • *${prefix}antibot on* / *${prefix}antibot off*`;
    return m.reply(text);
  },
};
