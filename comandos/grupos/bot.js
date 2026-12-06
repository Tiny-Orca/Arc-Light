export default {
  name: 'bot',
  aliases: ['botoff', 'boton', 'banchat'],
  description: 'Activa o desactiva el funcionamiento del bot en el grupo.',
  group: true,
  async execute(m, { args, bot, db, subbots, prefix }) {
    const invoked = m.body.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase();
    let opt = (args[0] || '').toLowerCase();
    if (invoked === 'botoff') opt = 'off';
    if (invoked === 'boton') opt = 'on';

    const isGroupAdmin = m.isOwner || (await m.checkGroupAdmin());
    const isSelfSubbot = Boolean(bot.isSubbot && m.isSubbotOwner);

    if (!isGroupAdmin && !isSelfSubbot) {
      if (subbots?.has(m.senderNumber)) return;
      return m.reply('❀ Esta acción está restringida a los administradores del grupo o al propio Sub-Bot.');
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
      return m.reply(`❀ Se ha *desactivado* ${scope} en este grupo. Utilice *${prefix}bot on* cuando desee reactivarlo.`);
    }

    if (opt === 'on') {
      if (isGroupAdmin) {
        const nextList = botNum ? disabledList.filter(n => n !== botNum) : disabledList;
        db.updateGroup(m.chat, { botDisabled: false, subbotDisabled: false, disabledBots: nextList });
      } else {
        if (group.botDisabled) {
          return m.reply('❀ El bot fue desactivado por un administrador del grupo. Únicamente un administrador puede volver a activarlo.');
        }
        const nextList = disabledList.filter(n => n !== botNum);
        db.updateGroup(m.chat, { disabledBots: nextList });
      }
      await m.react('✅');
      return m.reply('❀ El bot ha sido *activado* nuevamente y ya se encuentra disponible en este grupo.');
    }

    const isOff = group.botDisabled || (botNum && disabledList.includes(botNum));
    const text = `❀ *Estado del Servicio en el Grupo*
> • *Estado actual:* ${isOff ? 'Desactivado' : 'Activo'}
> • *Desactivar:* ${prefix}bot off
> • *Activar:* ${prefix}bot on`;
    return m.reply(text);
  },
};
