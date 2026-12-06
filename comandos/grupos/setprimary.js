export default {
  name: 'setprimary',
  aliases: ['primary', 'botprimario'],
  description: 'Asigna un bot primario único para responder en este grupo.',
  group: true,
  admin: true,
  async execute(m, { args, db, subbots, prefix }) {
    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply('❀ Esta acción está reservada únicamente para los administradores del grupo.');
    }

    const rawTarget = m.mentionedJid[0] || m.quoted?.sender || args[0] || '';
    const group = db.getGroup(m.chat);

    if (!rawTarget) {
      const current = group.primaryBot ? `@${group.primaryBot}` : 'Ninguno (todos los bots activos responden)';
      const mentions = group.primaryBot ? [`${group.primaryBot}@s.whatsapp.net`] : [];
      const text = `❀ *Gestión de Bot Primario*
> • *Primario actual:* ${current}
> • *Asignar:* ${prefix}setprimary @bot
> • *Restablecer:* ${prefix}delprimary`;
      return m.reply({ text, mentions });
    }

    const targetNum = subbots?.resolveTargetNumber(m, rawTarget) || '';
    if (!targetNum || !subbots?.isBotConnected(targetNum)) {
      return m.reply('❀ El usuario indicado no corresponde a un bot activo (principal o Sub-Bot conectado).');
    }

    const groupNums = subbots.getGroupNumbers(m);
    if (!groupNums.has(targetNum)) {
      return m.reply(`❀ El bot \`+${targetNum}\` no forma parte de este grupo.`);
    }

    db.updateGroup(m.chat, { primaryBot: targetNum });
    await m.react('✅');
    const text = `❀ Se ha establecido a *@${targetNum}* como el bot primario de este grupo.
> • A partir de ahora será el único encargado de responder aquí. En caso de desconexión, un administrador puede ejecutar *${prefix}delprimary*.`;
    return m.reply({ text, mentions: [`${targetNum}@s.whatsapp.net`] });
  },
};
