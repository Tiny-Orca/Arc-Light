export default {
  name: 'antilink',
  aliases: ['antilinks'],
  description: 'Configura el Anti-Link en el grupo (--base o --all).',
  group: true,
  admin: true,
  async execute(m, { personality, db, args, prefix }) {
    const flag = args[0]?.toLowerCase();
    const opt = args[1]?.toLowerCase();
    const group = db.getGroup(m.chat);
    const divider = personality.menu?.divider;
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('✨');

    if ((flag === '--base' || flag === '--all') && (opt === 'on' || opt === 'off')) {
      const mode = flag === '--all' ? 'all' : 'base';
      const next = opt === 'on' ? mode : (group.antilink === mode || opt === 'off' ? false : group.antilink);
      db.updateGroup(m.chat, { antilink: next });
      await m.react('✅');
      const label = mode === 'all' ? 'todo tipo de enlaces' : 'enlaces de WhatsApp';
      return m.reply(
        `${e1} *Anti-Link* \`--${mode}\` *${opt === 'on' ? 'activado' : 'desactivado'}* ${e3}\n` +
        `> ${e2} _Bloqueo de ${label}._`
      );
    }

    const current = group.antilink === 'all'
      ? 'Activado (--all)'
      : group.antilink === 'base'
        ? 'Activado (--base)'
        : 'Desactivado';

    return m.reply([
      divider,
      `${e1} *Configuración de Anti-Link* ${e3}`,
      `> ${e2} *Estado:* \`${current}\``,
      `• *${prefix}antilink --base on/off* — _Solo grupos/canales de WhatsApp_`,
      `• *${prefix}antilink --all on/off* — _Bloquea cualquier enlace_`,
      divider,
    ].filter(Boolean).join('\n'));
  },
};
