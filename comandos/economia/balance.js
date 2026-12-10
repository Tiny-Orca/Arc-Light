import db from '../../libreria/db.js';
import serializer from '../../libreria/utils2.js';

const num = j => String(j || '').split('@')[0].split(':')[0];
const fmt = n => Number(n || 0).toLocaleString('en-US');

export default {
  name: 'balance',
  aliases: ['bal', 'coins', 'cartera'],
  description: 'Consultar el saldo de tu cartera.',

  async execute(m, { bot, personality }) {
    if (m.sender && m.senderLid) db.linkUser(m.sender, m.senderLid);
    const { jid = m.sender, mention = m.sender } = await serializer.resolveTarget(bot, m, { fallbackSelf: true }) || {};
    const text = `${personality.emoji('🍙')} *Balance* ${personality.emoji('🍁')}\n> ${personality.emoji('🌳')} @${num(mention)}\n> • Cartera › *¥${fmt(db.getUser(jid).coins)}*`;
    return m.reply({ text, mentions: [mention] });
  },
};
