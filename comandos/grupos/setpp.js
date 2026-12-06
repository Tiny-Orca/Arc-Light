export default {
  name: 'setpp',
  aliases: ['setpf', 'setfoto'],
  description: 'Actualiza la foto de perfil del bot o del grupo.',
  async execute(m, { personality, bot, args, prefix }) {
    const source = m.type === 'imageMessage' ? m : (m.quoted?.type === 'imageMessage' ? m.quoted : null);
    if (!source) {
      return m.reply(`> ${personality.emoji('🌳')} Envía o responde a una imagen.\nUso: *${prefix}setpp bot* o *${prefix}setpp grupo*`);
    }
    const arg = (args[0] || '').toLowerCase();
    const isBot = arg === 'bot' || arg === 'b' || (!arg && !m.isGroup);
    const isGroup = arg === 'grupo' || arg === 'g' || arg === 'group' || (!arg && m.isGroup);
    if (isBot) {
      if (!m.isOwner) return m.reply(`> ${personality.emoji('🌳')} Solo el dueño puede cambiar la foto del bot.`);
    } else if (isGroup) {
      if (!m.isGroup) return m.reply(`> ${personality.emoji('🌳')} Este subcomando solo funciona en grupos.`);
      if (!m.isAdmin) return m.reply(`> ${personality.emoji('🌳')} Necesitas ser administrador del grupo.`);
    } else {
      return m.reply(`> ${personality.emoji('🌳')} Uso: *${prefix}setpp bot* o *${prefix}setpp grupo*`);
    }
    await m.react('🕓');
    try {
      const buffer = await source.download();
      if (!buffer?.length) throw new Error('No se pudo descargar la imagen.');
      const target = isBot ? bot.sock.user?.id : m.chat;
      await bot.sock.updateProfilePicture(target, buffer);
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
