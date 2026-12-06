import { applyPunishment } from '../../libreria/moderation.js';

const isStatusMessage = m => {
  const raw = m.raw?.message;
  const quotedRaw = m.msg?.contextInfo?.quotedMessage;
  return Boolean(
    m.type === 'groupStatusMentionMessage' ||
    m.type === 'statusMentionMessage' ||
    m.quoted?.type === 'groupStatusMentionMessage' ||
    m.quoted?.type === 'statusMentionMessage' ||
    raw?.groupStatusMentionMessage ||
    raw?.statusMentionMessage ||
    quotedRaw?.groupStatusMentionMessage ||
    quotedRaw?.statusMentionMessage
  );
};

export default {
  async before(m, { bot, db, group }) {
    if (!m.isGroup || !group || !group.antistatus) return;
    if (m.isAdmin || m.isOwner || m.raw?.key?.fromMe) return;
    if (!m.isBotAdmin) return;
    if (!isStatusMessage(m)) return;

    await m.delete().catch(() => {});
    if (m.quoted?.type === 'groupStatusMentionMessage' || m.quoted?.type === 'statusMentionMessage') {
      await m.quoted.delete?.().catch(() => {});
    }
    await applyPunishment(m, { bot, db, group, reason: 'Anti-Status' });
    return true;
  },
};
