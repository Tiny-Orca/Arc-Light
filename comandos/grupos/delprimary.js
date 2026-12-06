export default {
  name: 'delprimary',
  aliases: ['removeprimary', 'resetprimary'],
  description: 'Elimina el bot primario del grupo para restaurar la respuesta de todos los bots.',
  group: true,
  admin: true,
  async execute(m, { db, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Esta acción está reservada únicamente para los administradores del grupo.`);
    }

    const group = db.getGroup(m.chat);
    if (!group.primaryBot) {
      return m.reply(`> ${e2} Actualmente este grupo no cuenta con ningún bot primario asignado.`);
    }

    db.updateGroup(m.chat, { primaryBot: null });
    await m.react('✅');
    const text = `${e1} Se ha eliminado el bot primario de este grupo ${e3}
> ${e2} A partir de ahora todos los bots activos volverán a responder con normalidad.`;
    return m.reply(text);
  },
};
