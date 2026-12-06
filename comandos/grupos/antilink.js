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

    if ((flag === '--base' || flag === '--all') && (opt === 'on' || opt === 'off')) {
      const mode = flag === '--all' ? 'all' : 'base';
      const next = opt === 'on' ? mode : (group.antilink === mode || opt === 'off' ? false : group.antilink);
      db.updateGroup(m.chat, { antilink: next });
      await m.react('✅');
      const label = mode === 'all' ? 'todo tipo de enlaces (--all)' : 'enlaces de WhatsApp (--base)';
      return m.reply(`${personality.emoji('🌳')} Anti-Link (${label}) ${opt === 'on' ? 'activado' : 'desactivado'} en este grupo.`);
    }

    const current = group.antilink === 'all'
      ? 'Activado (--all)'
      : group.antilink === 'base'
        ? 'Activado (--base)'
        : 'Desactivado';

    return m.reply(
      `${personality.emoji('🌳')} Anti-Link: ${current}. ` +
      `Usa ${prefix}antilink --base on/off (solo grupos/canales de WhatsApp) o ${prefix}antilink --all on/off (cualquier enlace).`
    );
  },
};
