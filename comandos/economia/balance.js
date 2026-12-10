import db from '../../libreria/db.js';

const num = j => String(j || '').split('@')[0].split(':')[0];
const fmt = n => Number(n || 0).toLocaleString('en-US');

function resolveTarget(m) {
  const raw = m.quoted?.senderJid || m.mentionedJid?.[0] || '';
  if (!raw) return { jid: m.sender, mention: m.sender };
  let jid = raw;
  const part = (m.groupMetadata?.participants || []).find(q =>
    [q.id, q.lid, q.phoneNumber, q.jid].some(v => v && (v === raw || num(v) === num(raw))));
  if (part?.phoneNumber) jid = `${num(part.phoneNumber)}@s.whatsapp.net`;
  return { jid, mention: raw };
}

export default {
  name: 'balance',
  aliases: ['bal', 'coins', 'cartera'],
  description: 'Consultar el saldo de tu cartera.',

  async execute(m, { personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const { jid, mention } = resolveTarget(m);
    const user = db.getUser(jid);
    return m.reply({
      text: `${e1} *Balance* ${e3}\n> ${e2} @${num(mention)}\n> • Cartera › *¥${fmt(user.coins)}*`,
      mentions: [mention]
    });
  },
};
