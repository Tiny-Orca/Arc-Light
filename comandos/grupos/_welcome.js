import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { personalityImage } from '../../libreria/personalidades.js';

const WELCOME_AUDIOS = [
  { url: 'https://u.pone.rs/cznldzjp.mp3', ogg: false },
  { url: 'https://u.pone.rs/qnqcdjab.ogg', ogg: true },
];

const BYE_AUDIOS = [
  { url: 'https://u.pone.rs/yehaores.mp3', ogg: false },
  { url: 'https://u.pone.rs/eaglcjxl.ogg', ogg: true, maxSec: 43 },
];

const FIRST_BATCH_MS = 2000;
const BURST_BATCH_MS = 4500;
const MAX_BATCH_WAIT_MS = 10000;
const pending = new Map();
const audioCache = new Map();

const cleanNum = jid => String(jid || '').split(':')[0].split('@')[0].replace(/\D/g, '');

const isRemovedByAdmin = update => {
  const authors = [update.author, update.authorPn].map(cleanNum).filter(Boolean);
  if (!authors.length) return false;
  const list = update.participants || [];
  if (!list.length) return false;
  const isSelfLeave = list.some(p => {
    const ids = typeof p === 'string' ? [p] : [p?.id, p?.phoneNumber, p?.lid, p?.jid];
    return ids.map(cleanNum).some(n => n && authors.includes(n));
  });
  return !isSelfLeave;
};

const toOpus = async (buf, maxSec, ext) => {
  const id = crypto.randomUUID();
  const inFile = path.join(os.tmpdir(), `${id}.${ext}`);
  const outFile = path.join(os.tmpdir(), `${id}.ogg`);
  await fs.writeFile(inFile, buf);
  try {
    await new Promise((resolve, reject) => {
      const args = [
        '-y',
        '-i', inFile,
        ...(maxSec ? ['-t', String(maxSec)] : []),
        '-vn',
        '-c:a', 'libopus',
        '-b:a', '64k',
        '-ar', '48000',
        '-ac', '1',
        '-f', 'ogg',
        outFile,
      ];
      const ff = spawn('ffmpeg', args);
      ff.on('error', reject);
      ff.on('close', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`))));
    });
    return await fs.readFile(outFile);
  } finally {
    await fs.rm(inFile, { force: true }).catch(() => {});
    await fs.rm(outFile, { force: true }).catch(() => {});
  }
};

const getOpusAudio = async ({ url, ogg, maxSec }) => {
  if (audioCache.has(url)) return audioCache.get(url);
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Audio ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  let result;
  if (ogg && !maxSec) {
    result = { audio: raw, mimetype: 'audio/ogg; codecs=opus' };
  } else {
    try {
      result = { audio: await toOpus(raw, maxSec, ogg ? 'ogg' : 'mp3'), mimetype: 'audio/ogg; codecs=opus' };
    } catch (err) {
      console.warn('[welcome] ffmpeg fallback:', err.message);
      result = { audio: raw, mimetype: ogg ? 'audio/ogg; codecs=opus' : 'audio/mpeg' };
    }
  }
  audioCache.set(url, result);
  return result;
};

const pick = list => list[Math.floor(Math.random() * list.length)];

const getAvatar = async (sock, jids, meta, menuImg) => {
  const participants = meta?.participants || [];
  for (const jid of jids) {
    const clean = jid.split(':')[0].split('@')[0];
    const part = participants.find(p =>
      [p.id, p.phoneNumber, p.lid].filter(Boolean).some(v => String(v).split(':')[0].split('@')[0] === clean)
    );
    const tries = [...new Set([jid, part?.phoneNumber, part?.id].filter(Boolean))];
    for (const cand of tries) {
      try {
        const pp = await sock.profilePictureUrl(cand, 'image');
        if (pp) return { url: pp };
      } catch {}
    }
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
  const e3 = personality.emoji('🍁');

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
    '> @ *Puedes usar .menu para ver todos los comandos disponibles*',
  ].filter(Boolean).join('\n');

  const image = await getAvatar(sock, jids, meta, personality.menu?.image);
  await bot.send(id, { image, caption, mentions: jids }).catch(err => {
    console.warn('[welcome] Error enviando imagen:', err.message);
  });

  const item = pick(action === 'add' ? WELCOME_AUDIOS : BYE_AUDIOS);
  try {
    const { audio, mimetype } = await getOpusAudio(item);
    await bot.send(id, { audio, mimetype, ptt: true });
  } catch (err) {
    console.warn('[welcome] Error enviando audio:', err.message);
    await bot.send(id, {
      audio: { url: item.url },
      mimetype: item.ogg ? 'audio/ogg; codecs=opus' : 'audio/mpeg',
      ptt: true,
    }).catch(() => {});
  }
};

export default {
  async onParticipants(bot, update, { db, utils, personality }) {
    const { id, participants = [], action } = update;
    if (action !== 'add' && action !== 'remove') return;
    if (action === 'remove' && isRemovedByAdmin(update)) return;

    const group = db.getGroup(id);
    const enabled = action === 'add'
      ? (group.welcomeSet ? group.welcome : true)
      : (group.byeSet ? group.bye : true);
    if (!enabled) return;

    const jids = participants
      .map(e => (typeof e === 'string' ? e : (e?.id || e?.lid || e?.phoneNumber || e?.jid)))
      .filter(Boolean)
      .map(j => utils.normalizeJid(j));
    if (!jids.length) return;

    const key = `${id}:${action}`;
    const now = Date.now();
    const existing = pending.get(key);
    if (existing) {
      for (const j of jids) {
        if (!existing.jids.includes(j)) existing.jids.push(j);
      }
      const remaining = Math.max(0, MAX_BATCH_WAIT_MS - (now - existing.startedAt));
      clearTimeout(existing.timer);
      existing.timer = setTimeout(() => void flushBatch(key), Math.min(BURST_BATCH_MS, remaining));
    } else {
      pending.set(key, {
        bot,
        id,
        action,
        personality,
        jids: [...new Set(jids)],
        startedAt: now,
        timer: setTimeout(() => void flushBatch(key), FIRST_BATCH_MS),
      });
    }
  },
};
