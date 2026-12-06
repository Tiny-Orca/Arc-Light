export default {
  before(m, { db }) {
    if (!m.isGroup) return;
    db.recordActivity(m.chat, m.sender, m.type);
  },
};
