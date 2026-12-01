export default {
  name: 'play2',
  aliases: ['ytmp4', 'video'],
  description: 'Busca y descarga un video de YouTube en MP4',
  async execute(m, { personality, text, prefix }) {
    if (!text) return m.reply(`> ${personality.emoji('🌳')} Ingresa el nombre o enlace de YouTube.\nEjemplo: *${prefix}play2* billie jean`);
    await m.react('🕓');
    const yt = new YtVideo();
    try {
      const id = yt.extractId(text);
      const videoPromise = id ? yt.download(`https://www.youtube.com/watch?v=${id}`) : null;
      const info = id ? await yt.getInfo(id) : await yt.search(text);
      const pending = videoPromise || yt.download(info.url);
      const pub = info.published ? `\n\`Publicado:\` ${info.published}` : '';
      const caption = `${personality.emoji('🍙')} Título: *${info.title}*\n\`Canal:\` ${info.author}\n\`Duración:\` ${info.duration || 'N/A'}\n\`Vistas:\` ${info.views || 'N/A'}${pub}\n\`Enlace:\` ${info.url}`;
      await m.reply({ image: { url: info.thumbnail }, caption });
      const { buffer, filename, quality } = await pending;
      await m.reply({ video: buffer, mimetype: 'video/mp4', fileName: filename, caption: `\`Descargado en ${quality}\`` });
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

class YtVideo {
  #api = 'https://fvch-un.onrender.com/video';
  #qualities = ['720p', '480p', '360p'];
  #idRe = /(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/))([a-zA-Z0-9_-]{11})/;
  #hdr = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9', Cookie: 'SOCS=CAI' };
  #fmtDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  #fmtNum = new Intl.NumberFormat('es-HN', { notation: 'compact', maximumFractionDigits: 1 });

  extractId(s = '') {
    return s.trim().match(this.#idRe)?.[1] || null;
  }

  #json(html, marker) {
    const start = html.indexOf('{', html.indexOf(marker));
    if (start < 0 || !html.includes(marker)) return null;
    for (let i = start, d = 0, str = false, esc = false; i < html.length; i++) {
      const c = html[i];
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === '"') { str = !str; continue; }
      if (str) continue;
      if (c === '{') d++;
      else if (c === '}' && --d === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; } }
    }
    return null;
  }

  #dur(sec) {
    const t = Number(sec) || 0;
    if (!t) return 'En vivo';
    const [h, m, s] = [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60];
    const p = n => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
  }

  #views(v) {
    const s = String(v ?? '').trim();
    if (!s) return 'N/A';
    return /^\d+$/.test(s) ? this.#fmtNum.format(Number(s)).replace(/[\u00a0\u202f]/g, ' ') : s;
  }

  #date(v) {
    const m = String(v ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? this.#fmtDate.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))) : (v || null);
  }

  async #thumb(id) {
    const max = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
    try { if ((await fetch(max, { method: 'HEAD' })).ok) return max; } catch {}
    return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  }

  async search(query) {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es`, { headers: this.#hdr });
    if (!res.ok) throw new Error(`YouTube respondió ${res.status}`);
    const data = this.#json(await res.text(), 'ytInitialData =');
    const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    for (const sec of sections) {
      const v = sec?.itemSectionRenderer?.contents?.find(i => i.videoRenderer?.videoId)?.videoRenderer;
      if (!v) continue;
      return {
        id: v.videoId,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        title: v.title?.runs?.map(r => r.text).join('') || 'Sin título',
        author: v.ownerText?.runs?.[0]?.text || 'Desconocido',
        duration: v.lengthText?.simpleText || 'En vivo',
        views: this.#views(v.shortViewCountText?.simpleText || v.viewCountText?.simpleText),
        published: this.#date(v.publishedTimeText?.simpleText),
        thumbnail: await this.#thumb(v.videoId),
      };
    }
    throw new Error('No se encontraron resultados.');
  }

  async getInfo(id) {
    const url = `https://www.youtube.com/watch?v=${id}`;
    const info = { id, url, title: null, author: null, duration: null, views: null, published: null };
    try {
      const res = await fetch(`${url}&hl=es`, { headers: this.#hdr });
      if (res.ok) {
        const html = await res.text();
        const p = this.#json(html, 'ytInitialPlayerResponse =');
        const d = p?.videoDetails;
        const c = this.#json(html, 'ytInitialData =')?.contents?.twoColumnWatchNextResults?.results?.results?.contents || [];
        const pri = c.find(x => x.videoPrimaryInfoRenderer)?.videoPrimaryInfoRenderer;
        const sec = c.find(x => x.videoSecondaryInfoRenderer)?.videoSecondaryInfoRenderer;
        const vc = pri?.viewCount?.videoViewCountRenderer;
        info.title = d?.title || pri?.title?.runs?.map(r => r.text).join('') || null;
        info.author = d?.author || sec?.owner?.videoOwnerRenderer?.title?.runs?.[0]?.text || null;
        info.duration = d?.lengthSeconds ? this.#dur(d.lengthSeconds) : null;
        info.views = this.#views(d?.viewCount ?? vc?.originalViewCount ?? vc?.shortViewCount?.simpleText ?? vc?.viewCount?.simpleText);
        info.published = this.#date(p?.microformat?.playerMicroformatRenderer?.publishDate ?? pri?.dateText?.simpleText);
      }
    } catch {}
    if (!info.duration) {
      try {
        const sh = await fetch(`https://www.youtube.com/shorts/${id}?hl=es`, { headers: this.#hdr });
        const ms = sh.ok ? (await sh.text()).match(/"approxDurationMs":"(\d+)"/)?.[1] : null;
        if (ms) info.duration = this.#dur(Math.round(+ms / 1000));
      } catch {}
    }
    if (!info.title) {
      const o = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
      info.title = o.title || 'Sin título';
      info.author = info.author || o.author_name || 'Desconocido';
    }
    info.thumbnail = await this.#thumb(id);
    return info;
  }

  async download(videoUrl) {
    const q = this.#qualities[Math.floor(Math.random() * this.#qualities.length)];
    const res = await fetch(`${this.#api}?url=${encodeURIComponent(videoUrl)}&quality=${q}`);
    if (!res.ok) throw new Error(`API de video respondió ${res.status}`);
    const data = await res.json();
    if (!data?.status || !data?.media?.url) throw new Error('No se pudo obtener el video.');
    const file = await fetch(data.media.url);
    if (!file.ok) throw new Error(`Error al descargar el MP4 (${file.status})`);
    return { buffer: Buffer.from(await file.arrayBuffer()), filename: data.media.filename || `${data.id || 'video'}.mp4`, quality: data.media.quality || q };
  }
}
