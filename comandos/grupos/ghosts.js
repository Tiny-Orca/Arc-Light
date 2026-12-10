const TYPE_NAMES = {
  conversation: 'Texto',
  extendedTextMessage: 'Texto',
  imageMessage: 'Imagen',
  videoMessage: 'Video',
  stickerMessage: 'Sticker',
  audioMessage: 'Audio/Nota',
  documentMessage: 'Documento',
  viewOnceMessageV2: 'Efímero',
  reactionMessage: 'Reacción',
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const numOf = jid => String(jid || '').split(':')[0].split('@')[0].replace(/\D/g, '');

const mergeEntries = (usersDB, idSet) => {
  let messages = 0;
  const byLabel = new Map();
  for (const [k, v] of Object.entries(usersDB)) {
    if (!v || !idSet.has(numOf(k))) continue;
    messages += v.messages || 0;
    for (const [type, count] of Object.entries(v)) {
      if (type === 'messages' || type === 'last' || typeof count !== 'number' || count <= 0) continue;
      const label = TYPE_NAMES[type] || type;
      byLabel.set(label, (byLabel.get(label) || 0) + count);
    }
  }
  return { messages, byLabel };
};

export default {
  name: 'ghosts',
  aliases: ['fantasmas', 'inactivos', 'check'],
  description: 'Analiza la actividad del grupo, identifica inactivos y los elimina.',
  group: true,
  async execute(m, { personality, bot, db, utils, subbots, args, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    const meta = await bot.sock.groupMetadata(m.chat).catch(() => m.groupMetadata);
    const participants = meta?.participants || [];
    const usersDB = db.getGroup(m.chat).users || {};
    const sub = args[0]?.toLowerCase();

    if (sub === 'info' || sub === 'stats') {
      const target = m.mentionedJid[0] || m.quoted?.sender || m.senderLid || m.sender;
      const { jid, tag, part } = utils.mentionOf(target, participants);
      const idSet = new Set([target, jid, part?.id, part?.lid, part?.phoneNumber].map(numOf).filter(Boolean));
      const { messages, byLabel } = mergeEntries(usersDB, idSet);

      const details = [...byLabel.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => `> • *${label}:* ${count}`)
        .join('\n');

      const text = `${e1} *Análisis de Actividad* ${e3}
> ${e2} *Usuario:* ${tag}
> • *Total de mensajes:* ${messages}

*Desglose:*
${details || '> • Sin actividad registrada.'}`;
      return m.reply({ text, mentions: jid ? [jid] : [] });
    }

    const botIds = new Set([bot.number, bot.sock.user?.id, bot.sock.user?.lid].map(numOf).filter(Boolean));
    const ghosts = [];
    const actives = [];

    for (const p of participants) {
      const idSet = new Set([p.id, p.lid, p.phoneNumber].map(numOf).filter(Boolean));
      const isOwnBot = [...idSet].some(id => botIds.has(id) || subbots?.isBotConnected(id));
      if (isOwnBot) continue;

      const { jid, tag } = utils.mentionOf(p, participants);
      if (!jid) continue;

      const { messages } = mergeEntries(usersDB, idSet);
      if (messages === 0) ghosts.push({ part: p, jid, tag });
      else actives.push({ part: p, jid, tag, count: messages });
    }

    if (sub !== 'kick') {
      actives.sort((a, b) => b.count - a.count);
      const top = actives.slice(0, 5);
      const shownGhosts = ghosts.slice(0, 20);
      const topLines = top.map((u, i) => `> ${i + 1}. ${u.tag} \`(${u.count})\``).join('\n');
      const ghostLines = shownGhosts.map(g => `> • ${g.tag}`).join('\n');
      const more = ghosts.length > shownGhosts.length ? `\n> _... y ${ghosts.length - shownGhosts.length} más._` : '';

      const total = ghosts.length + actives.length;
      const text = `${e1} *Actividad del Grupo* ${e3}
> ${e2} *Miembros:* \`${total}\` | *Activos:* \`${actives.length}\` | *Inactivos:* \`${ghosts.length}\`

*Top activos:*
${topLines || '> • Sin actividad registrada.'}

*Inactivos:*
${ghostLines || '> • Ninguno.'}${more}

> • *${prefix}ghosts info @user* · *${prefix}ghosts kick*`;

      const mentions = [...new Set([...top.map(u => u.jid), ...shownGhosts.map(g => g.jid)])];
      return m.reply({ text, mentions });
    }

    if (!m.isOwner && !(await m.checkGroupAdmin())) {
      return m.reply(`> ${e2} Esta acción está reservada para administradores.`);
    }
    if (!m.isBotAdmin) {
      return m.reply(`> ${e2} El bot necesita ser administrador.`);
    }

    const targets = ghosts.filter(g => !g.part.admin).map(g => g.part.id || g.jid);
    if (!targets.length) {
      return m.reply(`> ${e2} No hay usuarios inactivos eliminables.`);
    }

    await m.reply(`${e1} *Purga iniciada* ${e3}\n> ${e2} Eliminando *${targets.length}* usuarios inactivos.`);
    let ok = 0;
    let fail = 0;
    for (const id of targets) {
      try {
        await bot.sock.groupParticipantsUpdate(m.chat, [id], 'remove');
        ok++;
        await sleep(1500);
      } catch {
        fail++;
      }
    }

    const text = `${e1} *Limpieza finalizada* ${e3}
> • *Eliminados:* ${ok}
> • *Omitidos/Error:* ${fail}`;
    return m.reply(text);
  },
};
