export default {
  name: 'rules',
  aliases: ['reglas', 'normas'],
  description: 'Muestra o configura las reglas del grupo.',
  group: true,
  async execute(m, { personality, db, args, text, prefix }) {
    const sub = args[0]?.toLowerCase();
    if (sub === 'set' || sub === 'poner') {
      if (!m.isAdmin) return m.reply(`> ${personality.emoji('🌳')} Necesitas ser administrador para cambiar las reglas.`);
      const rules = text.slice(args[0].length).trim();
      if (!rules) return m.reply(`> ${personality.emoji('🌳')} Escribe las reglas después de *${prefix}rules set*.`);
      db.updateGroup(m.chat, { rules });
      await m.react('✅');
      return m.reply(`> ${personality.emoji('🌳')} Reglas del grupo actualizadas.`);
    }
    if (sub === 'del' || sub === 'borrar') {
      if (!m.isAdmin) return m.reply(`> ${personality.emoji('🌳')} Necesitas ser administrador para borrar las reglas.`);
      db.updateGroup(m.chat, { rules: '' });
      await m.react('✅');
      return m.reply(`> ${personality.emoji('🌳')} Reglas personalizadas eliminadas.`);
    }
    const group = db.getGroup(m.chat);
    const rules = (group.rules || m.groupMetadata?.desc || '').trim();
    if (!rules) {
      return m.reply(`> ${personality.emoji('🌳')} Este grupo no tiene reglas ni descripción configuradas.`);
    }
    const title = m.groupMetadata?.subject || 'Grupo';
    await m.reply(`${personality.emoji('🍙')} *Reglas de ${title}*\n\n${rules}`);
  },
};
