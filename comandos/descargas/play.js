import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { prepareWAMessageMedia, proto } from 'bugleys';

const mb = bytes => `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function sendPodcast(m, sock, buffer, filename, info, caption, thumbnail) {
  const { audioMessage: audio } = await prepareWAMessageMedia({
    audio: buffer,
    mimetype: 'audio/mpeg',
    ptt: false,
  }, { upload: sock.waUploadToServer });
  if (!audio?.directPath || !audio.mediaKey || !audio.fileSha256 || !audio.fileEncSha256) {
    throw new Error('No se pudo preparar el audio del reproductor.');
  }

  const now = Date.now();
  const mime = 'audio/mpeg';
  const file = String(filename || 'audio.mp3').split(/[\\/]/).pop() || 'audio.mp3';
  const track = `sandbox://workspace/podcasts/podcast-track-${now}-${randomBytes(4).toString('hex')}/podcast-track.mp3`;
  const url = `jarvis-media://${sha256(track)}`;
  const b64 = value => typeof value === 'string' ? value : Buffer.from(value).toString('base64');
  const timestamp = Number(audio.mediaKeyTimestamp?.toNumber?.() ?? audio.mediaKeyTimestamp ?? Math.floor(now / 1000));
  const media = {
    fileSha256: b64(audio.fileSha256),
    mediaKey: b64(audio.mediaKey),
    fileEncSha256: b64(audio.fileEncSha256),
    directPath: audio.directPath,
    mediaKeyTimestamp: timestamp,
    mimetype: mime,
  };
  const title = String(info.title || 'Sin título').replace(/[\[\]\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sin título';
  const cover = `sandbox://workspace/imagine_media/${now}/image-${now}.jpg`;
  const coverUrl = `jarvis-media://${sha256(cover)}`;
  const details = [{ id: sha256(url), highResMedia: media, previewMedia: media }];
  let coverMetadata = null;
  let thumbnailError;
  for (const source of new Set([thumbnail, `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`].filter(Boolean))) {
    try {
      const res = await fetch(source, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const imageBuffer = Buffer.from(await res.arrayBuffer());
      if (!imageBuffer.length) throw new Error('Miniatura vacía.');
      const { imageMessage: image } = await prepareWAMessageMedia({ image: imageBuffer, mimetype: 'image/jpeg' }, { upload: sock.waUploadToServer });
      if (!image?.directPath || !image.mediaKey || !image.fileSha256 || !image.fileEncSha256) throw new Error('Miniatura no disponible.');
      const imageMime = image.mimetype || 'image/jpeg';
      const imageTimestamp = Number(image.mediaKeyTimestamp?.toNumber?.() ?? image.mediaKeyTimestamp ?? Math.floor(now / 1000));
      const imageMedia = {
        fileSha256: b64(image.fileSha256),
        mediaKey: b64(image.mediaKey),
        fileEncSha256: b64(image.fileEncSha256),
        directPath: image.directPath,
        mediaKeyTimestamp: imageTimestamp,
        mimetype: imageMime,
      };
      coverMetadata = {
        content_hash: imageMedia.fileSha256,
        encrypted_media: {
          direct_path: imageMedia.directPath,
          file_enc_sha256_b64: imageMedia.fileEncSha256,
          file_length: imageBuffer.length,
          file_sha256_b64: imageMedia.fileSha256,
          media_key_b64: imageMedia.mediaKey,
          media_key_timestamp_ms: imageTimestamp,
          media_transport: 'mmg',
          media_type: 'image',
          mime_type: imageMime,
        },
        filename: `image-${now}.jpg`,
        mime_type: imageMime,
        size_bytes: imageBuffer.length,
        url: coverUrl,
      };
      details.unshift({ id: sha256(coverUrl), highResMedia: imageMedia, previewMedia: imageMedia });
      break;
    } catch (err) {
      thumbnailError = err;
    }
  }
  if (!coverMetadata) console.warn('[play] Miniatura no disponible:', thumbnailError?.message || 'Sin imagen');
  const compactCaption = caption.split('\n').filter(Boolean).join('  \n');
  const envelope = {
    envelope_version: 1,
    file_metadata: {
      ...(coverMetadata ? { [cover]: coverMetadata } : {}),
      [track]: {
        content_hash: media.fileSha256,
        encrypted_media: {
          direct_path: media.directPath,
          file_enc_sha256_b64: media.fileEncSha256,
          file_length: buffer.length,
          file_sha256_b64: media.fileSha256,
          media_key_b64: media.mediaKey,
          media_key_timestamp_ms: timestamp,
          media_transport: 'mmg',
          media_type: 'audio',
          mime_type: mime,
        },
        filename: file,
        mime_type: mime,
        size_bytes: buffer.length,
        url,
      },
    },
    stream_event_row: {
      display_text: [coverMetadata ? `![Portada](${cover})` : null, compactCaption, `![${title}](${track})`].filter(Boolean).join('\n\n'),
      display_text_ready: true,
      display_text_updated_at_ms: now,
      event_name: 'message.assistant',
      is_thread: true,
      message_id: `assistant-msg-${randomUUID()}`,
      occurred_at_ms: now,
      parent_agent_id: randomUUID(),
      payload: {},
      reply_to_message_id: m.id || randomUUID(),
      resources: [],
      role: 'assistant',
      seq: 1,
      session_id: randomUUID(),
      transcript_surface: 'main_chat',
      visibility: 'public',
    },
  };
  const response = {
    response_id: randomBytes(12).toString('base64url'),
    sections: [
      ...(coverMetadata ? ['Photo: Portada'] : []),
      ...(coverMetadata ? ['Media in this message can be viewed in WhatsApp on a device that supports it.'] : []),
      compactCaption,
      `Audio: ${title}`,
    ].map(text => ({
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: { __typename: 'GenAIMarkdownTextUXPrimitive', text },
      },
    })),
    passthrough_payload: {
      __typename: 'iEnzCommandTestAuthJobFetch',
      envelope_schema_version: '1',
      jarvis_envelope: JSON.stringify(envelope),
    },
  };
  const message = proto.Message.fromObject({
    messageContextInfo: {
      messageSecret: randomBytes(32),
      botMetadata: {
        unifiedResponseMutation: {
          mediaDetailsMetadataList: details,
        },
      },
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          unifiedResponse: {
            data: Buffer.from(JSON.stringify(response)),
          },
          contextInfo: {
            stanzaId: m.id,
            participant: m.raw?.key?.participant || m.sender,
            remoteJid: m.chat,
            quotedMessage: m.raw?.message,
          },
        },
      },
    },
  });
  const rich = message.botForwardedMessage?.message?.richResponseMessage;
  const encodedDetails = message.messageContextInfo?.botMetadata?.unifiedResponseMutation?.mediaDetailsMetadataList;
  if (!rich?.unifiedResponse?.data?.length || !encodedDetails?.length) {
    throw new Error('Esta versión de Bugleys no admite el formato de reproductor.');
  }
  return sock.relayMessage(m.chat, message, {});
}

export default {
  name: 'play',
  aliases: ['ytmp3', 'play'],
  description: 'Busca y descarga un video de YouTube en MP3',
  async execute(m, { personality, text, prefix, bot }) {
    if (!text?.trim()) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa el nombre o enlace de YouTube.\nEjemplo: *${prefix}play* video de naturaleza`);
    }
    const yt = new YtAudio();
    try {
      await m.react('🕓');
      const id = yt.extractId(text);
      const info = id ? await yt.getInfo(id) : await yt.search(text);
      const { buffer, filename, quality } = await yt.download(info.url);
      const caption = [
        `${personality.emoji('🍙')} Título: *${info.title}*`,
        '',
        `\`Canal:\` ${info.author || 'Desconocido'}`,
        `\`Duración:\` ${info.duration || 'N/A'}`,
        `\`Vistas:\` ${info.views || 'N/A'}`,
        ...(info.published ? [`\`Publicado:\` ${info.published}`] : []),
        `\`Calidad:\` ${quality}`,
        `\`Tamaño:\` ${mb(buffer.length)}`,
        `\`Enlace:\` ${info.url}`,
      ].join('\n');
      const thumbnail = info.thumbnail || `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`;
      await sendPodcast(m, bot.sock, buffer, filename, info, caption, thumbnail);
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};

class YtAudio {
  #idRe = /(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/|live\/))([a-zA-Z0-9_-]{11})/;
  #hdr = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'es-ES,es;q=0.9',
    Cookie: 'SOCS=CAI',
  };
  #fmtDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  #fmtNum = new Intl.NumberFormat('es-HN', { notation: 'compact', maximumFractionDigits: 1 });

  extractId(s = '') {
    const input = s.trim();
    return /^[a-zA-Z0-9_-]{11}$/.test(input) ? input : (input.match(this.#idRe)?.[1] || null);
  }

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
      else if (c === '}' && --d === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
      }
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

  #thumb(thumbnails, id) {
    const best = (Array.isArray(thumbnails) ? thumbnails.filter(x => x?.url) : []).sort((a, b) => (b.width || 0) - (a.width || 0))[0];
    return best?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  }

  async search(query) {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es`, {
      headers: this.#hdr,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`YouTube respondió ${res.status}`);
    const sections = this.#json(await res.text(), 'ytInitialData =')?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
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
        thumbnail: this.#thumb(v.thumbnail?.thumbnails, v.videoId),
      };
    }
    throw new Error('No se encontraron resultados.');
  }

  async getInfo(id) {
    const url = `https://www.youtube.com/watch?v=${id}`;
    const info = { id, url, title: null, author: null, duration: null, views: null, published: null, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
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
        info.thumbnail = this.#thumb(d?.thumbnail?.thumbnails, id);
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
      info.title = o.title || 'Sin título';
      info.author = info.author || o.author_name || 'Desconocido';
      if (o.thumbnail_url) info.thumbnail = o.thumbnail_url;
    }
    return info;
  }

  async download(videoUrl) {
    const q = '128';
    const res = await api('/yta', { url: videoUrl, quality: q }, { timeout: 180000 });
    if (!res.ok) throw new Error(`API de audio respondió ${res.status}`);
    const data = await res.json();
    if (!data?.url) throw new Error(data?.error || 'No se pudo obtener el audio.');
    const file = await fetch(data.url, { signal: AbortSignal.timeout(300000) });
    if (!file.ok) throw new Error(`Error al descargar el MP3 (${file.status})`);
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.length) throw new Error('El MP3 recibido está vacío.');
    return { buffer, filename: data.archivo || 'audio.mp3', quality: data.calidad || `${q}kbps` };
  }
}
