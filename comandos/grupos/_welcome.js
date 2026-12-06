import { spawn } from 'child_process';
import { personalityImage } from '../../libreria/personalidades.js';

const AUDIO_WELCOME = 'https://u.pone.rs/cznldzjp.mp3';
const AUDIO_BYE = 'https://u.pone.rs/yehaores.mp3';
const BATCH_MS = 2500;
const pending = new Map();

const toOpus = buf => new Promise((resolve, reject) => {
  const ff = spawn('ffmpeg', [
    '-i', 'pipe:0',
    '-vn',
    '-c:a', 'libopus',
    '-b:a', '64k',
    '-vbr', 'on',
    '-f', 'ogg',
    'pipe:1',
  ]);
  const out = [];
  ff.stdout.on('data', chunk => out.push(chunk));
  ff.on('error', reject);
  ff.on('close', code => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg ${code}`))));
  ff.stdin.end(buf);
});

const getOpusAudio = async url => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Audio ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  try {
    return { audio: await toOpus(raw), mimetype: 'audio/ogg; codecs=opus' };
  } catch {
    return { audio: raw, mimetype: 'audio/mpeg' };
  }
};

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

  const caption = action === 'add'
    ? (plural
      ? `¡Hola ${tags}! Bienvenidos a *${groupName}*, qué bueno tenerlos por aquí. Ya somos ${members} miembros.`
      : `¡Hola ${tags}! Bienvenido/a a *${groupName}*, qué bueno tenerte por aquí. Ya somos ${members} miembros.`)
    : (plural
      ? `¡Hasta luego ${tags}! Gracias por haber sido parte de *${groupName}*, ahora quedamos ${members} miembros.`
      : `¡Hasta luego ${tags}! Gracias por haber sido parte de *${groupName}*, ahora quedamos ${members} miembros.`);

  const image = await getAvatar(sock, jids, personality.menu?.image);
  await bot.send(id, { image, caption, mentions: jids }).catch(() => {});

  try {
    const { audio, mimetype } = await getOpusAudio(action === 'add' ? AUDIO_WELCOME : AUDIO_BYE);
    await bot.send(id, { audio, mimetype, ptt: true });
  } catch {}
};

export default {
  async onParticipants(bot, update, { db, personality }) {
    const { id, participants = [], action } = update;
    if (action !== 'add' && action !== 'remove') return;
    const group = db.getGroup(id);
    if (action === 'add' && !group.welcome) return;
    if (action === 'remove' && !group.bye) return;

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
      const entry = {
        bot,
        id,
        action,
        personality,
        jids: [...new Set(jids)],
        timer: setTimeout(() => void flushBatch(key), BATCH_MS),
      };
      pending.set(key, entry);
    }
  },
};
