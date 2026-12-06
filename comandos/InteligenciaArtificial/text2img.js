const fmt = ms => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

export default {
  name: 'imgia',
  aliases: ['imagine'],
  description: 'Genera imágenes con IA a partir de texto.',
  async execute(m, { personality, text, prefix }) {
    const prompt = (text || '').trim();
    if (!prompt) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa una descripción para generar la imagen.\nEjemplo: *${prefix}imgia* un gato espacial`);
    }
    await m.react('🕓');
    const start = performance.now();
    try {
      const res = await fetch(`https://stillgrove.onrender.com/txt2img?text=${encodeURIComponent(prompt)}`, {
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`La API respondió ${res.status}`);
      const data = await res.json();
      if (!data?.buffer) throw new Error('No se recibió ninguna imagen.');
      const image = Buffer.from(data.buffer, 'base64');
      if (!image.length) throw new Error('La imagen recibida está vacía.');
      const ms = Math.round(performance.now() - start);
      await m.reply({
        image,
        caption: `Generada en ${ms}ms (${fmt(ms)})`,
      });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
