export default {
  name: 'text2img',
  aliases: ['txt2img', 'imgia', 'imagine'],
  description: 'Genera imágenes con IA a partir de texto.',
  async execute(m, { personality, text, prefix }) {
    const prompt = (text || '').trim();
    if (!prompt) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa una descripción para generar la imagen.\nEjemplo: *${prefix}text2img* un gato espacial`);
    }
    await m.react('🕓');
    try {
      const res = await fetch(`https://stillgrove.onrender.com/txt2img?text=${encodeURIComponent(prompt)}`, {
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`La API respondió ${res.status}`);
      const data = await res.json();
      if (!data?.buffer) throw new Error('No se recibió ninguna imagen.');
      const image = Buffer.from(data.buffer, 'base64');
      if (!image.length) throw new Error('La imagen recibida está vacía.');
      await m.reply({
        image,
        caption: `${personality.emoji('🍙')} *Prompt:* ${prompt}`,
      });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
