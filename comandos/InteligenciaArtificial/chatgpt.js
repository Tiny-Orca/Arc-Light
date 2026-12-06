export default {
  name: 'chatgpt',
  aliases: ['gpt', 'ia'],
  description: 'Conversa con ChatGPT.',
  async execute(m, { personality, text, prefix }) {
    const prompt = (text || m.quoted?.body || '').trim();
    if (!prompt) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa una pregunta o mensaje.\nEjemplo: *${prefix}chatgpt* hola`);
    }
    await m.react('🕓');
    try {
      const res = await fetch(`https://stillgrove.onrender.com/chatgpt?q=${encodeURIComponent(prompt)}`, {
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`La API respondió ${res.status}`);
      const data = await res.json();
      if (!data?.text) throw new Error('No se recibió respuesta de ChatGPT.');
      await m.reply(data.text.trim());
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
