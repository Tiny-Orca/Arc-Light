export default {
  name: 'setprimary',
  aliases: ['primary', 'botprimario'],
  description: 'Asigna un bot primario único para responder en este grupo.',
  group: true,
  admin: true,
  async execute(m, { args, db, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Esta acción está reservada únicamente para los administradores del grupo.`);
    }

    const rawTarget = m.mentionedJid[0] || m.quoted?.sender || args[0] || '';
    const group = db.getGroup(m.chat);

    if (!rawTarget) {
      const current = group.primaryBot ? `@${group.primaryBot}` : 'Ninguno (todos los bots activos responden)';
      const mentions = group.primaryBot ? [`${group.primaryBot}@s.whatsapp.net`] : [];
      const text = `${e1} *Gestión de Bot Primario* ${e3}
> ${e2} *Primario actual:* ${current}
> • *Asignar:* ${prefix}setprimary @bot
> • *Restablecer:* ${prefix}delprimary`;
      return m.reply({ text, mentions });
    }

    const targetNum = subbots?.resolveTargetNumber(m, rawTarget) || '';
    if (!targetNum || !subbots?.isBotConnected(targetNum)) {
      return m.reply(`> ${e2} El usuario indicado no corresponde a un bot activo (principal o Sub-Bot conectado).`);
    }

    const groupNums = subbots.getGroupNumbers(m);
    if (!groupNums.has(targetNum)) {
      return m.reply(`> ${e2} El bot \`+${targetNum}\` no forma parte de este grupo.`);
    }

    db.updateGroup(m.chat, { primaryBot: targetNum });
    await m.react('✅');
    const text = `${e1} Se ha establecido a *@${targetNum}* como el bot primario ${e3}
> ${e2} A partir de ahora será el único encargado de responder aquí. En caso de desconexión, un administrador puede ejecutar *${prefix}delprimary*.`;
    return m.reply({ text, mentions: [`${targetNum}@s.whatsapp.net`] });
  },
};
