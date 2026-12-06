export default {
  name: 'bot',
  aliases: ['botoff', 'boton', 'banchat'],
  description: 'Enciende o apaga el bot en el grupo (admins o el mismo Sub-Bot).',
  group: true,
  async execute(m, { args, bot, db, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    const invoked = m.body.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase();
    let opt = (args[0] || '').toLowerCase();
    if (invoked === 'botoff') opt = 'off';
    if (invoked === 'boton') opt = 'on';

    const isGroupAdmin = m.isOwner || (await m.checkGroupAdmin());
    const isSelfSubbot = Boolean(bot.isSubbot && m.isSubbotOwner);

    if (!isGroupAdmin && !isSelfSubbot) {
      if (subbots?.has(m.senderNumber)) return;
      return m.reply(`> ${e2} Necesitas ser administrador o el mismo Sub-Bot para usar este comando.`);
    }

    const group = db.getGroup(m.chat);
    const botNum = bot.number || '';
    const disabledList = Array.isArray(group.disabledBots) ? [...group.disabledBots] : [];

    if (opt === 'off') {
      if (isGroupAdmin) {
        db.updateGroup(m.chat, { botDisabled: true });
      } else {
        if (botNum && !disabledList.includes(botNum)) disabledList.push(botNum);
        db.updateGroup(m.chat, { disabledBots: disabledList });
      }
      await m.react('✅');
      const scope = isGroupAdmin ? 'el bot' : 'este Sub-Bot';
      const text = `${e1} *Bot apagado en este grupo* ${e3}
> ${e2} _Se desactivó ${scope}. Usa *${prefix}bot on* para volver a activarlo._`;
      return m.reply(text);
    }

    if (opt === 'on') {
      if (isGroupAdmin) {
        const nextList = botNum ? disabledList.filter(n => n !== botNum) : disabledList;
        db.updateGroup(m.chat, { botDisabled: false, subbotDisabled: false, disabledBots: nextList });
      } else {
        if (group.botDisabled) {
          return m.reply(`> ${e2} Un administrador apagó el bot en este grupo. Solo un admin puede volver a encenderlo.`);
        }
        const nextList = disabledList.filter(n => n !== botNum);
        db.updateGroup(m.chat, { disabledBots: nextList });
      }
      await m.react('✅');
      const text = `${e1} *Bot encendido en este grupo* ${e3}
> ${e2} _Listo para responder comandos nuevamente._`;
      return m.reply(text);
    }

    const isOff = group.botDisabled || (botNum && disabledList.includes(botNum));
    const text = `${e1} *Estado del Bot en el Grupo* ${e3}
> ${e2} *Estado:* \`${isOff ? 'Apagado' : 'Encendido'}\`
> • *${prefix}bot off* — _Apagar en este grupo_
> • *${prefix}bot on* — _Encender en este grupo_`;
    return m.reply(text);
  },
};
