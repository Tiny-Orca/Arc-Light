export default {
  name: 'antistatus',
  aliases: ['antiestados', 'antistatuses'],
  description: 'Activa o desactiva la detección de menciones de estados en el grupo.',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    const divider = personality.menu?.divider;
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('✨');

    if (opt === 'on' || opt === 'off') {
      const antistatus = opt === 'on';
      db.updateGroup(m.chat, { antistatus });
      await m.react('✅');
      return m.reply(
        `${e1} *Anti-Status* \`${antistatus ? 'activado' : 'desactivado'}\` ${e3}\n` +
        `> ${e2} _${antistatus ? 'Las menciones de estado serán eliminadas.' : 'Ya no se bloquearán menciones de estado.'}_`
      );
    }

    const group = db.getGroup(m.chat);
    return m.reply([
      divider,
      `${e1} *Configuración de Anti-Status* ${e3}`,
      `> ${e2} *Estado:* \`${group.antistatus ? 'Activado' : 'Desactivado'}\``,
      `• *${prefix}antistatus on* — _Activar protección_`,
      `• *${prefix}antistatus off* — _Desactivar protección_`,
      divider,
    ].filter(Boolean).join('\n'));
  },
};
