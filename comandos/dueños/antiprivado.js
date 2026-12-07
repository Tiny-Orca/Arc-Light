export default {
  name: 'antiprivado',
  aliases: ['antipriv', 'antipv'],
  description: 'Activa o desactiva el modo anti-privado (ignora mensajes privados de usuarios).',
  owner: true,
  async execute(m, { args, db, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const divider = personality.menu?.divider;

    const opt = (args[0] || '').toLowerCase();
    const current = Boolean(db.getBotSettings()?.antiprivado);

    if (['on', 'activar', 'enable', '1'].includes(opt)) {
      if (current) {
        return m.reply(`> ${e2} El *Anti-Privado* ya está activado.`);
      }
      db.updateBotSettings({ antiprivado: true });
      await m.react('✅');
      return m.reply(
        `${e1} *Anti-Privado activado* ${e3}\n` 
      );
    }

    if (['off', 'desactivar', 'disable', '0'].includes(opt)) {
      if (!current) {
        return m.reply(`> ${e2} El *Anti-Privado* ya está desactivado.`);
      }
      db.updateBotSettings({ antiprivado: false });
      await m.react('✅');
      return m.reply(
        `${e1} *Anti-Privado desactivado* ${e3}\n`
      );
    }

    const estado = current ? 'Activado' : 'Desactivado';
    return m.reply([
      divider,
      `${e1} *Configuración de Anti-Privado* ${e3}`,
      `> ${e2} *Estado:* \`${estado}\``,
      `• *${prefix}antiprivado on*`,
      `• *${prefix}antiprivado off*`,
      divider,
    ].filter(Boolean).join('\n'));
  },
};
