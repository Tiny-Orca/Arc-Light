export default {
  name: 'delprimary',
  aliases: ['removeprimary', 'resetprimary'],
  description: 'Elimina el bot primario del grupo.',
  group: true,
  admin: true,
  async execute(m, { db, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Esta acción está reservada para administradores.`);
    }

    const group = db.getGroup(m.chat);
    if (!group.primaryBot) {
      return m.reply(`> ${e2} No hay ningún bot primario asignado.`);
    }

    db.updateGroup(m.chat, { primaryBot: null });
    await m.react('✅');
    const text = `${e1} Se ha *eliminado* el bot primario ${e3}
> ${e2} Todos los bots activos volverán a responder.`;
    return m.reply(text);
  },
};
