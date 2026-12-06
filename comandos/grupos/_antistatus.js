import { applyPunishment } from '../../libreria/moderation.js';

const STATUS_TYPES = new Set([
  'groupStatusMentionMessage',
  'statusMentionMessage',
  'groupStatusMessage',
  'groupStatusMessageV2',
]);

const hasStatusNode = obj => {
  let cur = obj;
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i++) {
    for (const key of STATUS_TYPES) {
      if (cur[key]) return true;
    }
    if (cur.contextInfo?.isGroupStatus) return true;
    cur =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.associatedChildMessage?.message ||
      cur.editedMessage?.message ||
      cur.message;
  }
  return false;
};

const isStatusMessage = m => {
  if (STATUS_TYPES.has(m.type) || STATUS_TYPES.has(m.quoted?.type)) return true;
  if (m.msg?.contextInfo?.isGroupStatus || m.quoted?.msg?.contextInfo?.isGroupStatus) return true;
  return hasStatusNode(m.raw?.message) || hasStatusNode(m.msg?.contextInfo?.quotedMessage);
};

export default {
  async before(m, { bot, db, group }) {
    if (!m.isGroup || !group || !group.antistatus) return;
    if (m.isAdmin || m.isOwner || m.raw?.key?.fromMe) return;
    if (!m.isBotAdmin) return;
    if (!isStatusMessage(m)) return;

    await m.delete().catch(() => {});
    if (STATUS_TYPES.has(m.quoted?.type)) {
      await m.quoted.delete?.().catch(() => {});
    }
    await applyPunishment(m, { bot, db, group, reason: 'Anti-Status' });
    return true;
  },
};
