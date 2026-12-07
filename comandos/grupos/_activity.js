const IGNORED_TYPES = new Set([
  'protocolMessage',
  'senderKeyDistributionMessage',
  'messageContextInfo',
  'ephemeralMessage',
]);

export default {
  before(m, { db }) {
    if (!m.isGroup || m.fromMe || m.raw?.key?.fromMe) return;
    if (!m.type || IGNORED_TYPES.has(m.type)) return;
    db.recordActivity(m.chat, m.senderLid || m.sender, m.type);
  },
};
