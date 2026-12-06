export default {
  name: 'bots',
  aliases: ['sockets', 'listbots'],
  description: 'Muestra los bots (Principal y Sub-Bots) activos.',
  async execute(m, { args, bot, subbots, personality, utils }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const showAll = args[0]?.toLowerCase() === 'all';
    const mainBot = subbots?.mainBot || bot;
    const mainNum = cleanNum(mainBot?.sock?.user?.id);
    const groupNums = getGroupNums(m);
    const activeSubs = (subbots?.list?.() || []).filter(s => s.connected);

    const mentions = [];
    const lines = [];

    if (mainNum && (showAll || !m.isGroup || groupNums.has(mainNum))) {
      mentions.push(`${mainNum}@s.whatsapp.net`);
      lines.push(`> • [Owner *${globalThis.botName}*] › @${mainNum} \`(${utils.formatUptime(mainBot.stats?.uptimeMs || 0)})\``);
    }

    for (const s of activeSubs) {
      if (!showAll && m.isGroup && !groupNums.has(s.number)) continue;
      if (s.jid) mentions.push(s.jid);
      lines.push(`> • [Sub-Bot] › @${s.number} \`(${utils.formatUptime(s.uptimeMs)})\``);
    }

    const total = (mainNum ? 1 : 0) + activeSubs.length;
    const title = showAll || !m.isGroup ? `*Lista completa (${lines.length}):*` : `*Bots en este grupo (${lines.length}):*`;
    const body = lines.length ? lines.join('\n') : '> _Ningún bot listado aquí._';

    const text = `${e1} *Sockets Activos (${total})* ${e3}
> ${e2} *Principal:* \`${mainNum ? 1 : 0}\` | *Sub-Bots:* \`${activeSubs.length}/${subbots?.maxSubbots ?? 50}\`

${title}
${body}`;

    await m.reply({ text, mentions });
  },
};

const cleanNum = jid => String(jid || '').split(':')[0].split('@')[0].replace(/\D/g, '');

const getGroupNums = m => {
  const set = new Set();
  if (!m.isGroup) return set;
  for (const p of m.groupMetadata?.participants || []) {
    for (const raw of [p.id, p.phoneNumber, p.lid]) {
      const n = cleanNum(raw);
      if (n) set.add(n);
    }
  }
  return set;
};
