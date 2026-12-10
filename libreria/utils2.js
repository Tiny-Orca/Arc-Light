import { getContentType } from 'bugleys';
import '../config.js';
import db from './db.js';
import utils from './utils.js';

export class MessageSerializer {
  #groupCache = new Map();
  #lidCache = new Map();
  #botUserCache = new Map();
  #cacheTtlMs;
  #maxGroups = 64;
  #maxLids = 1000;
  #maxBots = 100;
  #mediaMap = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
    stickerMessage: 'sticker',
    documentMessage: 'document',
  };

  constructor(opts = {}) {
    this.#cacheTtlMs = opts.cacheTtlMs ?? 30_000;
  }

  /* #unwrapMessage(message) {
    if (!message) return null;
    const wrappers = [
      'ephemeralMessage',
      'viewOnceMessage',
      'viewOnceMessageV2',
      'viewOnceMessageV2Extension',
      'documentWithCaptionMessage',
      'deviceSentMessage',
      'editedMessage',
    ];
    let content = message;
    for (let i = 0; i < 8 && content && typeof content === 'object'; i++) {
      const wrapper = wrappers.find(w => content[w]?.message);
      if (!wrapper) break;
      content = content[wrapper].message;
    }
    return content;
  } */

  #unwrapMessage(message) {
    if (!message) return null;
    let content = message;
    if (content.ephemeralMessage) content = content.ephemeralMessage.message;
    if (content.viewOnceMessage) content = content.viewOnceMessage.message;
    if (content.viewOnceMessageV2) content = content.viewOnceMessageV2.message;
    if (content.documentWithCaptionMessage) content = content.documentWithCaptionMessage.message;
    return content;
  }

  #extractBody(content, type) {
    if (!content || !type) return '';
    const msg = content[type];
    if (type === 'interactiveResponseMessage') {
      try {
        const params = JSON.parse(msg?.nativeFlowResponseMessage?.paramsJson || '{}');
        return typeof params?.id === 'string' ? params.id.trim() : '';
      } catch {
        return '';
      }
    }
    return (
      content.conversation ||
      msg?.text ||
      msg?.caption ||
      msg?.selectedButtonId ||
      msg?.singleSelectReply?.selectedRowId ||
      ''
    ).trim();
  }

  async #getGroupMeta(sock, jid) {
    const cached = this.#groupCache.get(jid);
    if (cached && Date.now() - cached.ts < this.#cacheTtlMs) return cached.data;
    try {
      const data = await sock.groupMetadata(jid);
      if (this.#groupCache.has(jid)) this.#groupCache.delete(jid);
      this.#groupCache.set(jid, { data, ts: Date.now() });
      if (this.#groupCache.size > this.#maxGroups) {
        this.#groupCache.delete(this.#groupCache.keys().next().value);
      }
      return data;
    } catch {
      return cached?.data || null;
    }
  }

  getCachedGroup(jid) {
    const cached = this.#groupCache.get(jid);
    if (!cached) return undefined;
    if (Date.now() - cached.ts >= this.#cacheTtlMs) {
      this.#groupCache.delete(jid);
      return undefined;
    }
    return cached.data;
  }

  #matchParticipant(participants, { jid, lid }) {
    for (let i = 0; i < participants.length; i++) {
      const p = participants[i];
      for (const raw of [p.id, p.jid, p.phoneNumber, p.pn, p.lid]) {
        if (!raw) continue;
        const n = utils.normalizeJid(raw);
        if ((jid && n === jid) || (lid && n === lid)) return p;
      }
    }
    return undefined;
  }

  #setLidCache(k, v) {
    if (!k || !v) return;
    if (this.#lidCache.has(k)) this.#lidCache.delete(k);
    this.#lidCache.set(k, v);
    if (this.#lidCache.size > this.#maxLids) {
      this.#lidCache.delete(this.#lidCache.keys().next().value);
    }
  }

  async #resolveUser(sock, primary = '', alt = '', participants = []) {
    const cands = [primary, alt].filter(Boolean).map(x => utils.normalizeJid(x));
    let jid = cands.find(x => utils.isPn(x)) || '';
    let lid = cands.find(x => utils.isLid(x)) || '';
    if (!jid && lid && this.#lidCache.has(lid)) jid = this.#lidCache.get(lid);
    if (!lid && jid && this.#lidCache.has(jid)) lid = this.#lidCache.get(jid);
    if (!jid && lid) { const p = db.resolveUserId(lid); if (utils.isPn(p)) jid = p; }
    if (!lid && jid) lid = db.getLidForPn(jid) || '';
    if ((!jid || !lid) && participants.length) {
      const part = this.#matchParticipant(participants, { jid, lid });
      if (part) {
        for (const raw of [part.id, part.jid, part.phoneNumber, part.pn, part.lid]) {
          if (!raw) continue;
          const n = utils.normalizeJid(raw);
          if (!jid && utils.isPn(n)) jid = n;
          else if (!lid && utils.isLid(n)) lid = n;
        }
      }
    }
    const map = sock?.signalRepository?.lidMapping;
    if (map) {
      if (!jid && lid) {
        try {
          const pn = await map.getPNForLID(lid);
          if (pn) jid = utils.normalizeJid(pn);
        } catch {}
      }
      if (!lid && jid) {
        try {
          const l = await map.getLIDForPN(jid);
          if (l) lid = utils.normalizeJid(l);
        } catch {}
      }
    }
    if (jid && lid) {
      this.#setLidCache(jid, lid);
      this.#setLidCache(lid, jid);
      db.linkUser(jid, lid);
    }
    const resolved = jid || lid || utils.normalizeJid(primary);
    return { jid: resolved, pn: jid || null, lid: lid || null, number: utils.extractNumber(resolved) };
  }

  async resolveTarget(bot, m, { fallbackSelf = false } = {}) {
    const participants = m.groupMetadata?.participants || [];
    const primary = m.quoted ? (m.quoted.senderJid || m.quoted.sender || '') : (m.mentionedJid?.[0] || (fallbackSelf ? (m.sender || m.senderJid || '') : ''));
    const alt = m.quoted ? (m.quoted.senderLid || '') : (!m.mentionedJid?.[0] && fallbackSelf ? (m.senderLid || '') : '');
    if (!primary && !alt) return null;
    const res = await this.#resolveUser(bot?.sock, primary, alt, participants);
    const part = participants.length ? this.#matchParticipant(participants, { jid: res.pn || res.jid, lid: res.lid || res.jid }) : null;
    const rawIds = [res.jid, res.lid, primary, alt, ...(part ? [part.id, part.jid, part.phoneNumber, part.pn, part.lid] : [])];
    const nums = new Set(rawIds.map(v => utils.extractNumber(v)).filter(Boolean));
    const mention = !m.quoted && m.mentionedJid?.[0] ? utils.normalizeJid(m.mentionedJid[0]) : utils.normalizeJid(part?.id || primary || res.jid);
    return { jid: res.jid, pn: res.pn, lid: res.lid, mention, nums };
  }

  async #getBotUser(sock, participants) {
    const key = `${sock?.user?.id || ''}|${sock?.user?.lid || ''}`;
    if (key !== '|' && this.#botUserCache.has(key)) {
      return this.#botUserCache.get(key);
    }
    const value = await this.#resolveUser(sock, sock?.user?.id, sock?.user?.lid, participants);
    if (key !== '|') {
      this.#botUserCache.set(key, value);
      if (this.#botUserCache.size > this.#maxBots) {
        this.#botUserCache.delete(this.#botUserCache.keys().next().value);
      }
    }
    return value;
  }

  invalidateGroup(jid) {
    this.#groupCache.delete(jid);
  }

  async serialize(bot, rawMsg) {
    const sock = bot.sock;
    const content = this.#unwrapMessage(rawMsg.message);
    if (!content) return null;
    const type = getContentType(content);
    const chat = rawMsg.key.remoteJid;
    const isGroup = chat.endsWith('@g.us');
    const groupMetadata = isGroup && sock ? await this.#getGroupMeta(sock, chat) : null;
    const participants = groupMetadata?.participants || [];
    const [botUser, senderInfo] = await Promise.all([
      this.#getBotUser(sock, participants),
      rawMsg.key.fromMe
        ? this.#getBotUser(sock, participants)
        : this.#resolveUser(
            sock,
            isGroup ? rawMsg.key.participant : chat,
            isGroup ? rawMsg.key.participantAlt : rawMsg.key.remoteJidAlt,
            participants,
          ),
    ]);
    const fromMe = Boolean(rawMsg.key.fromMe);
    const isOwner = globalThis.owners.includes(senderInfo.number) || (!bot.isSubbot && fromMe);
    const isSubbotOwner = Boolean(bot.isSubbot && (fromMe || (bot.number && senderInfo.number === bot.number)));
    const msgNode = content[type];
    const contextInfo = msgNode?.contextInfo || {};
    let isAdmin = false;
    let isBotAdmin = false;
    if (isGroup && participants.length) {
      const senderPart = this.#matchParticipant(participants, senderInfo);
      const botPart = this.#matchParticipant(participants, botUser);
      isAdmin = Boolean(senderPart?.admin) || isOwner;
      isBotAdmin = Boolean(botPart?.admin);
    }
    const m = {
      raw: rawMsg,
      id: rawMsg.key.id,
      chat,
      isGroup,
      sender: senderInfo.jid,
      senderJid: senderInfo.jid,
      senderLid: senderInfo.lid,
      senderNumber: senderInfo.number,
      pushName: rawMsg.pushName || 'Usuario',
      type,
      msg: msgNode,
      body: this.#extractBody(content, type),
      mentionedJid: contextInfo.mentionedJid || [],
      fromMe,
      isOwner,
      isSubbotOwner,
      isAdmin,
      isBotAdmin,
      groupMetadata,
      checkGroupAdmin: async () => {
        if (!isGroup || !sock) return false;
        try {
          const current = await sock.groupMetadata(chat);
          const participant = this.#matchParticipant(current?.participants || [], senderInfo);
          return participant?.admin === 'admin' || participant?.admin === 'superadmin'
            || participant?.isAdmin === true || participant?.isSuperAdmin === true;
        } catch {
          return false;
        }
      },
      quoted: null,
      read: async () => sock?.readMessages([rawMsg.key]),
      reply: async (payload, options = {}) => {
        const msgContent = typeof payload === 'string' ? { text: payload } : payload;
        return bot.send(chat, msgContent, { quoted: rawMsg, ...options });
      },
      react: async (emoji) => bot.send(chat, { react: { text: emoji, key: rawMsg.key } }),
      delete: async () => bot.send(chat, { delete: rawMsg.key }),
      download: async () => {
        const mediaType = this.#mediaMap[type];
        return mediaType ? utils.downloadMediaBuffer(msgNode, mediaType) : null;
      },
    };
    if (contextInfo.quotedMessage) {
      const qContent = this.#unwrapMessage(contextInfo.quotedMessage);
      const qType = getContentType(qContent);
      const qNode = qContent?.[qType];
      const qUser = await this.#resolveUser(sock, contextInfo.participant, '', participants);
      const qKey = {
        remoteJid: chat,
        fromMe: qUser.jid === botUser.jid || (Boolean(qUser.lid) && qUser.lid === botUser.lid),
        id: contextInfo.stanzaId,
        participant: isGroup ? contextInfo.participant : undefined,
      };
      m.quoted = {
        id: contextInfo.stanzaId,
        chat,
        sender: qUser.jid,
        senderJid: qUser.jid,
        senderLid: qUser.lid,
        senderNumber: qUser.number,
        type: qType,
        msg: qNode,
        body: this.#extractBody(qContent, qType),
        mentionedJid: qNode?.contextInfo?.mentionedJid || [],
        delete: async () => bot.send(chat, { delete: qKey }),
        download: async () => {
          const mediaType = this.#mediaMap[qType];
          return mediaType ? utils.downloadMediaBuffer(qNode, mediaType) : null;
        },
      };
    }
    return m;
  }
}

export default new MessageSerializer();
