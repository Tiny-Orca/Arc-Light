export default {
  name: 'bye',
  aliases: ['despedida', 'goodbye'],
  description: 'Activa o desactiva la despedida en el grupo.',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    if (opt === 'on' || opt === 'off') {
      const bye = opt === 'on';
      db.updateGroup(m.chat, { bye, byeSet: true });
      await m.react('✅');
      return m.reply(`> ${personality.emoji('🌳')} Despedida *${bye ? 'activada' : 'desactivada'}* en este grupo.`);
    }
    const group = db.getGroup(m.chat);
    const bye = group.byeSet ? group.bye : true;
    return m.reply(`> ${personality.emoji('🌳')} *Bye:* ${bye ? 'Activado' : 'Desactivado'}\n> Usa *${prefix}bye on* o *${prefix}bye off*`);
  },
};
