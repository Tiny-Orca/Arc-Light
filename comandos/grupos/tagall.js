export default {
  name: 'todos',
  aliases: ['invocar', 'tagall'],
  description: 'Menciona a todos los miembros del grupo.',
  group: true,
  admin: true,
  async execute(m, { personality, utils, text }) {
    const participants = m.groupMetadata?.participants || [];
    if (!participants.length) {
      return m.reply(`> ${personality.emoji('🌳')} No se encontraron participantes en este grupo.`);
    }
    await m.react('📢');
    const msg = (text || '').trim() || 'Atención a todos los miembros.';
    const mentions = [...new Set(participants.map(p => utils.normalizeJid(p.id || p.lid || p.phoneNumber)).filter(Boolean))];
    const lines = mentions.map(jid => `▸ @${jid.split('@')[0]}`).join('\n');
    const body = `${personality.emoji('🍙')} *INVOCACIÓN GENERAL*\n> *Mensaje:* ${msg}\n> *Miembros:* ${mentions.length}\n\n${lines}`;
    await m.reply({ text: body, mentions });
    await m.react('✅');
  },
};
