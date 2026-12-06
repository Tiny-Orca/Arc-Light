import { personalityIds, resolvePersonality } from '../../libreria/personalidades.js';

export default {
  name: 'adapter',
  group: true,
  description: 'Consulta o cambia la personalidad de este grupo',
  async execute(m, { args, prefix, db, personality }) {
    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply('Solo los administradores del grupo y los dueños del bot pueden usar este comando.');
    }

    const input = args.join(' ').toLowerCase();
    if (!input || input === 'list' || input === 'lista') {
      const available = personalityIds.map(id => `• ${id} — ${resolvePersonality(id).name}`).join('\n');
      return m.reply(`*Personalidad actual:* ${personality.name}\n\n${available}\n\nUso: ${prefix}adapter marin\nRestaurar: ${prefix}adapter default`);
    }

    const id = input === 'reset' ? 'default' : input;
    if (!personalityIds.includes(id)) {
      return m.reply(`Personalidad desconocida. Usa ${prefix}adapter lista para ver las opciones.`);
    }

    db.updateGroup(m.chat, { personality: id });
    const reply = await m.reply(`Personalidad de este grupo: *${resolvePersonality(id).name}*.`);
    await m.react('✅').catch(() => {});
    return reply;
  },
};
