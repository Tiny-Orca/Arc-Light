export default {
  name: 'setprimary',
  aliases: ['primary', 'botprimario'],
  description: 'Establece un bot (principal o sub-bot) como único que responde en este grupo.',
  group: true,
  admin: true,
  async execute(m, { args, db, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Solo los administradores del grupo pueden usar este comando.`);
    }

    const rawTarget = m.mentionedJid[0] || m.quoted?.sender || args[0] || '';
    const group = db.getGroup(m.chat);

    if (!rawTarget) {
      const current = group.primaryBot ? `@${group.primaryBot}` : 'Ninguno (responden todos)';
      const mentions = group.primaryBot ? [`${group.primaryBot}@s.whatsapp.net`] : [];
      const text = `${e1} *Bot Primario del Grupo* ${e3}
> ${e2} *Actual:* ${current}
> • *${prefix}setprimary @bot* — _Fijar un bot primario_
> • *${prefix}delprimary* — _Quitar el bot primario_`;
      return m.reply({ text, mentions });
    }

    const targetNum = subbots?.resolveTargetNumber(m, rawTarget) || '';
    if (!targetNum || !subbots?.isBotConnected(targetNum)) {
      return m.reply(`> ${e2} Ese usuario no es un bot activo (principal o Sub-Bot conectado).`);
    }

    const groupNums = subbots.getGroupNumbers(m);
    if (!groupNums.has(targetNum)) {
      return m.reply(`> ${e2} El bot \`+${targetNum}\` no se encuentra en este grupo.`);
    }

    db.updateGroup(m.chat, { primaryBot: targetNum });
    await m.react('✅');
    const text = `${e1} *Bot Primario establecido* ${e3}
> ${e2} Ahora solo @${targetNum} responderá en este grupo.
> • _Si se desconecta, un admin puede usar *${prefix}delprimary*._`;
    return m.reply({ text, mentions: [`${targetNum}@s.whatsapp.net`] });
  },
};
