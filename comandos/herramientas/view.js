const STORE_LIMIT = 500;
const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
const CONTAINERS = ['ephemeralMessage', 'documentWithCaptionMessage', 'deviceSentMessage', 'editedMessage'];
const MEDIA = {
  imageMessage: 'image',
  videoMessage: 'video',
  ptvMessage: 'video',
  audioMessage: 'audio',
  documentMessage: 'document',
};

const DEFAULT_TEXTS = {
  usage: p => `> ${p.emoji('🌳')} Responde a un mensaje de *ver una vez* con este comando.`,
  notViewOnce: p => `> ${p.emoji('🌳')} Ese mensaje no es de *ver una vez*.`,
  missing: p => `> ${p.emoji('❌')} No tengo ese contenido guardado. Pídele que lo envíe de nuevo.`,
  failed: p => `> ${p.emoji('❌')} No pude abrirlo; puede que ya haya expirado.`,
  caption: p => `${p.emoji('🍙')} Contenido de ver una vez`,
};

const store = new Map();

function unwrap(message) {
  let cur = message;
  let viewOnce = false;
  for (let i = 0; cur && typeof cur === 'object' && i < 8; i++) {
    const vo = VIEW_ONCE_WRAPPERS.find(k => cur[k]?.message);
    if (vo) { viewOnce = true; cur = cur[vo].message; continue; }
    const wrap = CONTAINERS.find(k => cur[k]?.message);
    if (wrap) { cur = cur[wrap].message; continue; }
    break;
  }
  if (!cur || typeof cur !== 'object') return null;
  const type = Object.keys(cur).find(k => k in MEDIA);
  if (!type) return null;
  const node = cur[type];
  if (node?.viewOnce === true) viewOnce = true;
  return { type, node, viewOnce };
}

const hasKeys = node => Boolean(node?.mediaKey && (node.directPath || node.url));

function remember(m) {
  const found = unwrap(m.raw?.message);
  if (!found?.viewOnce || !hasKeys(found.node)) return;
  store.set(`${m.chat}:${m.id}`, { type: found.type, node: found.node });
  if (store.size > STORE_LIMIT) store.delete(store.keys().next().value);
}

export default {
  name: 'view',
  aliases: ['vv', 'vo', 'rvo', 'verunavez', 'view', 'ver'],
  category: 'herramientas',
  description: 'Muestra un mensaje de ver una vez (responde al mensaje).',

  async before(m) {
    try { remember(m); } catch {}
    return false;
  },

  async execute(m, { utils, personality }) {
    const t = DEFAULT_TEXTS;
    const say = key => m.reply(t[key](personality));

    if (!m.quoted) return say('usage');
    await m.react('🕓').catch(() => {});

    let entry = store.get(`${m.chat}:${m.quoted.id}`);
    if (!entry) {
      const found = unwrap(m.raw?.message?.extendedTextMessage?.contextInfo?.quotedMessage);
      if (found && MEDIA[found.type]) {
        if (!found.viewOnce) return say('notViewOnce');
        if (hasKeys(found.node)) entry = { type: found.type, node: found.node };
      }
    }
    if (!entry) return say('missing');

    const { type, node } = entry;
    let buffer;
    try {
      buffer = await utils.downloadMediaBuffer(node, MEDIA[type]);
      if (!buffer?.length) throw new Error('vacío');
    } catch {
      return say('failed');
    }

    const label = t.caption(personality);
    const original = node.caption ? `\n\n${node.caption}` : '';
    const payload =
      type === 'imageMessage' ? { image: buffer, caption: `${label}${original}` }
      : type === 'videoMessage' ? { video: buffer, caption: `${label}${original}`, mimetype: node.mimetype || 'video/mp4' }
      : type === 'ptvMessage' ? { video: buffer, ptv: true, mimetype: node.mimetype || 'video/mp4' }
      : type === 'audioMessage' ? { audio: buffer, mimetype: node.mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(node.ptt) }
      : { document: buffer, mimetype: node.mimetype || 'application/octet-stream', fileName: node.fileName || `viewonce-${Date.now()}`, caption: label };

    await m.reply(payload);
    await m.react('✅').catch(() => {});
  },
};
