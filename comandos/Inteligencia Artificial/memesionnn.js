export default {
  async onMessage(m, { sock, personality }) {
    if (m.key?.fromMe || !m.isGroup) return;

    const normalize = jid =>
      jid?.replace(/:\d+@/, '@');

    const botIds = [
      sock.user?.id,
      sock.user?.lid
    ].filter(Boolean).map(normalize);

    const mentions = m.mentionedJid || m.mentionedJids || [];

    if (!mentions.some(jid => botIds.includes(normalize(jid)))) return;

    const prompt = (m.body || '')
      .replace(/@\d+/g, '')
      .trim() || m.quoted?.body?.trim();

    if (!prompt) {
      return m.reply(
        `> ${personality.emoji('🌳')} ¿En qué puedo ayudarte?`
      );
    }

    await m.react('🕓');

    try {
      const res = await api('/chatgpt', { q: prompt });

      if (!res.ok) {
        throw new Error(`La API respondió ${res.status}`);
      }

      const data = await res.json();

      if (!data?.text?.trim()) {
        throw new Error('No se recibió respuesta de ChatGPT.');
      }

      await m.reply(data.text.trim());
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
