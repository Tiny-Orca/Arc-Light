export default {
  name: 'advertencias',
  aliases: ['warns', 'adv'],
  description: 'Activa o desactiva el modo advertencias (3 advertencias antes de expulsar).',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    const divider = personality.menu?.divider;
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('✨');

    if (opt === 'on' || opt === 'off') {
      const advertencias = opt === 'on';
      db.updateGroup(m.chat, { advertencias });
      await m.react('✅');
      return m.reply(
        `${e1} *Advertencias ${advertencias ? 'activadas' : 'desactivadas'}* ${e3}\n` +
        (advertencias
          ? `> ${e2} Al superar las *3* advertencias el usuario será eliminado.`
          : `> ${e2} Los infractores serán eliminados inmediatamente.`)
      );
    }

    if (opt === 'reset') {
      const target = m.mentionedJid[0] || m.quoted?.sender;
      if (!target) {
        return m.reply(`> ${e2} Menciona o cita al usuario para reiniciar sus advertencias.`);
      }
      const group = db.getGroup(m.chat);
      const warnings = { ...(group.warnings || {}) };
      delete warnings[target];
      db.updateGroup(m.chat, { warnings });
      await m.react('✅');
      return m.reply({
        text: `${e2} Advertencias reiniciadas para @${target.split('@')[0]} ${e3}`,
        mentions: [target],
      });
    }

    const group = db.getGroup(m.chat);
    return m.reply([
      divider,
      `${e1} *Sistema de Advertencias* ${e3}`,
      `> ${e2} *Estado:* ${group.advertencias ? 'Activadas (máx. 3)' : 'Desactivadas'}`,
      `• *${prefix}advertencias on* — Activar advertencias`,
      `• *${prefix}advertencias off* — Expulsión directa`,
      `• *${prefix}advertencias reset @user* — Limpiar advertencias`,
      divider,
    ].filter(Boolean).join('\n'));
  },
};
