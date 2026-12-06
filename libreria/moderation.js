import { resolvePersonality } from './personalidades.js';

const resolveParticipantId = m => {
  const targetNum = m.senderNumber;
  const participants = m.groupMetadata?.participants || [];
  const part = participants.find(p =>
    [p.id, p.phoneNumber, p.lid].filter(Boolean).some(id => id.split(':')[0].split('@')[0] === targetNum)
  );
  return part?.id || m.sender;
};

export async function applyPunishment(m, { bot, db, group, reason }) {
  const personality = resolvePersonality(group?.personality, 'antilink');
  const e1 = personality.emoji('🍙');
  const e2 = personality.emoji('🌳');
  const targetId = resolveParticipantId(m);
  const tag = `@${m.senderNumber || targetId.split('@')[0]}`;

  if (group.advertencias) {
    const warnings = { ...(group.warnings || {}) };
    const count = (warnings[m.sender] || 0) + 1;

    if (count > 3) {
      delete warnings[m.sender];
      db.updateGroup(m.chat, { warnings });
      await bot.send(m.chat, {
        text: `${e1} ${tag} superó las 3 advertencias (${reason}) y fue eliminado del grupo.`,
        mentions: [targetId],
      });
      await bot.sock.groupParticipantsUpdate(m.chat, [targetId], 'remove').catch(() => {});
      return;
    }

    warnings[m.sender] = count;
    db.updateGroup(m.chat, { warnings });
    await bot.send(m.chat, {
      text: `${e2} ${tag} recibió una advertencia por ${reason} (${count}/3). Al superar 3 advertencias será eliminado.`,
      mentions: [targetId],
    });
    return;
  }

  await bot.send(m.chat, {
    text: `${e1} ${tag} fue eliminado por ${reason}.`,
    mentions: [targetId],
  });
  await bot.sock.groupParticipantsUpdate(m.chat, [targetId], 'remove').catch(() => {});
}
