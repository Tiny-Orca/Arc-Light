import crypto from 'crypto';
import { downloadContentFromMessage } from 'bugleys';

export const BOT_ID_PREFIX = 'ARCLIGHT';

export class Utils {
  #urlPattern = /https?:\/\/[^\s/$.?#].[^\s]*/i;
  #ignoredSuffixes = ['@g.us', '@broadcast'];

  constructor(opts = {}) {
    if (opts.urlPattern) this.#urlPattern = opts.urlPattern;
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  isLid(jid = '') {
    return jid.endsWith('@lid');
  }

  isPn(jid = '') {
    return jid.endsWith('@s.whatsapp.net');
  }

  normalizeJid(jid = '') {
    if (!jid) return '';
    if (jid.endsWith('@lid')) {
      const clean = jid.split(':')[0].replace(/[^0-9]/g, '');
      return clean ? `${clean}@lid` : jid;
    }
    if (this.#ignoredSuffixes.some(suffix => jid.endsWith(suffix))) return jid;
    const clean = jid.split(':')[0].replace(/[^0-9]/g, '');
    return clean ? `${clean}@s.whatsapp.net` : jid;
  }

  extractNumber(jid = '') {
    return this.normalizeJid(jid).split('@')[0];
  }

  mentionOf(target, participants = []) {
    const raw = typeof target === 'object' && target !== null
      ? (target.id || target.phoneNumber || target.lid || '')
      : String(target || '');
    const clean = this.normalizeJid(raw);
    let part = typeof target === 'object' && target !== null ? target : null;
    if (!part && clean && participants.length) {
      const num = clean.split('@')[0];
      part = participants.find(p =>
        [p.id, p.phoneNumber, p.lid].filter(Boolean).some(v => this.normalizeJid(v).split('@')[0] === num)
      ) || null;
    }
    const jid = this.normalizeJid(part?.id || clean);
    const tag = jid ? `@${jid.split('@')[0]}` : '';
    return { jid, tag, part };
  }

  isUrl(text = '') {
    return this.#urlPattern.test(text);
  }

  formatUptime(ms) {
    const sec = Math.floor((ms / 1000) % 60);
    const min = Math.floor((ms / (1000 * 60)) % 60);
    const hrs = Math.floor((ms / (1000 * 60 * 60)) % 24);
    const days = Math.floor(ms / (1000 * 60 * 60 * 24));

    const parts = [];
    if (days) parts.push(`${days}d`);
    if (hrs) parts.push(`${hrs}h`);
    if (min) parts.push(`${min}m`);
    parts.push(`${sec}s`);
    return parts.join(' ');
  }

  generateBotId() {
    return `${BOT_ID_PREFIX}${crypto.randomBytes(7).toString('hex').toUpperCase()}`;
  }

  isOwnBotId(id = '') {
    return typeof id === 'string' && id.startsWith(BOT_ID_PREFIX);
  }

  async downloadMediaBuffer(mediaMessage, mediaType) {
    const stream = await downloadContentFromMessage(mediaMessage, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
}

export default new Utils();
