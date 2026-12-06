export default {
  name: 'grupo',
  aliases: ['group', 'abrir', 'cerrar'],
  description: 'Abre, cierra o restringe la edición del grupo.',
  group: true,
  admin: true,
  botAdmin: true,
  async execute(m, { personality, bot, args, prefix }) {
    const invoked = m.body.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase();
    const sub = args[0]?.toLowerCase();
    await m.react('⚙️');
    try {
      if (invoked === 'abrir' || sub === 'open' || sub === 'abrir') {
        await bot.sock.groupSettingUpdate(m.chat, 'not_announcement');
        await m.reply(`> ${personality.emoji('🌳')} *Grupo abierto:* todos pueden enviar mensajes.`);
      } else if (invoked === 'cerrar' || sub === 'close' || sub === 'cerrar') {
        await bot.sock.groupSettingUpdate(m.chat, 'announcement');
        await m.reply(`> ${personality.emoji('🌳')} *Grupo cerrado:* solo administradores pueden enviar mensajes.`);
      } else if (sub === 'lock' || sub === 'bloquear') {
        await bot.sock.groupSettingUpdate(m.chat, 'locked');
        await m.reply(`> ${personality.emoji('🌳')} *Información restringida:* solo administradores pueden editar el grupo.`);
      } else if (sub === 'unlock' || sub === 'desbloquear') {
        await bot.sock.groupSettingUpdate(m.chat, 'unlocked');
        await m.reply(`> ${personality.emoji('🌳')} *Información libre:* todos pueden editar el grupo.`);
      } else {
        return m.reply(
          `> ${personality.emoji('🌳')} *Ajustes de grupo*\n` +
          `• *${prefix}abrir* / *${prefix}cerrar*\n` +
          `• *${prefix}grupo lock* / *${prefix}grupo unlock*`
        );
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
