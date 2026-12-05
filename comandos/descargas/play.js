const mb = bytes => `${(bytes / 1024 ** 2).toFixed(2)} MiB`;

export default {
  name: 'play',
  aliases: ['ytmp3', 'play'],
  description: 'Busca y descarga un video de YouTube en MP3',

  async execute(m, { personality, text, prefix }) {
    if (!text?.trim()) {
      return m.reply(
        `> ${personality.emoji('🌳')} Ingresa el nombre o enlace de YouTube.\nEjemplo: *${prefix}play* video de naturaleza`
      );
    }

    const yt = new YtAudio();

    try {
      await m.react('🕓');

      const id = yt.extractId(text);
      const info = id
        ? await yt.getInfo(id)
        : await yt.search(text);

      const { buffer, filename, quality } = await yt.download(info.url);

      const caption = [
        `${personality.emoji('🍙')} Título: *${info.title}*`,
        '',
        `\`Canal:\` ${info.author || 'Desconocido'}`,
        `\`Duración:\` ${info.duration || 'N/A'}`,
        `\`Vistas:\` ${info.views || 'N/A'}`,
        ...(info.published
          ? [`\`Publicado:\` ${info.published}`]
          : []),
        `\`Calidad:\` ${quality}`,
        `\`Tamaño:\` ${mb(buffer.length)}`,
        `\`Enlace:\` ${info.url}`,
      ].join('\n');

      const thumbnail = info.thumbnail ||
        `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`;

      try {
        await m.reply({
          image: { url: thumbnail },
          caption,
        });
      } catch {
        await m.reply({
          text: caption,
          linkPreview: false,
        });
      }

      await m.reply({
        audio: buffer,
        mimetype: 'audio/mpeg',
        fileName: filename,
        ptt: false,
      });

      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

class YtAudio {
  #api = 'https://fvch-un.onrender.com/audio';

  #idRe = /(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/|live\/))([a-zA-Z0-9_-]{11})/;

  #hdr = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'es-ES,es;q=0.9',
    Cookie: 'SOCS=CAI',
  };

  #fmtDate = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  #fmtNum = new Intl.NumberFormat('es-HN', {
    notation: 'compact',
    maximumFractionDigits: 1,
  });

  extractId(s = '') {
    const input = s.trim();

    if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
      return input;
    }

    return input.match(this.#idRe)?.[1] || null;
  }

  #json(html, marker) {
    const position = html.indexOf(marker);

    if (position < 0) return null;

    const start = html.indexOf('{', position);

    if (start < 0) return null;

    for (
      let i = start, d = 0, str = false, esc = false;
      i < html.length;
      i++
    ) {
      const c = html[i];

      if (esc) {
        esc = false;
        continue;
      }

      if (str && c === '\\') {
        esc = true;
        continue;
      }

      if (c === '"') {
        str = !str;
        continue;
      }

      if (str) continue;

      if (c === '{') {
        d++;
      } else if (c === '}' && --d === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }

    return null;
  }

  #dur(sec) {
    const t = Math.floor(Number(sec) || 0);

    if (!t) return 'En vivo';

    const [h, m, s] = [
      Math.floor(t / 3600),
      Math.floor((t % 3600) / 60),
      t % 60,
    ];

    const p = n => String(n).padStart(2, '0');

    return h
      ? `${h}:${p(m)}:${p(s)}`
      : `${m}:${p(s)}`;
  }

  #views(v) {
    const s = String(v ?? '').trim();

    if (!s) return 'N/A';

    return /^\d+$/.test(s)
      ? this.#fmtNum.format(Number(s)).replace(/[\u00a0\u202f]/g, ' ')
      : s;
  }

  #date(v) {
    const m = String(v ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);

    return m
      ? this.#fmtDate.format(
          new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
        )
      : (v || null);
  }

  #thumbnail(thumbnails, id) {
    const images = Array.isArray(thumbnails)
      ? thumbnails.filter(x => x?.url)
      : [];

    const best = images.sort(
      (a, b) => (b.width || 0) - (a.width || 0)
    )[0];

    return best?.url ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  }

  async search(query) {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es`,
      {
        headers: this.#hdr,
        signal: AbortSignal.timeout(30000),
      }
    );

    if (!res.ok) {
      throw new Error(`YouTube respondió ${res.status}`);
    }

    const data = this.#json(
      await res.text(),
      'ytInitialData ='
    );

    const sections =
      data?.contents
        ?.twoColumnSearchResultsRenderer
        ?.primaryContents
        ?.sectionListRenderer
        ?.contents || [];

    for (const sec of sections) {
      const v = sec?.itemSectionRenderer?.contents
        ?.find(i => i.videoRenderer?.videoId)
        ?.videoRenderer;

      if (!v) continue;

      return {
        id: v.videoId,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        title: v.title?.runs?.map(r => r.text).join('') || 'Sin título',
        author: v.ownerText?.runs?.[0]?.text || 'Desconocido',
        duration: v.lengthText?.simpleText || 'En vivo',
        views: this.#views(
          v.shortViewCountText?.simpleText ||
          v.viewCountText?.simpleText
        ),
        published: this.#date(
          v.publishedTimeText?.simpleText
        ),
        thumbnail: this.#thumbnail(
          v.thumbnail?.thumbnails,
          v.videoId
        ),
      };
    }

    throw new Error('No se encontraron resultados.');
  }

  async getInfo(id) {
    const url = `https://www.youtube.com/watch?v=${id}`;

    const info = {
      id,
      url,
      title: null,
      author: null,
      duration: null,
      views: null,
      published: null,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };

    try {
      const res = await fetch(`${url}&hl=es`, {
        headers: this.#hdr,
        signal: AbortSignal.timeout(30000),
      });

      if (res.ok) {
        const html = await res.text();

        const p = this.#json(
          html,
          'ytInitialPlayerResponse ='
        );

        const d = p?.videoDetails;

        const c = this.#json(html, 'ytInitialData =')
          ?.contents
          ?.twoColumnWatchNextResults
          ?.results
          ?.results
          ?.contents || [];

        const pri = c.find(
          x => x.videoPrimaryInfoRenderer
        )?.videoPrimaryInfoRenderer;

        const sec = c.find(
          x => x.videoSecondaryInfoRenderer
        )?.videoSecondaryInfoRenderer;

        const vc = pri?.viewCount?.videoViewCountRenderer;

        info.title =
          d?.title ||
          pri?.title?.runs?.map(r => r.text).join('') ||
          null;

        info.author =
          d?.author ||
          sec?.owner?.videoOwnerRenderer?.title?.runs?.[0]?.text ||
          null;

        info.duration = d?.lengthSeconds
          ? this.#dur(d.lengthSeconds)
          : null;

        info.views = this.#views(
          d?.viewCount ??
          vc?.originalViewCount ??
          vc?.shortViewCount?.simpleText ??
          vc?.viewCount?.simpleText
        );

        info.published = this.#date(
          p?.microformat?.playerMicroformatRenderer?.publishDate ??
          pri?.dateText?.simpleText
        );

        info.thumbnail = this.#thumbnail(
          d?.thumbnail?.thumbnails,
          id
        );
      }
    } catch {}

    if (!info.duration) {
      try {
        const sh = await fetch(
          `https://www.youtube.com/shorts/${id}?hl=es`,
          {
            headers: this.#hdr,
            signal: AbortSignal.timeout(15000),
          }
        );

        const ms = sh.ok
          ? (await sh.text()).match(
              /"approxDurationMs":"(\d+)"/
            )?.[1]
          : null;

        if (ms) {
          info.duration = this.#dur(
            Math.round(+ms / 1000)
          );
        }
      } catch {}
    }

    if (!info.title) {
      const o = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
        {
          signal: AbortSignal.timeout(15000),
        }
      )
        .then(r => r.ok ? r.json() : {})
        .catch(() => ({}));

      info.title = o.title || 'Sin título';

      info.author =
        info.author ||
        o.author_name ||
        'Desconocido';

      if (o.thumbnail_url) {
        info.thumbnail = o.thumbnail_url;
      }
    }

    return info;
  }

  async download(videoUrl, onProgress = async () => {}) {
    const q = '128kbps';

    await onProgress({
      type: 'request',
      quality: q,
    });

    const res = await fetch(
      `${this.#api}?url=${encodeURIComponent(videoUrl)}&quality=${q}`,
      {
        signal: AbortSignal.timeout(180000),
      }
    );

    if (!res.ok) {
      throw new Error(
        `API de audio respondió ${res.status}`
      );
    }

    const data = await res.json();

    if (!data?.status || !data?.media?.url) {
      throw new Error('No se pudo obtener el audio.');
    }

    const quality = data.media.quality || q;

    await onProgress({
      type: 'ready',
      quality,
    });

    const file = await fetch(data.media.url, {
      signal: AbortSignal.timeout(300000),
    });

    if (!file.ok || !file.body) {
      throw new Error(
        `Error al descargar el MP3 (${file.status})`
      );
    }

    const encoding = file.headers.get('content-encoding');
    const length = Number(file.headers.get('content-length'));

    const total =
      (!encoding || encoding === 'identity') &&
      Number.isSafeInteger(length) &&
      length > 0
        ? length
        : null;

    const chunks = [];

    let received = 0;
    let lastUpdate = Date.now();
    let lastBytes = 0;

    await onProgress({
      type: 'progress',
      received,
      total,
      speed: 0,
    });

    for await (const chunk of file.body) {
      chunks.push(Buffer.from(chunk));
      received += chunk.byteLength;

      const now = Date.now();

      if (now - lastUpdate >= 2000) {
        const speed =
          (received - lastBytes) * 1000 /
          (now - lastUpdate);

        await onProgress({
          type: 'progress',
          received,
          total,
          speed,
        });

        lastUpdate = now;
        lastBytes = received;
      }
    }

    if (!received) {
      throw new Error('El MP3 recibido está vacío.');
    }

    if (total && received !== total) {
      throw new Error('El MP3 recibido está incompleto.');
    }

    const buffer = Buffer.concat(chunks, received);

    await onProgress({
      type: 'done',
      received,
      total,
    });

    return {
      buffer,
      filename: data.media.filename ||
        `${data.id || 'audio'}.mp3`,
      quality,
    };
  }
}