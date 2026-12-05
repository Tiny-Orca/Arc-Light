import { randomBytes, randomUUID } from 'crypto';

const section = primitive => ({
  __typename: 'GenAIUnifiedResponseSection',
  view_model: { __typename: 'GenAISingleLayoutViewModel', primitive },
});

const mb = bytes => `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
const newMessageId = () => `3EB0${randomBytes(9).toString('hex').toUpperCase()}`;
const encode = data => Buffer.from(JSON.stringify(data).replace(/[\u007f-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));

class LiveSteps {
  constructor(sock, chat) {
    this.sock = sock;
    this.chat = chat;
    this.responseId = `play-${randomUUID()}`;
    this.botResponseId = randomUUID();
    this.messageId = newMessageId();
    this.entries = [];
    this.sent = false;
    this.disabled = false;
    this.finished = false;
    this.lastEditAt = 0;
  }

  build(sections, embeddedScreens = [], submessages = [], metadata = {}) {
    const data = encode({
      __typename: 'GenAIUnifiedResponse',
      response_id: this.responseId,
      sections,
      embedded_screens: embeddedScreens,
    });

    return {
      messageContextInfo: {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        botMetadata: {
          botResponseId: this.botResponseId,
          ...metadata,
        },
      },
      botForwardedMessage: {
        message: {
          richResponseMessage: {
            messageType: 1,
            submessages,
            unifiedResponse: { data },
            contextInfo: {
              forwardingScore: 3,
              isForwarded: true,
              forwardedAiBotMessageInfo: {
                botJid: '259786046210223@bot',
              },
              forwardOrigin: 4,
              botMessageSharingInfo: {
                botEntryPointOrigin: 1,
                forwardScore: 4,
              },
            },
          },
        },
      },
    };
  }

  async relay(message) {
    if (!this.sent) {
      await this.sock.relayMessage(this.chat, message, {
        messageId: this.messageId,
      });

      this.sent = true;
    } else {
      await this.sock.relayMessage(this.chat, {
        botForwardedMessage: {
          message: {
            protocolMessage: {
              key: {
                remoteJid: this.chat,
                fromMe: true,
                id: this.messageId,
              },
              type: 14,
              editedMessage: message,
              timestampMs: Date.now(),
            },
          },
        },
      }, {
        messageId: newMessageId(),
      });
    }

    this.lastEditAt = Date.now();
  }

  async update(
    id,
    header,
    body,
    title = header,
    inProgress = true,
    { force = false, next = null } = {}
  ) {
    if (this.finished) return;

    const entry = { id, header, body };
    const index = this.entries.findIndex(x => x.id === id);

    if (index < 0) this.entries.push(entry);
    else this.entries[index] = entry;

    if (next) {
      const i = this.entries.findIndex(x => x.id === next.id);

      if (i < 0) this.entries.push(next);
      else this.entries[i] = next;
    }

    if (this.disabled) return;

    if (
      this.sent &&
      inProgress &&
      !force &&
      Date.now() - this.lastEditAt < 3000
    ) return;

    const message = this.build([
      section({
        __typename: 'GenAIMarkdownTextUXPrimitive',
        text: '',
      }),
      section({
        __typename: 'GenAIBotProgressStatusPrimitive',
        title,
        is_in_progress: inProgress,
        icon: 'THINKING',
      }),
    ], [{
      __typename: 'FOAUnifiedResponseEmbeddedScreen',
      title: 'Proceso de descarga',
      content: [{
        __typename: 'FOAEmbeddedScreenContentTabbed',
        tabs: [{
          __typename: 'FOAUnifiedResponseTab',
          id: 'steps',
          tab_header: 'Steps',
          sections: [],
          step_entries: this.entries.map(({ header, body }) => ({
            __typename: 'GenAIStepThoughtEntry',
            header,
            body,
          })),
        }],
      }],
    }], [], {
      progressIndicatorMetadata: {
        progressDescription: title,
        stepsMetadata: this.entries.map(({ header, body }, index) => ({
          statusTitle: header,
          statusBody: body,
          status: inProgress && index === this.entries.length - 1 ? 2 : 3,
        })),
      },
    });

    try {
      await this.relay(message);
    } catch (error) {
      this.disabled = true;
      console.warn('[play] No se pudo actualizar Steps:', error.message);
    }
  }

  async replaceWithVideo(info, caption) {
    const url = `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`;

    const message = this.build([
      section({
        __typename: 'GenAIImaginePrimitive',
        imagine_type: 'IMAGE',
        media: {
          url,
          mime_type: 'image/jpeg',
          width: 480,
          height: 360,
        },
        status: {
          status: 'READY',
        },
      }),
      section({
        __typename: 'GenAIMarkdownTextUXPrimitive',
        text: caption,
      }),
    ], [], [
      {
        messageType: 1,
        gridImageMetadata: {
          gridImageUrl: {
            imagePreviewUrl: url,
          },
          imageUrls: [{
            imagePreviewUrl: url,
            imageHighResUrl: url,
            sourceUrl: url,
          }],
        },
      },
      {
        messageType: 2,
        messageText: caption,
      },
    ]);

    try {
      await this.relay(message);
      this.finished = true;
      return true;
    } catch (error) {
      console.warn('[play] No se pudo reemplazar Steps:', error.message);
      return false;
    }
  }
}

export default {
  name: 'play',
  aliases: ['ytmp3', 'play'],
  description: 'Busca y descarga un video de YouTube en MP3',

  async execute(m, { personality, bot, text, prefix }) {
    if (!text?.trim()) {
      return m.reply(
        `> ${personality.emoji('🌳')} Ingresa el nombre o enlace de YouTube.\nEjemplo: *${prefix}play* video de naturaleza`
      );
    }

    const progress = new LiveSteps(bot.sock, m.chat);
    const yt = new YtAudio();
    const started = Date.now();

    try {
      await m.react('🕓');

      const id = yt.extractId(text);

      await progress.update(
        'search',
        id ? 'Resolviendo enlace' : 'Buscando video',
        id
          ? 'Consultando información del enlace de YouTube.'
          : `Búsqueda: ${text}`,
        'Buscando video…'
      );

      const info = id
        ? await yt.getInfo(id)
        : await yt.search(text);

      await progress.update(
        'search',
        'Video encontrado correctamente',
        `${info.title}\n${info.author || 'Desconocido'} · ${info.duration || 'N/A'}`,
        'Video encontrado · Preparando MP3…',
        true,
        {
          force: true,
          next: {
            id: 'api',
            header: 'Preparando MP3',
            body: 'Solicitando archivo al servidor.',
          },
        }
      );

      const { buffer, filename, quality } = await yt.download(
        info.url,
        async event => {
          if (event.type === 'request') {
            await progress.update(
              'api',
              'Preparando MP3',
              `Solicitando ${event.quality} al servidor.`,
              'Preparando MP3…'
            );
          } else if (event.type === 'ready') {
            await progress.update(
              'api',
              'MP3 disponible',
              `Calidad: ${event.quality}.`,
              'Iniciando descarga…',
              true,
              {
                force: true,
                next: {
                  id: 'download',
                  header: 'Descargando archivo',
                  body: 'Esperando datos del servidor.',
                },
              }
            );
          } else if (event.type === 'progress') {
            const amount = event.total
              ? `${mb(event.received)} de ${mb(event.total)}`
              : `${mb(event.received)} recibidos`;

            const percent = event.total
              ? Math.min(99, Math.floor(event.received / event.total * 100))
              : null;

            const title = percent === null
              ? `Descargando · ${mb(event.received)}`
              : `Descargando audio · ${percent}%`;

            await progress.update(
              'download',
              'Descargando archivo',
              `${amount}${event.speed ? ` · ${mb(event.speed)}/s` : ''}`,
              title
            );
          } else if (event.type === 'done') {
            await progress.update(
              'download',
              'Descarga completada',
              `${mb(event.received)} · 100%`,
              'Preparando envío…',
              true,
              {
                next: {
                  id: 'send',
                  header: 'Enviando audio',
                  body: 'MP3 listo para enviar.',
                },
              }
            );
          }
        }
      );

      const details = [
        ['Canal', info.author || 'Desconocido'],
        ['Duración', info.duration || 'N/A'],
        ['Vistas', info.views || 'N/A'],
        ...(info.published ? [['Publicado', info.published]] : []),
        ['Calidad', quality],
        ['Enlace', info.url],
      ];

      const heading = `${personality.emoji('🍙')} ${info.title}`;

      const richCaption = [
        `**${heading}**`,
        '',
        ...details.map(([key, value]) => `**${key}:** ${value}`),
      ].join('\n');

      const nativeCaption = [
        `*${heading}*`,
        '',
        ...details.map(([key, value]) => `\`${key}:\` ${value}`),
      ].join('\n');

      const replaced = await progress.replaceWithVideo(
        info,
        richCaption
      );

      if (!replaced) {
        try {
          await m.reply({
            image: {
              url: `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`,
            },
            caption: nativeCaption,
          });
        } catch {
          await m.reply({
            text: nativeCaption,
            linkPreview: false,
          });
        }
      }

      await m.reply({
        audio: buffer,
        mimetype: 'audio/mpeg',
        fileName: filename,
      });

      if (!replaced) {
        await progress.update(
          'send',
          'Audio enviado',
          `Proceso finalizado en ${((Date.now() - started) / 1000).toFixed(1)} s.`,
          'Audio enviado correctamente',
          false
        );
      }

      await m.react('✅');
    } catch (err) {
      await progress.update(
        'error',
        'Error durante el proceso',
        err.message,
        'No se pudo completar la descarga',
        false
      );

      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

class YtAudio {
  #api = 'https://fvch-un.onrender.com/audio';

  #idRe = /(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/))([a-zA-Z0-9_-]{11})/;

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
    return s.trim().match(this.#idRe)?.[1] || null;
  }

  #json(html, marker) {
    const start = html.indexOf('{', html.indexOf(marker));

    if (start < 0 || !html.includes(marker)) return null;

    for (let i = start, d = 0, str = false, esc = false; i < html.length; i++) {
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

      if (c === '{') d++;
      else if (c === '}' && --d === 0) {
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
      ? this.#fmtDate.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])))
      : (v || null);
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
        published: this.#date(v.publishedTimeText?.simpleText),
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
          ? (await sh.text()).match(/"approxDurationMs":"(\d+)"/)?.[1]
          : null;

        if (ms) {
          info.duration = this.#dur(Math.round(+ms / 1000));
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
      throw new Error(`API de audio respondió ${res.status}`);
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
      throw new Error(`Error al descargar el MP3 (${file.status})`);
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

        lastUpdate = Date.now();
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
      filename: data.media.filename || `${data.id || 'audio'}.mp3`,
      quality,
    };
  }
}