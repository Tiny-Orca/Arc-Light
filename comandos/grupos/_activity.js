export default {
  before(m, { db }) {
    if (!m.isGroup) return;
    const group = db.getGroup(m.chat);
    const users = { ...(group.users || {}) };
    const entry = { ...(users[m.sender] || { messages: 0 }) };
    entry.messages = (entry.messages || 0) + 1;
    entry[m.type] = (entry[m.type] || 0) + 1;
    users[m.sender] = entry;
    db.updateGroup(m.chat, { users });
  },
};
