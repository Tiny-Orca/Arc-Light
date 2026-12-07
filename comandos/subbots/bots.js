export default {
  name: 'bots',
  aliases: ['sockets', 'listbots'],
  description: 'Muestra los bots (Principal y Sub-Bots) activos.',
  async execute(m, { args, db, subbots, personality, utils }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    const showAll = args[0]?.toLowerCase() === 'all';
    const group = m.isGroup ? db.getGroup(m.chat) : null;
    const primaryBot = group?.primaryBot || null;
    const participants = m.groupMetadata?.participants || [];

    const allBots = subbots?.getActiveBots(null, true) || [];
    const shownBots = subbots?.getActiveBots(m, showAll) || [];
    const mainCount = allBots.filter(b => b.isMain).length;
    const subCount = allBots.filter(b => !b.isMain).length;

    const mentions = [];
    const lines = [];

    for (const b of shownBots) {
      const { jid, tag } = utils.mentionOf(b.jid || b.number, participants);
      if (jid) mentions.push(jid);
      const role = b.isMain ? `Principal · ${globalThis.botName}` : 'Sub-Bot';
      const tags = [
        primaryBot === b.number ? 'Primario' : '',
        b.selfMode ? 'Privado' : '',
      ].filter(Boolean).join(' · ');
      const extra = tags ? ` [${tags}]` : '';
      lines.push(`> • *${role}*${extra} › ${tag} \`(${utils.formatUptime(b.uptimeMs)})\``);
    }

    const title = showAll || !m.isGroup
      ? `*Sesiones activas (${lines.length}):*`
      : `*Bots en este grupo (${lines.length}):*`;
    const body = lines.length ? lines.join('\n') : '> • Ninguno.';

    const text = `${e1} *Sockets Activos (${allBots.length})* ${e3}
> ${e2} *Principal:* \`${mainCount}\` | *Sub-Bots:* \`${subCount}/${subbots?.maxSubbots ?? 50}\`

${title}
${body}`;

    await m.reply({ text, mentions });
  },
};
