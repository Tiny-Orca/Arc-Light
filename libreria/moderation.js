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
  const e3 = personality.emoji('✨');
  const targetId = resolveParticipantId(m);
  const tag = `@${m.senderNumber || targetId.split('@')[0]}`;

  if (group.advertencias) {
    const warnings = { ...(group.warnings || {}) };
    const count = (warnings[m.sender] || 0) + 1;

    if (count > 3) {
      delete warnings[m.sender];
      db.updateGroup(m.chat, { warnings });
      await bot.send(m.chat, {
        text: `${e1} ${tag} superaste las *3* advertencias por *${reason}* y fuiste expulsado del grupo ${e3}`,
        mentions: [targetId],
      });
      await bot.sock.groupParticipantsUpdate(m.chat, [targetId], 'remove').catch(() => {});
      return;
    }

    warnings[m.sender] = count;
    db.updateGroup(m.chat, { warnings });
    await bot.send(m.chat, {
      text: `${e2} ${tag} esta es tu advertencia *#${count}* por *${reason}*; al superar las *3*, serás expulsado ${e3}`,
      mentions: [targetId],
    });
    return;
  }

  await bot.send(m.chat, {
    text: `${e1} ${tag} fuiste expulsado por *${reason}* ${e3}`,
    mentions: [targetId],
  });
  await bot.sock.groupParticipantsUpdate(m.chat, [targetId], 'remove').catch(() => {});
}
