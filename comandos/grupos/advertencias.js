export default {
  name: 'advertencias',
  aliases: ['warns', 'adv'],
  description: 'Activa o desactiva el modo advertencias (3 advertencias antes de expulsar).',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    if (opt === 'on' || opt === 'off') {
      const advertencias = opt === 'on';
      db.updateGroup(m.chat, { advertencias });
      await m.react('✅');
      return m.reply(
        `${personality.emoji('🌳')} Advertencias ${advertencias ? 'activadas' : 'desactivadas'} en este grupo. ` +
        (advertencias
          ? 'Al superar las 3 advertencias el usuario será eliminado.'
          : 'Los infractores serán eliminados inmediatamente.')
      );
    }

    if (opt === 'reset') {
      const target = m.mentionedJid[0] || m.quoted?.sender;
      if (!target) {
        return m.reply(`${personality.emoji('🌳')} Menciona o cita al usuario para reiniciar sus advertencias.`);
      }
      const group = db.getGroup(m.chat);
      const warnings = { ...(group.warnings || {}) };
      delete warnings[target];
      db.updateGroup(m.chat, { warnings });
      await m.react('✅');
      return m.reply({
        text: `${personality.emoji('🌳')} Advertencias reiniciadas para @${target.split('@')[0]}.`,
        mentions: [target],
      });
    }

    const group = db.getGroup(m.chat);
    return m.reply(
      `${personality.emoji('🌳')} Advertencias: ${group.advertencias ? 'Activadas (máx. 3)' : 'Desactivadas'}. ` +
      `Usa ${prefix}advertencias on, ${prefix}advertencias off o ${prefix}advertencias reset @usuario.`
    );
  },
};
