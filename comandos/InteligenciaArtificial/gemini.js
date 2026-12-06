export default {
  name: 'gemini',
  aliases: ['gem', 'bard'],
  description: 'Conversa con Google Gemini.',
  async execute(m, { personality, text, prefix }) {
    const prompt = (text || m.quoted?.body || '').trim();
    if (!prompt) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa una pregunta o mensaje.\nEjemplo: *${prefix}gemini* hola`);
    }
    await m.react('🕓');
    try {
      const res = await fetch(`https://stillgrove.onrender.com/gemini?q=${encodeURIComponent(prompt)}`, {
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`La API respondió ${res.status}`);
      const data = await res.json();
      if (!data?.text) throw new Error('No se recibió respuesta de Gemini.');
      await m.reply(data.text.trim());
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
