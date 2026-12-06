const sendAlbum = async (sock, jid, items, quoted) => {
  const parent = await sock.sendMessage(jid, {
    album: { expectedImageCount: items.length, expectedVideoCount: 0 },
  }, { quoted });
  for (const item of items) {
    await sock.sendMessage(jid, { ...item, albumParentKey: parent.key });
  }
};

export default {
  name: 'pinterest',
  aliases: ['pin', 'pinsearch'],
  description: 'Busca imágenes en Pinterest.',
  async execute(m, { personality, bot, text, prefix }) {
    const q = (text || '').trim();
    if (!q) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un término de búsqueda.\nEjemplo: *${prefix}pin* gatos`);
    }
    await m.react('🕓');
    try {
      const res = await api('/pin', { q });
      if (!res.ok) throw new Error(`La API respondió ${res.status}`);
      const data = await res.json();
      const images = (data?.results || []).filter(r => r.descarga && (!r.tipo || r.tipo === 'imagen'));
      if (!data?.status || !images.length) throw new Error(`No se encontraron imágenes para: "${q}"`);
      const caption = `${personality.emoji('🍙')} *Pinterest:* ${q}`;
      if (images.length > 1) {
        const items = images.slice(0, 10).map((r, i) => ({
          image: { url: r.descarga },
          ...(i === 0 && { caption }),
        }));
        await sendAlbum(bot.sock, m.chat, items, m.raw);
      } else {
        await m.reply({ image: { url: images[0].descarga }, caption });
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
