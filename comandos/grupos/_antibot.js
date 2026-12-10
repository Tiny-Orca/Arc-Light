import { applyPunishment } from '../../libreria/moderation.js';

const WEB_OR_BAILEYS_ID = /^3EB0[0-9A-F]{18}$/;
const HUMAN_ID_PATTERNS = [
  /^3A[0-9A-F]{18}$/,       // iOS
  /^3F[0-9A-F]{18}$/,       // Desktop
  /^[0-9A-F]{18,22}$/,      // Android / Desktop
  /^[0-9A-F]{32}$/,         // Android 32-hex
];

const BOT_UI_TYPES = new Set([
  'buttonsMessage',
  'listMessage',
  'templateMessage',
  'interactiveMessage',
]);

const CMD_REGEX = /^[.!#/$?][a-zA-Z0-9_-]{1,24}(\s|$)/;
const FORMAT_REGEX = /(\*[^*\n]+\*|`[^`\n]+`|^>\s|\n)/m;
const MEDIA_TYPES = new Set(['stickerMessage', 'imageMessage', 'videoMessage', 'audioMessage', 'documentMessage']);

const recentCommands = new Map();
const webScores = new Map();

const recordCommand = m => {
  if (!CMD_REGEX.test(m.body || '')) return;
  const now = Date.now();
  const list = (recentCommands.get(m.chat) || []).filter(c => now - c.ts < 15_000);
  list.push({ id: m.id, sender: m.sender, ts: now });
  if (list.length > 10) list.shift();
  recentCommands.set(m.chat, list);
  while (recentCommands.size > 500) recentCommands.delete(recentCommands.keys().next().value);
};

const isGuaranteedBotId = id => {
  if (!id || typeof id !== 'string') return false;
  if (/^BAE5/i.test(id)) return true;
  if (/^3EB0/i.test(id)) return !WEB_OR_BAILEYS_ID.test(id);
  if (/^(wamid\.|true_|false_)/i.test(id)) return true;
  if (/[^0-9A-F]/.test(id)) return true;
  if (id.length < 16 || id.length > 32) return true;
  return !HUMAN_ID_PATTERNS.some(rx => rx.test(id));
};

const hasBotOnlyPayload = m => {
  if (BOT_UI_TYPES.has(m.type)) return true;
  const ctx = m.msg?.contextInfo;
  if (ctx?.externalAdReply) return true;
  if ((ctx?.forwardingScore || 0) >= 99) return true;

  let cur = m.raw?.message;
  for (let i = 0; i < 5 && cur && typeof cur === 'object'; i++) {
    for (const key of BOT_UI_TYPES) {
      if (cur[key]) return true;
    }
    cur =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.documentWithCaptionMessage?.message ||
      null;
  }
  return false;
};

const checkWebBotBehavior = m => {
  const now = Date.now();
  const key = `${m.chat}:${m.sender}`;
  const prev = webScores.get(key);
  const state = prev && now < prev.expiresAt
    ? prev
    : { score: 0, lastTs: 0, lastLen: 0, expiresAt: now + 300_000 };

  let points = 0;
  const body = m.body || '';
  const isMedia = MEDIA_TYPES.has(m.type);
  const isFormatted = body.length >= 25 && FORMAT_REGEX.test(body);
  const cmds = (recentCommands.get(m.chat) || []).filter(c => now - c.ts < 10_000 && c.sender !== m.sender);

  if (m.quoted?.id) {
    const quotedCmd = cmds.find(c => c.id === m.quoted.id);
    if (quotedCmd) {
      const elapsed = now - quotedCmd.ts;
      if (elapsed <= 2500) points += 2;
      else if (elapsed <= 6000 && (isMedia || isFormatted)) points += 2;
    }
  }

  if (points < 2) {
    const latestCmd = cmds[cmds.length - 1];
    if (latestCmd && now - latestCmd.ts <= 2500 && (isMedia || (body.length >= 40 && FORMAT_REGEX.test(body)))) {
      points += 1;
    }
    if (m.msg?.contextInfo?.forwardedNewsletterMessageInfo) {
      points += 1;
    }
    if (state.lastTs && now - state.lastTs <= 1200 && (isMedia || body.length >= 50) && state.lastLen >= 50) {
      points += 1;
    }
  }

  state.score += points;
  state.lastTs = now;
  state.lastLen = isMedia ? 60 : body.length;
  state.expiresAt = now + 300_000;
  webScores.set(key, state);

  if (webScores.size > 500) {
    for (const [k, v] of webScores) {
      if (now >= v.expiresAt || webScores.size > 500) webScores.delete(k);
      if (webScores.size <= 500) break;
    }
  }

  if (state.score >= 2) {
    webScores.delete(key);
    return true;
  }
  return false;
};

export default {
  async before(m, { bot, db, utils, group }) {
    if (!m.isGroup || !group?.antibot) return;

    recordCommand(m);

    if (m.isAdmin || m.isOwner || m.fromMe || m.raw?.key?.fromMe) return;
    if (utils.isOwnBotId(m.id)) return;
    const subManager = bot.subbots || globalThis.subbots;
    if (subManager?.isBotConnected(m.senderNumber)) return;
    if (!m.isBotAdmin) return;

    const detected =
      isGuaranteedBotId(m.id) ||
      hasBotOnlyPayload(m) ||
      (WEB_OR_BAILEYS_ID.test(m.id) && checkWebBotBehavior(m));

    if (!detected) return;

    await m.delete().catch(() => {});
    await applyPunishment(m, { bot, db, group, reason: 'Anti-Bot' });
    return true;
  },
};
