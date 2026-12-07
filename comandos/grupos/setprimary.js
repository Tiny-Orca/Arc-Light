export default {
  name: 'setprimary',
  aliases: ['primary', 'botprimario'],
  description: 'Asigna un bot primario único para responder en este grupo.',
  group: true,
  admin: true,
  async execute(m, { args, db, subbots, utils, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Esta acción está reservada para administradores.`);
    }

    const participants = m.groupMetadata?.participants || [];
    const rawTarget = m.mentionedJid[0] || m.quoted?.sender || args[0] || '';
    const group = db.getGroup(m.chat);

    if (!rawTarget) {
      const cur = group.primaryBot ? utils.mentionOf(group.primaryBot, participants) : null;
      const text = `${e1} *Bot Primario* ${e3}
> ${e2} *Actual:* ${cur ? cur.tag : 'Ninguno'}
> • *${prefix}setprimary @bot* / *${prefix}delprimary*`;
      return m.reply({ text, mentions: cur ? [cur.jid] : [] });
    }

    const targetNum = subbots?.resolveTargetNumber(m, rawTarget) || '';
    if (!targetNum || !subbots?.isBotConnected(targetNum)) {
      return m.reply(`> ${e2} El usuario indicado no es un bot activo.`);
    }

    const groupNums = subbots.getGroupNumbers(m);
    if (!groupNums.has(targetNum)) {
      return m.reply(`> ${e2} El bot \`+${targetNum}\` no está en este grupo.`);
    }

    db.updateGroup(m.chat, { primaryBot: targetNum });
    await m.react('✅');
    const { jid, tag } = utils.mentionOf(targetNum, participants);
    const text = `${e1} Se ha establecido a *${tag}* como bot primario ${e3}
> ${e2} Solo este bot responderá en el grupo.`;
    return m.reply({ text, mentions: [jid] });
  },
};
