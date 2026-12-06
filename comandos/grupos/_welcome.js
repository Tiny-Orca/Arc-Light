import { spawn } from 'child_process';
import { personalityImage } from '../../libreria/personalidades.js';

const AUDIO_WELCOME = 'https://u.pone.rs/cznldzjp.mp3';
const AUDIO_BYE = 'https://u.pone.rs/yehaores.mp3';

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

const getAvatar = async (sock, jid, menuImg) => {
  try {
    const pp = await sock.profilePictureUrl(jid, 'image');
    if (pp) return { url: pp };
  } catch {}
  try {
    const img = await personalityImage(menuImg);
    if (img) return img;
  } catch {}
  return { url: globalThis.img };
};

export default {
  async onParticipants(bot, update, { db, personality }) {
    const { id, participants = [], action } = update;
    if (action !== 'add' && action !== 'remove') return;
    const group = db.getGroup(id);
    if (action === 'add' && !group.welcome) return;
    if (action === 'remove' && !group.bye) return;

    const sock = bot.sock;
    if (!sock) return;
    const meta = await sock.groupMetadata(id).catch(() => null);
    const groupName = meta?.subject || 'este grupo';
    const members = meta?.participants?.length || 0;

    for (const entry of participants) {
      const jid = typeof entry === 'string' ? entry : (entry?.id || entry?.phoneNumber || entry?.jid);
      if (!jid) continue;
      const num = jid.split(':')[0].split('@')[0];
      const image = await getAvatar(sock, jid, personality.menu?.image);
      const caption = action === 'add'
        ? `${personality.emoji('🍙')} *¡Bienvenido/a a ${groupName}!*\n\n> • *Usuario:* @${num}\n> • *Miembros:* ${members}`
        : `${personality.emoji('🍙')} *Hasta luego de ${groupName}*\n\n> • *Usuario:* @${num}\n> • *Miembros:* ${members}`;

      await bot.send(id, { image, caption, mentions: [jid] }).catch(() => {});

      try {
        const { audio, mimetype } = await getOpusAudio(action === 'add' ? AUDIO_WELCOME : AUDIO_BYE);
        await bot.send(id, { audio, mimetype, ptt: true });
      } catch {}
    }
  },
};
