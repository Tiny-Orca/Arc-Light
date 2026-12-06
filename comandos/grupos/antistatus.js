export default {
  name: 'antistatus',
  aliases: ['antiestados', 'antistatuses'],
  description: 'Activa o desactiva la detección de menciones de estados en el grupo.',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    if (opt === 'on' || opt === 'off') {
      const antistatus = opt === 'on';
      db.updateGroup(m.chat, { antistatus });
      await m.react('✅');
      return m.reply(`${personality.emoji('🌳')} Anti-Status ${antistatus ? 'activado' : 'desactivado'} en este grupo.`);
    }
    const group = db.getGroup(m.chat);
    return m.reply(
      `${personality.emoji('🌳')} Anti-Status: ${group.antistatus ? 'Activado' : 'Desactivado'}. Usa ${prefix}antistatus on o ${prefix}antistatus off.`
    );
  },
};
