export default {
  name: 'welcome',
  aliases: ['bienvenida'],
  description: 'Activa o desactiva la bienvenida en el grupo.',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    if (opt === 'on' || opt === 'off') {
      const welcome = opt === 'on';
      db.updateGroup(m.chat, { welcome, welcomeSet: true });
      await m.react('✅');
      return m.reply(`> ${personality.emoji('🌳')} Bienvenida *${welcome ? 'activada' : 'desactivada'}* en este grupo.`);
    }
    const group = db.getGroup(m.chat);
    const welcome = group.welcomeSet ? group.welcome : true;
    return m.reply(`> ${personality.emoji('🌳')} *Welcome:* ${welcome ? 'Activado' : 'Desactivado'}\n> Usa *${prefix}welcome on* o *${prefix}welcome off*`);
  },
};
