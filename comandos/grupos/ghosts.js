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
const numOf = jid => String(jid || '').split(':')[0].split('@')[0];

export default {
  name: 'ghosts',
  aliases: ['fantasmas', 'inactivos', 'check'],
  description: 'Analiza la actividad del grupo, identifica inactivos y los elimina.',
  group: true,
  async execute(m, { personality, bot, db, utils, args, prefix }) {
    const usersDB = db.getGroup(m.chat).users || {};
    const sub = args[0]?.toLowerCase();

    if (sub === 'info' || sub === 'stats') {
      const target = m.mentionedJid[0] || m.quoted?.sender || m.sender;
      const participants = m.groupMetadata?.participants || [];
      const { jid, tag, part } = utils.mentionOf(target, participants);
      const nums = new Set([numOf(target), numOf(jid), numOf(part?.phoneNumber)].filter(Boolean));
      const found = Object.entries(usersDB).find(([k]) => nums.has(numOf(k)))?.[1] || { messages: 0 };
      const details = Object.entries(found)
        .filter(([k, v]) => k !== 'messages' && typeof v === 'number')
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `- ${TYPE_NAMES[k] || k}: ${v}`)
        .join('\n');
      const txt = `${personality.emoji('🍙')} *Análisis de actividad*\n- Usuario: ${tag}\n- *Total mensajes:* ${found.messages || 0}\n\n*Desglose:*\n${details || '- Sin datos detallados.'}`;
      return m.reply({ text: txt, mentions: [jid] });
    }

    const participants = m.groupMetadata?.participants || [];
    const botIds = new Set([bot.number, bot.sock.user?.id, bot.sock.user?.lid].filter(Boolean).map(numOf));
    const byNum = new Map();
    for (const [k, v] of Object.entries(usersDB)) byNum.set(numOf(k), (byNum.get(numOf(k)) || 0) + (v?.messages || 0));

    const ghosts = [];
    const actives = [];
    for (const p of participants) {
      const ids = [p.id, p.phoneNumber, p.lid].filter(Boolean).map(numOf);
      if (ids.some(id => botIds.has(id))) continue;
      const count = ids.reduce((acc, id) => Math.max(acc, byNum.get(id) || 0), 0);
      const mJid = utils.normalizeJid(p.id || p.lid || p.phoneNumber);
      if (count === 0) ghosts.push({ ...p, mentionJid: mJid });
      else actives.push({ id: mJid, num: numOf(mJid), count });
    }

    if (sub !== 'kick') {
      actives.sort((a, b) => b.count - a.count);
      const top3 = actives.slice(0, 3).map((u, i) => `${i + 1}. @${u.num} (${u.count})`).join('\n');
      const preview = ghosts.slice(0, 10).map(p => `▸ @${numOf(p.mentionJid)}`).join('\n');
      const more = ghosts.length > 10 ? `\n... y ${ghosts.length - 10} más.` : '';
      const txt =
        `${personality.emoji('🍙')} *Radiografía del grupo*\n\n` +
        `- Total miembros: ${participants.length}\n` +
        `- Inactivos (0 msgs): ${ghosts.length}\n` +
        `- Activos: ${actives.length}\n\n` +
        `*Top activos:*\n${top3 || 'Nadie ha hablado aún.'}\n\n` +
        `*Fantasmas:*\n${preview || 'Ninguno.'}${more}\n\n` +
        `> *${prefix}ghosts info @user* · *${prefix}ghosts kick*`;
      const mentions = [...actives.slice(0, 3).map(u => u.id), ...ghosts.slice(0, 10).map(p => p.mentionJid)];
      return m.reply({ text: txt, mentions });
    }

    if (!m.isAdmin) return m.reply(`> ${personality.emoji('🌳')} Solo administradores pueden iniciar la purga.`);
    if (!m.isBotAdmin) return m.reply(`> ${personality.emoji('🌳')} El bot necesita ser administrador.`);
    const targets = ghosts.filter(p => !p.admin).map(p => p.id);
    if (!targets.length) return m.reply(`> ${personality.emoji('🌳')} No hay fantasmas eliminables.`);

    await m.reply(`> ${personality.emoji('🌳')} *Purga iniciada:* ${targets.length} usuarios (se conservan administradores).`);
    let ok = 0, fail = 0;
    for (const id of targets) {
      try {
        await bot.sock.groupParticipantsUpdate(m.chat, [id], 'remove');
        ok++;
        await sleep(1500);
      } catch {
        fail++;
      }
    }
    await m.reply(`> ${personality.emoji('🌳')} *Limpieza finalizada*\n• Eliminados: ${ok}\n• Protegidos/Error: ${fail}`);
  },
};
