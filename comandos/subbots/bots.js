export default {
  name: 'bots',
  aliases: ['sockets', 'listbots'],
  description: 'Muestra los bots (Principal y Sub-Bots) activos.',
  async execute(m, { args, bot, subbots, personality, utils }) {
    const divider = personality.menu?.divider;
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('✨');

    const showAll = args[0]?.toLowerCase() === 'all';
    const mainBot = subbots?.mainBot || bot;
    const mainNum = (mainBot?.sock?.user?.id || '').split(':')[0].split('@')[0].replace(/\D/g, '');
    const mainJid = mainNum ? `${mainNum}@s.whatsapp.net` : '';

    const participants = m.isGroup ? (m.groupMetadata?.participants || []) : [];
    const groupNums = new Set();
    for (const p of participants) {
      for (const raw of [p.id, p.phoneNumber, p.lid]) {
        if (raw) groupNums.add(raw.split(':')[0].split('@')[0].replace(/\D/g, ''));
      }
    }

    const activeSubs = (subbots?.list?.() || []).filter(s => s.connected);
    const totalBots = (mainNum ? 1 : 0) + activeSubs.length;
    const mentions = [];
    const lines = [];

    if (mainNum && (showAll || !m.isGroup || groupNums.has(mainNum))) {
      mentions.push(mainJid);
      lines.push(`• [Owner *${globalThis.botName}*] › @${mainNum} \`(${utils.formatUptime(mainBot.stats?.uptimeMs || 0)})\``);
    }

    for (const s of activeSubs) {
      if (!showAll && m.isGroup && !groupNums.has(s.number)) continue;
      if (s.jid) mentions.push(s.jid);
      lines.push(`• [Sub-Bot] › @${s.number} \`(${utils.formatUptime(s.uptimeMs)})\``);
    }

    const text = [
      divider,
      `${e1} *Sockets Activos (${totalBots})* ${e3}`,
      `> ${e2} *Principal:* \`${mainNum ? 1 : 0}\`  |  *Sub-Bots:* \`${activeSubs.length}/${subbots?.maxSubbots ?? 50}\``,
      '',
      showAll || !m.isGroup ? `*Lista completa (${lines.length}):*` : `*Bots en este grupo (${lines.length}):*`,
      ...(lines.length ? lines : ['> _Ningún bot listado aquí._']),
      divider,
    ].filter(v => v !== undefined && v !== null).join('\n');

    await m.reply({ text, mentions });
  },
};
