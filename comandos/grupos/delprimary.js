export default {
  name: 'delprimary',
  aliases: ['removeprimary', 'resetprimary'],
  description: 'Quita el bot primario del grupo para que todos los bots vuelvan a responder.',
  group: true,
  admin: true,
  async execute(m, { db, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Solo los administradores del grupo pueden usar este comando.`);
    }

    const group = db.getGroup(m.chat);
    if (!group.primaryBot) {
      return m.reply(`> ${e2} Este grupo no tiene ningún bot primario configurado.`);
    }

    db.updateGroup(m.chat, { primaryBot: null });
    await m.react('✅');
    const text = `${e1} *Bot Primario eliminado* ${e3}
> ${e2} _Ahora todos los bots activos pueden volver a responder en este grupo._`;
    return m.reply(text);
  },
};
