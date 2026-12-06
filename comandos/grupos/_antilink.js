import { applyPunishment } from '../../libreria/moderation.js';

const WA_LINK_REGEX = /(https?:\/\/)?(chat\.whatsapp\.com\/[0-9A-Za-z]{20,24}|whatsapp\.com\/channel\/[0-9A-Za-z_-]{15,30})/i;
const ANY_LINK_REGEX = /(https?:\/\/[^\s]+|www\.[^\s]+|chat\.whatsapp\.com\/[0-9A-Za-z]+|whatsapp\.com\/channel\/[0-9A-Za-z_-]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|gg|me|co|es|mx|ar|xyz|app|dev|tv|ly|be)(?:\/[^\s]*)?)/i;

const extractSearchableText = m => {
  const parts = [
    m.body,
    m.msg?.caption,
    m.msg?.text,
    m.msg?.matchedText,
    m.msg?.canonicalUrl,
    m.msg?.title,
    m.msg?.description,
  ];
  return parts.filter(Boolean).join(' ');
};

export default {
  async before(m, { bot, db, group }) {
    if (!m.isGroup || !group) return;
    if (group.antilink !== 'base' && group.antilink !== 'all') return;
    if (m.isAdmin || m.isOwner || m.raw?.key?.fromMe) return;
    if (!m.isBotAdmin) return;

    const content = extractSearchableText(m);
    if (!content) return;
    const regex = group.antilink === 'all' ? ANY_LINK_REGEX : WA_LINK_REGEX;
    if (!regex.test(content)) return;

    await m.delete().catch(() => {});
    const reason = group.antilink === 'all' ? 'Anti-Link (--all)' : 'Anti-Link (--base)';
    await applyPunishment(m, { bot, db, group, reason });
    return true;
  },
};
