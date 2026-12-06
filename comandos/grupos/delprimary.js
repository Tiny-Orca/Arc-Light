export default {
  name: 'delprimary',
  aliases: ['removeprimary', 'resetprimary'],
  description: 'Elimina el bot primario del grupo para restaurar la respuesta de todos los bots.',
  group: true,
  admin: true,
  async execute(m, { db }) {
    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply('❀ Esta acción está reservada únicamente para los administradores del grupo.');
    }

    const group = db.getGroup(m.chat);
    if (!group.primaryBot) {
      return m.reply('❀ Actualmente este grupo no cuenta con ningún bot primario asignado.');
    }

    db.updateGroup(m.chat, { primaryBot: null });
    await m.react('✅');
    return m.reply('❀ Se ha eliminado el bot primario de este grupo. A partir de ahora todos los bots activos volverán a responder con normalidad.');
  },
};
