import { randomBytes, randomUUID } from 'crypto';

const section = primitive => ({
  __typename: 'GenAIUnifiedResponseSection',
  view_model: { __typename: 'GenAISingleLayoutViewModel', primitive },
});

const mb = bytes => `${(bytes / 1024 ** 2).toFixed(2)} MiB`;

class LiveSteps {
  constructor(sock, chat) {
    this.sock = sock;
    this.chat = chat;
    this.responseId = `play2-${randomUUID()}`;
    this.messageId = `3EB0${randomBytes(9).toString('hex').toUpperCase()}`;
    this.entries = [];
    this.sent = false;
    this.disabled = false;
    this.lastEditAt = 0;
  }

  async update(id, header, body, title = header, inProgress = true, { force = false, next = null } = {}) {
    const upsert = item => {
      const i = this.entries.findIndex(x => x.id === item.id);
      if (i < 0) this.entries.push(item);
      else this.entries[i] = item;
    };
    upsert({ id, header, body });
    if (next) upsert(next);
    if (this.disabled) return;
    if (this.sent && inProgress && !force && Date.now() - this.lastEditAt < 3000) return;

    const data = Buffer.from(JSON.stringify({
      __typename: 'GenAIUnifiedResponse',
      response_id: this.responseId,
      sections: [
        section({ __typename: 'GenAIMarkdownTextUXPrimitive', text: '' }),
        section({ __typename: 'GenAIBotProgressStatusPrimitive', title, is_in_progress: inProgress, icon: 'THINKING' }),
      ],
      embedded_screens: [{
        __typename: 'FOAUnifiedResponseEmbeddedScreen',
        title: 'Proceso de descarga',
        content: [{
          __typename: 'FOAEmbeddedScreenContentTabbed',
          tabs: [{
            __typename: 'FOAUnifiedResponseTab',
            id: 'steps',
            tab_header: 'Steps',
            sections: [],
            step_entries: this.entries.map(({ header, body }) => ({ __typename: 'GenAIStepThoughtEntry', header, body })),
          }],
        }],
      }],
    }));

    const content = {
      richResponseMessage: {
        messageType: 1,
        unifiedResponse: { data },
        contextInfo: {
          forwardingScore: 3,
          isForwarded: true,
          forwardedAiBotMessageInfo: { botJid: '259786046210223@bot' },
          forwardOrigin: 4,
          botMessageSharingInfo: { botEntryPointOrigin: 1, forwardScore: 4 },
        },
      },
      messageContextInfo: {
        botMetadata: {
          progressIndicatorMetadata: {
            progressDescription: title,
            stepsMetadata: this.entries.map(({ header, body }, index) => ({
              statusTitle: header,
              statusBody: body,
              status: inProgress && index === this.entries.length - 1 ? 2 : 3,
            })),
          },
        },
      },
    };

    try {
      if (!this.sent) {
        await this.sock.relayMessage(this.chat, { botForwardedMessage: { message: content } }, { messageId: this.messageId });
        this.sent = true;
      } else {
        await this.sock.relayMessage(this.chat, {
          botForwardedMessage: {
            message: {
              protocolMessage: {
                key: { remoteJid: this.chat, fromMe: true, id: this.messageId },
                type: 14,
                editedMessage: content,
                timestampMs: Date.now(),
              },
            },
          },
        }, { additionalAttributes: { edit: '1' } });
      }
      this.lastEditAt = Date.now();
    } catch (error) {
      this.disabled = true;
      console.warn('[play2] No se pudo actualizar Steps:', error.message);
    }
  }
}

export default {
  name: 'play2',
  aliases: ['ytmp4', 'video'],
  description: 'Busca y descarga un video de YouTube en MP4',
  async execute(m, { personality, bot, text, prefix }) {
    if (!text?.trim()) return m.reply(`> ${personality.emoji('ðŸŒ³')} Ingresa el nombre o enlace de YouTube.\nEjemplo: *${prefix}play2* video de naturaleza`);
    const progress = new LiveSteps(bot.sock, m.chat);
    const yt = new YtVideo();
    const started = Date.now();
    try {
      await m.react('ðŸ•“');
      const id = yt.extractId(text);
      await progress.update('search', id ? 'Resolviendo enlace' : 'Buscando video', id ? 'Consultando informaciÃ³n del enlace de YouTube.' : `BÃºsqueda: ${text}`, 'Buscando videoâ€¦');
      const info = id ? await yt.getInfo(id) : await yt.search(text);
      await progress.update('search', 'Video encontrado correctamente', `${info.title}\n${info.author || 'Desconocido'} Â· ${info.duration || 'N/A'}`, 'Video encontrado Â· Preparando MP4â€¦', true, {
        force: true,
        next: { id: 'api', header: 'Preparando MP4', body: 'Solicitando archivo al servidor.' },
      });
      const pub = info.published ? `\n\`Publicado:\` ${info.published}` : '';
      const caption = `${personality.emoji('ðŸ™')} TÃ­tulo: *${info.title}*\n\`Canal:\` ${info.author || 'Desconocido'}\n\`DuraciÃ³n:\` ${info.duration || 'N/A'}\n\`Vistas:\` ${info.views || 'N/A'}${pub}\n\`Enlace:\` ${info.url}`;
      const { buffer, filename, quality } = await yt.download(info.url, async event => {
        if (event.type === 'request') {
          await progress.update('api', 'Preparando MP4', `Solicitando ${event.quality} al servidor.`, 'Preparando MP4â€¦');
        } else if (event.type === 'ready') {
          await progress.update('api', 'MP4 disponible', `Calidad: ${event.quality}.`, 'Iniciando descargaâ€¦', true, {
            next: { id: 'download', header: 'Descargando archivo', body: 'Esperando datos del servidor.' },
          });
        } else if (event.type === 'progress') {
          const amount = event.total ? `${mb(event.received)} de ${mb(event.total)}` : `${mb(event.received)} recibidos`;
          const percent = event.total ? Math.min(99, Math.floor(event.received / event.total * 100)) : null;
          const title = percent === null ? `Descargando Â· ${mb(event.received)}` : `Descargando video Â· ${percent}%`;
          await progress.update('download', 'Descargando archivo', `${amount}${event.speed ? ` Â· ${mb(event.speed)}/s` : ''}`, title);
        } else if (event.type === 'done') {
          await progress.update('download', 'Descarga completada', `${mb(event.received)} Â· 100%`, 'Enviando video a WhatsAppâ€¦', true, {
            next: { id: 'send', header: 'Enviando video', body: 'MP4 listo para enviar.' },
          });
        }
      });
      await progress.update('send', 'Enviando video', `MP4 Â· ${quality} Â· ${mb(buffer.length)}`, 'Enviando video a WhatsAppâ€¦');
      await m.reply({ video: buffer, mimetype: 'video/mp4', fileName: filename, caption: `${caption}\n\n\`Descargado en ${quality}\`` });
      await progress.update('send', 'Video enviado', `Proceso finalizado en ${((Date.now() - started) / 1000).toFixed(1)} s.`, 'Video enviado correctamente', false);
      await m.react('âœ…');
    } catch (err) {
      await progress.update('error', 'Error durante el proceso', err.message, 'No se pudo completar la descarga', false);
      await m.react('âŒ');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

class YtVideo {
  #qualities = ['720', '480', '360'];
  #idRe = /(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/))([a-zA-Z0-9_-]{11})/;
  #hdr = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9', Cookie: 'SOCS=CAI' };
  #fmtDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  #fmtNum = new Intl.NumberFormat('es-HN', { notation: 'compact', maximumFractionDigits: 1 });

  extractId(s = '') { return s.trim().match(this.#idRe)?.[1] || null; }

  #json(html, marker) {
    const pos = html.indexOf(marker);
    const start = pos < 0 ? -1 : html.indexOf('{', pos);
    if (start < 0) return null;
    for (let i = start, d = 0, str = false, esc = false; i < html.length; i++) {
      const c = html[i];
      if (esc) { esc = false; continue; }
      if (str && c === '\\') { esc = true; continue; }
      if (c === '"') { str = !str; continue; }
      if (str) continue;
      if (c === '{') d++;
      else if (c === '}' && --d === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; } }
    }
    return null;
  }

  #dur(sec) {
    const t = Math.floor(Number(sec) || 0);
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

  async search(query) {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es`, { headers: this.#hdr, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`YouTube respondiÃ³ ${res.status}`);
    const sections = this.#json(await res.text(), 'ytInitialData =')?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    for (const sec of sections) {
      const v = sec?.itemSectionRenderer?.contents?.find(i => i.videoRenderer?.videoId)?.videoRenderer;
      if (!v) continue;
      return {
        id: v.videoId,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        title: v.title?.runs?.map(r => r.text).join('') || 'Sin tÃ­tulo',
        author: v.ownerText?.runs?.[0]?.text || 'Desconocido',
        duration: v.lengthText?.simpleText || 'En vivo',
        views: this.#views(v.shortViewCountText?.simpleText || v.viewCountText?.simpleText),
        published: this.#date(v.publishedTimeText?.simpleText),
      };
    }
    throw new Error('No se encontraron resultados.');
  }

  async getInfo(id) {
    const url = `https://www.youtube.com/watch?v=${id}`;
    const info = { id, url, title: null, author: null, duration: null, views: null, published: null };
    try {
      const res = await fetch(`${url}&hl=es`, { headers: this.#hdr, signal: AbortSignal.timeout(30000) });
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
        const sh = await fetch(`https://www.youtube.com/shorts/${id}?hl=es`, { headers: this.#hdr, signal: AbortSignal.timeout(15000) });
        const ms = sh.ok ? (await sh.text()).match(/"approxDurationMs":"(\d+)"/)?.[1] : null;
        if (ms) info.duration = this.#dur(Math.round(+ms / 1000));
      } catch {}
    }
    if (!info.title) {
      const o = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, { signal: AbortSignal.timeout(15000) })
        .then(r => (r.ok ? r.json() : {})).catch(() => ({}));
      info.title = o.title || 'Sin tÃ­tulo';
      info.author = info.author || o.author_name || 'Desconocido';
    }
    return info;
  }

  async download(videoUrl, onProgress = async () => {}) {
    const q = this.#qualities[Math.floor(Math.random() * this.#qualities.length)];
    await onProgress({ type: 'request', quality: `${q}p` });
    const res = await api('/ytv', { url: videoUrl, quality: q }, { timeout: 180000 });
    if (!res.ok) throw new Error(`API de video respondiÃ³ ${res.status}`);
    const data = await res.json();
    if (!data?.url) throw new Error(data?.error || 'No se pudo obtener el video.');
    const quality = data.calidad || `${q}p`;
    await onProgress({ type: 'ready', quality });
    const file = await fetch(data.url, { signal: AbortSignal.timeout(300000) });
    if (!file.ok || !file.body) throw new Error(`Error al descargar el MP4 (${file.status})`);
    const encoding = file.headers.get('content-encoding');
    const length = Number(file.headers.get('content-length'));
    const total = (!encoding || encoding === 'identity') && Number.isSafeInteger(length) && length > 0 ? length : null;
    const chunks = [];
    let received = 0, lastUpdate = Date.now(), lastBytes = 0;
    await onProgress({ type: 'progress', received, total, speed: 0 });
    for await (const chunk of file.body) {
      chunks.push(Buffer.from(chunk));
      received += chunk.byteLength;
      const now = Date.now();
      if (now - lastUpdate >= 2000) {
        await onProgress({ type: 'progress', received, total, speed: (received - lastBytes) * 1000 / (now - lastUpdate) });
        lastUpdate = now;
        lastBytes = received;
      }
    }
    if (!received) throw new Error('El MP4 recibido estÃ¡ vacÃ­o.');
    if (total && received !== total) throw new Error('El MP4 recibido estÃ¡ incompleto.');
    await onProgress({ type: 'done', received, total });
    return { buffer: Buffer.concat(chunks, received), filename: data.archivo || 'video.mp4', quality };
  }
}
