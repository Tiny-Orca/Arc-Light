import { resolvePersonality } from './personalidades.js';
import utils from './utils.js';

const resolveTarget = m => {
  const candidates = [
    m.sender,
    m.senderJid,
    m.senderLid,
    m.raw?.key?.participant,
    m.raw?.key?.participantAlt,
  ].filter(Boolean).map(x => utils.normalizeJid(x));
  const participants = m.groupMetadata?.participants || [];
  const part = participants.find(p =>
    [p.id, p.phoneNumber, p.lid].filter(Boolean).some(id => candidates.includes(utils.normalizeJid(id)))
  );
  const kickId = part?.id || m.sender;
  const pn =
    (part?.phoneNumber && utils.isPn(utils.normalizeJid(part.phoneNumber)) ? utils.normalizeJid(part.phoneNumber) : null) ||
    candidates.find(x => utils.isPn(x)) ||
    null;
  const mentionId = pn || kickId;
  const tag = `@${mentionId.split(':')[0].split('@')[0]}`;
  return { kickId, mentionId, tag };
};

export async function applyPunishment(m, { bot, db, group, reason }) {
  const personality = resolvePersonality(group?.personality, 'antilink');
  const e1 = personality.emoji('🍙');
  const e2 = personality.emoji('🌳');
  const e3 = personality.emoji('🍁');
  const { kickId, mentionId, tag } = resolveTarget(m);

  if (group.advertencias) {
    const warnings = { ...(group.warnings || {}) };
    const count = (warnings[m.sender] || 0) + 1;

    if (count > 3) {
      delete warnings[m.sender];
      db.updateGroup(m.chat, { warnings });
      await bot.send(m.chat, {
        text:
          `${e1} ${tag} superaste las *3* advertencias por \`${reason}\`\n` +
          `> _Fuiste expulsado del grupo_ ${e3}`,
        mentions: [mentionId],
      });
      await bot.sock.groupParticipantsUpdate(m.chat, [kickId], 'remove').catch(() => {});
      return;
    }

    warnings[m.sender] = count;
    db.updateGroup(m.chat, { warnings });
    await bot.send(m.chat, {
      text:
        `${e2} ${tag} esta es tu advertencia *#${count}* por \`${reason}\`\n` +
        `> _Al superar las *3* advertencias serás expulsado del grupo_ ${e3}`,
      mentions: [mentionId],
    });
    return;
  }

  await bot.send(m.chat, {
    text: `${e1} ${tag} fuiste expulsado por \`${reason}\` ${e3}`,
    mentions: [mentionId],
  });
  await bot.sock.groupParticipantsUpdate(m.chat, [kickId], 'remove').catch(() => {});
}
