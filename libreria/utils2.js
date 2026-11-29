import { getContentType } from 'bugleys';
import config from '../config.js';
import utils from './utils.js';

export class MessageSerializer {
  #groupCache = new Map();
  #cacheTtlMs;
  #mediaMap = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
    stickerMessage: 'sticker',
    documentMessage: 'document',
  };
  constructor(opts = {}) {
    this.#cacheTtlMs = opts.cacheTtlMs ?? 60_000;
  }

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
      this.#groupCache.set(jid, { data, ts: Date.now() });
      return data;
    } catch {
      return null;
    }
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
    const botJid = utils.normalizeJid(sock?.user?.id);
    const rawSender = rawMsg.key.fromMe ? botJid : isGroup ? rawMsg.key.participant : chat;
    const sender = utils.normalizeJid(rawSender);
    const senderNumber = utils.extractNumber(sender);
    const isOwner = config.owners.includes(senderNumber) || rawMsg.key.fromMe;
    const msgNode = content[type];
    const contextInfo = msgNode?.contextInfo || {};
    let isAdmin = false;
    let isBotAdmin = false;
    let groupMetadata = null;
    if (isGroup && sock) {
      groupMetadata = await this.#getGroupMeta(sock, chat);
      if (groupMetadata?.participants) {
        const senderPart = groupMetadata.participants.find(p => utils.normalizeJid(p.id) === sender);
        const botPart = groupMetadata.participants.find(p => utils.normalizeJid(p.id) === botJid);
        isAdmin = Boolean(senderPart?.admin) || isOwner;
        isBotAdmin = Boolean(botPart?.admin);
      }
    }
    const m = {
      raw: rawMsg,
      id: rawMsg.key.id,
      chat,
      isGroup,
      sender,
      senderNumber,
      pushName: rawMsg.pushName || 'Usuario',
      type,
      msg: msgNode,
      body: this.#extractBody(content, type),
      mentionedJid: contextInfo.mentionedJid || [],
      isOwner,
      isAdmin,
      isBotAdmin,
      groupMetadata,
      quoted: null,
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
      const qSender = utils.normalizeJid(contextInfo.participant);
      const qKey = {
        remoteJid: chat,
        fromMe: qSender === botJid,
        id: contextInfo.stanzaId,
        participant: isGroup ? qSender : undefined,
      };
      m.quoted = {
        id: contextInfo.stanzaId,
        chat,
        sender: qSender,
        senderNumber: utils.extractNumber(qSender),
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
