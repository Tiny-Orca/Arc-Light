import { spawn } from 'child_process';
import { personalityImage } from '../../libreria/personalidades.js';

const WELCOME_AUDIOS = [
  { url: 'https://u.pone.rs/cznldzjp.mp3', ogg: false },
  { url: 'https://u.pone.rs/qnqcdjab.ogg', ogg: true },
];

const BYE_AUDIOS = [
  { url: 'https://u.pone.rs/yehaores.mp3', ogg: false },
  { url: 'https://u.pone.rs/eaglcjxl.ogg', ogg: true, maxSec: 43 },
];

const BATCH_MS = 2500;
const pending = new Map();

const toOpus = (buf, maxSec) => new Promise((resolve, reject) => {
  const args = [
    '-i', 'pipe:0',
    ...(maxSec ? ['-t', String(maxSec)] : []),
    '-vn',
    '-c:a', 'libopus',
    '-b:a', '64k',
    '-vbr', 'on',
    '-f', 'ogg',
    'pipe:1',
  ];
  const ff = spawn('ffmpeg', args);
  const out = [];
  ff.stdout.on('data', chunk => out.push(chunk));
  ff.on('error', reject);
  ff.on('close', code => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg ${code}`))));
  ff.stdin.end(buf);
});

const getOpusAudio = async ({ url, ogg, maxSec }) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Audio ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  if (ogg && !maxSec) return { audio: raw, mimetype: 'audio/ogg; codecs=opus' };
  try {
    return { audio: await toOpus(raw, maxSec), mimetype: 'audio/ogg; codecs=opus' };
  } catch {
    return { audio: raw, mimetype: ogg ? 'audio/ogg; codecs=opus' : 'audio/mpeg' };
  }
};

const pick = list => list[Math.floor(Math.random() * list.length)];

const getAvatar = async (sock, jids, menuImg) => {
  for (const jid of jids) {
    try {
      const pp = await sock.profilePictureUrl(jid, 'image');
      if (pp) return { url: pp };
    } catch {}
  }
  try {
    const img = await personalityImage(menuImg);
    if (img) return img;
  } catch {}
  return { url: globalThis.img };
};

const flushBatch = async key => {
  const batch = pending.get(key);
  if (!batch) return;
  pending.delete(key);

  const { bot, id, action, personality, jids } = batch;
  const sock = bot.sock;
  if (!sock || !jids.length) return;

  const meta = await sock.groupMetadata(id).catch(() => null);
  const groupName = meta?.subject || 'este grupo';
  const members = meta?.participants?.length || 0;
  const tags = jids.map(j => `@${j.split(':')[0].split('@')[0]}`).join(', ');
  const plural = jids.length > 1;
  const divider = personality.menu?.divider;
  const e1 = personality.emoji('🍙');
  const e2 = personality.emoji('🌳');
  const e3 = personality.emoji('✨');

  const line = action === 'add'
    ? (plural
      ? `${e1} ¡Hola ${tags}! Bienvenidos a *${groupName}*, qué bueno tenerlos por aquí ${e3}`
      : `${e1} ¡Hola ${tags}! Bienvenido/a a *${groupName}*, qué bueno tenerte por aquí ${e3}`)
    : `${e1} ¡Hasta luego ${tags}! Gracias por haber sido parte de *${groupName}* ${e3}`;

  const caption = [
    divider,
    line,
    action === 'add'
      ? `> ${e2} Ya somos *${members}* miembros en el grupo.`
      : `> ${e2} Ahora quedamos *${members}* miembros en el grupo.`,
    divider,
    '> Puedes usar .menu para ver todos los comandos disponibles',
  ].filter(Boolean).join('\n');

  const image = await getAvatar(sock, jids, personality.menu?.image);
  await bot.send(id, { image, caption, mentions: jids }).catch(() => {});

  try {
    const item = pick(action === 'add' ? WELCOME_AUDIOS : BYE_AUDIOS);
    const { audio, mimetype } = await getOpusAudio(item);
    await bot.send(id, { audio, mimetype, ptt: true });
  } catch {}
};

export default {
  async onParticipants(bot, update, { db, personality }) {
    const { id, participants = [], action } = update;
    if (action !== 'add' && action !== 'remove') return;
    const group = db.getGroup(id);
    const enabled = action === 'add'
      ? (group.welcomeSet ? group.welcome : true)
      : (group.byeSet ? group.bye : true);
    if (!enabled) return;

    const jids = participants
      .map(e => (typeof e === 'string' ? e : (e?.id || e?.phoneNumber || e?.jid)))
      .filter(Boolean);
    if (!jids.length) return;

    const key = `${id}:${action}`;
    const existing = pending.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      for (const j of jids) {
        if (!existing.jids.includes(j)) existing.jids.push(j);
      }
      existing.timer = setTimeout(() => void flushBatch(key), BATCH_MS);
    } else {
      pending.set(key, {
        bot,
        id,
        action,
        personality,
        jids: [...new Set(jids)],
        timer: setTimeout(() => void flushBatch(key), BATCH_MS),
      });
    }
  },
};
