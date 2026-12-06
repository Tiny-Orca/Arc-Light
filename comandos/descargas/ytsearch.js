export default {
  name: 'ytsearch',
  aliases: ['yts', 'ytbuscar'],
  description: 'Busca videos en YouTube.',
  async execute(m, { personality, text, prefix }) {
    const q = (text || '').trim();
    if (!q) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa un término de búsqueda.\nEjemplo: *${prefix}yts* lofi`);
    }
    await m.react('🕓');
    try {
      const res = await api('/yt', { q });
      if (!res.ok) throw new Error(`La API respondió ${res.status}`);
      const data = await res.json();
      const videos = (data?.results?.videos || []).slice(0, 10);
      if (!data?.status || !videos.length) throw new Error(`No se encontraron resultados para: "${q}"`);
      const list = videos.map((v, i) => {
        const meta = [v.channel, v.duration, v.views].filter(Boolean).join(' · ');
        return `*${i + 1}.* ${v.title || 'Sin título'}${meta ? `\n> ${meta}` : ''}\n> ${v.url}`;
      }).join('\n\n');
      const caption = `${personality.emoji('🍙')} *Resultados de YouTube:* ${q}\n\n${list}`;
      const thumb = videos[0].thumbnail || `https://i.ytimg.com/vi/${videos[0].id}/hqdefault.jpg`;
      try {
        await m.reply({ image: { url: thumb }, caption });
      } catch {
        await m.reply({ text: caption, linkPreview: false });
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
