import db from '../../libreria/db.js';
import { resolvePersonality } from '../../libreria/personalidades.js';

const invites = new Map();
const games = new Map();
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const num = j => String(j || '').split('@')[0].split(':')[0];
const fmt = n => Number(n || 0).toLocaleString('en-US');
const coins = j => db.getUser(j).coins || 0;
const addCoins = (j, n) => db.updateUser(j, { coins: Math.max(0, coins(j) + n) });
const coord = i => `${'xyz'[i % 3]}${Math.floor(i / 3)}`;
const mentionOf = s => s.mention || s.jid;
const perOf = p => p.per || resolvePersonality(null, 'tresenraya');
const E = p => {
  const per = perOf(p);
  return { e1: per.emoji('🍙'), e2: per.emoji('🌳'), e3: per.emoji('🍁') };
};
const cellOf = t => {
  const m = String(t || '').trim().toLowerCase().replace(/^[./#! ]+/, '').match(/^([xyz])([0-2])$/);
  return m ? (m[1].charCodeAt(0) - 120) + Number(m[2]) * 3 : -1;
};

function resolveRival(m) {
  const raw = m.quoted?.senderJid || m.mentionedJid?.[0] || '';
  if (!raw) return null;
  const nums = new Set([num(raw)]);
  let jid = raw;
  const part = (m.groupMetadata?.participants || []).find(q =>
    [q.id, q.lid, q.phoneNumber, q.jid].some(v => v && (v === raw || num(v) === num(raw))));
  if (part) {
    for (const v of [part.phoneNumber, part.id, part.lid, part.jid]) if (v) nums.add(num(v));
    if (part.phoneNumber) jid = `${num(part.phoneNumber)}@s.whatsapp.net`;
  }
  return { jid, nums, mention: raw };
}

const isPlayer = (side, m) => {
  if (!side) return false;
  const cands = [m.sender, m.senderNumber ? String(m.senderNumber) : '', num(m.sender), num(m.senderLid)];
  return side.jid === m.sender || cands.some(v => v && side.nums.has(v));
};

const winnerOf = b => {
  for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[x] === b[z]) return b[x];
  return b.every(Boolean) ? 'D' : null;
};

function score(b, turn, me) {
  const w = winnerOf(b);
  if (w) return w === 'D' ? 0 : w === me ? 1 : -1;
  let s = turn === me ? -2 : 2;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = turn;
    const v = score(b, turn === 'X' ? 'O' : 'X', me);
    b[i] = null;
    s = turn === me ? Math.max(s, v) : Math.min(s, v);
  }
  return s;
}

function optimalMoves(b, me) {
  let bs = -2;
  const out = [];
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = me;
    const v = score(b, me === 'X' ? 'O' : 'X', me);
    b[i] = null;
    if (v > bs) { bs = v; out.length = 0; out.push(i); }
    else if (v === bs) out.push(i);
  }
  return out;
}

async function sendBoard(bot, p, footer) {
  const { e1, e2, e3 } = E(p);
  const cells = p.board.map((v, i) => v === 'X' ? '❌' : v === 'O' ? '⭕' : coord(i));
  const text = `${e1} *Tres en raya* ${e3}\n> ${e2} ❌ @${num(mentionOf(p.x))} · ⭕ @${num(mentionOf(p.o))}${p.bet ? ` · Apuesta *¥${fmt(p.bet)}*` : ''}\n${cells[0]} │ ${cells[1]} │ ${cells[2]}\n${cells[3]} │ ${cells[4]} │ ${cells[5]}\n${cells[6]} │ ${cells[7]} │ ${cells[8]}\n> ${e2} ${footer}`;
  if (p.card) await bot.send(p.chat, { delete: p.card }).catch(() => {});
  const sent = await bot.send(p.chat, { text, mentions: [mentionOf(p.x), mentionOf(p.o)] }).catch(() => null);
  if (sent?.key) p.card = sent.key;
}

function turnFooter(p, note = '') {
  const quien = p.turn === 'X' ? p.x : p.o;
  const libres = p.board.map((v, i) => v ? null : coord(i)).filter(Boolean).join(' · ');
  return `${note}Turno de @${num(mentionOf(quien))} (${p.turn === 'X' ? '❌' : '⭕'}) · Casillas: ${libres}`;
}

function armTimer(bot, p) {
  clearTimeout(p.timer);
  p.timer = setTimeout(async () => {
    if (games.get(p.chat) !== p) return;
    p.wo = true;
    await finish(bot, p, p.turn === 'X' ? 'O' : 'X', 'El tiempo se agotó. ');
  }, 90_000);
}

async function finish(bot, p, w, note = '') {
  clearTimeout(p.timer);
  games.delete(p.chat);
  const { e1, e3 } = E(p);
  if (w === 'D') {
    if (p.held && p.bet) {
      addCoins(p.x.jid, p.bet);
      addCoins(p.o.jid, p.bet);
      p.held = false;
    }
    return sendBoard(bot, p, `${note}${e1} *¡Empate!* ${e3}${p.bet ? ' La apuesta fue devuelta.' : ''}`);
  }
  const win = w === 'X' ? p.x : p.o;
  const lose = w === 'X' ? p.o : p.x;
  let premio = '';
  if (p.held && p.bet) {
    addCoins(win.jid, p.bet * 2);
    p.held = false;
    premio = ` Premio *¥${fmt(p.bet * 2)}*.`;
  } else {
    addCoins(win.jid, 200);
    premio = ' Premio *¥200*.';
  }
  let extra = '';
  if (!p.wo && !p.surrendered) {
    const st = p.stats[w === 'X' ? 'O' : 'X'];
    const pct = st.n ? Math.round(st.ok / st.n * 100) : 0;
    if (st.n >= 2 && pct >= 60) {
      const bonus = 15 + Math.floor(Math.random() * 36);
      addCoins(lose.jid, bonus);
      extra = ` La inteligencia de @${num(mentionOf(lose))} fue de un *${pct}%*, gana *¥${fmt(bonus)}* extra.`;
    }
  }
  return sendBoard(bot, p, `${note}${e1} *¡@${num(mentionOf(win))} ganó la partida!* ${e3}${premio}${extra}`);
}

async function move(bot, p, idx) {
  const me = p.turn;
  const st = p.stats[me];
  st.n++;
  if (optimalMoves(p.board, me).includes(idx)) st.ok++;
  p.board[idx] = me;
  const w = winnerOf(p.board);
  if (w) return finish(bot, p, w);
  p.turn = me === 'X' ? 'O' : 'X';
  armTimer(bot, p);
  return sendBoard(bot, p, turnFooter(p));
}

export default {
  name: 'tresenraya',
  aliases: ['gato', 'tictactoe'],
  description: 'Jugar tres en raya',

  async before(m, { bot, group }) {
    if (!m.isGroup) return;
    const t = String(m.body || '').trim();

    const inv = invites.get(m.chat);
    if (inv && isPlayer(inv.b, m)) {
      inv.per = inv.per || resolvePersonality(group?.personality, 'tresenraya');
      const { e1, e2, e3 } = E(inv);
      if (/^(rechazar|rechazo|no)$/.test(t)) {
        clearTimeout(inv.timer);
        invites.delete(m.chat);
        await bot.send(m.chat, { text: `${e1} *Reto rechazado* ${e3}\n> ${e2} @${num(mentionOf(inv.b))} rechazó el reto de @${num(mentionOf(inv.a))}.`, mentions: [mentionOf(inv.a), mentionOf(inv.b)] }).catch(() => {});
        return true;
      }
      if (!/^(aceptar|acepto|si|sí)$/.test(t)) return;
      clearTimeout(inv.timer);
      invites.delete(m.chat);
      if (inv.bet && (coins(inv.a.jid) < inv.bet || coins(m.sender) < inv.bet)) {
        await m.reply(`> ${e2} El duelo se canceló porque uno de los jugadores no cuenta con las monedas suficientes.`);
        return true;
      }
      if (inv.bet) {
        addCoins(inv.a.jid, -inv.bet);
        addCoins(m.sender, -inv.bet);
        inv.held = true;
      }
      inv.b.jid = m.sender;
      inv.b.nums.add(num(m.sender));
      if (m.senderNumber) inv.b.nums.add(String(m.senderNumber));
      if (m.senderLid) inv.b.nums.add(num(m.senderLid));
      const p = {
        chat: m.chat, x: inv.a, o: inv.b, bet: inv.bet, held: inv.held, per: inv.per,
        board: Array(9).fill(null), turn: 'X', stats: { X: { n: 0, ok: 0 }, O: { n: 0, ok: 0 } },
        timer: null, card: null, wo: false, surrendered: false
      };
      games.set(m.chat, p);
      armTimer(bot, p);
      await sendBoard(bot, p, turnFooter(p));
      return true;
    }

    const p = games.get(m.chat);
    if (!p) return;
    p.per = p.per || resolvePersonality(group?.personality, 'tresenraya');
    const side = isPlayer(p.x, m) ? 'x' : isPlayer(p.o, m) ? 'o' : null;
    if (/^(rendirse|salir)$/.test(t)) {
      if (!side) return;
      p.surrendered = true;
      await finish(bot, p, side === 'x' ? 'O' : 'X', `@${num(mentionOf(side === 'x' ? p.x : p.o))} se rindió. `);
      return true;
    }
    const idx = cellOf(t);
    if (idx < 0 || !side) return;
    if ((side === 'x' ? 'X' : 'O') !== p.turn || p.board[idx]) return;
    await move(bot, p, idx);
    return true;
  },

  async execute(m, { args, bot, prefix, command, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const idx = cellOf(args[0] || '');
    if (idx >= 0) {
      const p = games.get(m.chat);
      if (!p) return m.reply(`> ${e2} No hay una partida activa en este chat.`);
      const side = isPlayer(p.x, m) ? 'x' : isPlayer(p.o, m) ? 'o' : null;
      if (!side || (side === 'x' ? 'X' : 'O') !== p.turn || p.board[idx]) return;
      await move(bot, p, idx);
      return;
    }

    if (!m.isGroup) return m.reply(`${e1} *Tres en raya* ${e3}\n> ${e2} Este juego requiere jugar en grupo.\n> • Ejemplo: \`${prefix + command} @usuario [apuesta]\``);
    if (games.has(m.chat)) return m.reply(`> ${e2} Ya hay una partida en curso en este grupo.`);
    if (invites.has(m.chat)) return m.reply(`> ${e2} Ya hay un reto pendiente en este grupo.`);

    const rival = resolveRival(m);
    if (!rival) return m.reply(`${e1} *Tres en raya* ${e3}\n> ${e2} Menciona a un rival para retarlo.\n> • Ejemplo: \`${prefix + command} @usuario 50\`\n> • Coordenadas: _x0 · y1 · z2_`);

    const a = { jid: m.sender, mention: m.sender, nums: new Set([num(m.sender), m.senderNumber ? String(m.senderNumber) : '', num(m.senderLid)].filter(Boolean)) };
    if (rival.jid === m.sender || rival.nums.has(num(m.sender))) return m.reply(`> ${e2} No puedes retarte a ti mismo.`);
    const botNums = [String(bot.number || ''), num(bot.sock?.user?.lid), num(bot.sock?.user?.id)].filter(Boolean);
    if (botNums.some(n => rival.nums.has(n))) return m.reply(`> ${e2} No puedes retar al bot.`);

    const apuesta = Number(args.find(x => /^\d+$/.test(x)) || 0);
    if (apuesta) {
      if (apuesta < 50) return m.reply(`> ${e2} La apuesta mínima permitida es de *¥50*.`);
      if (coins(m.sender) < apuesta) return m.reply(`> ${e2} No cuentas con *¥${fmt(apuesta)}* en tu cartera.`);
      if (coins(rival.jid) < apuesta) return m.reply(`> ${e2} @${num(rival.mention)} no cuenta con saldo suficiente para aceptar la apuesta.`);
    }

    const inv = { a, b: { jid: rival.jid, mention: rival.mention, nums: rival.nums }, bet: apuesta, held: false, per: personality };
    inv.timer = setTimeout(() => {
      if (invites.get(m.chat) !== inv) return;
      invites.delete(m.chat);
      const { e2 } = E(inv);
      bot.send(m.chat, { text: `> ${e2} El reto de @${num(mentionOf(inv.a))} a @${num(mentionOf(inv.b))} ha expirado.`, mentions: [mentionOf(inv.a), mentionOf(inv.b)] }).catch(() => {});
    }, 60_000);
    invites.set(m.chat, inv);

    return bot.send(m.chat, {
      text: `${e1} *Tres en raya* ${e3}\n> ${e2} @${num(m.sender)} desafió a @${num(rival.mention)}${apuesta ? ` por *¥${fmt(apuesta)}*` : ' por un premio de *¥200*'} al *tres en raya*.\n> • @${num(rival.mention)}, responde *aceptar* o *rechazar*.`,
      mentions: [m.sender, rival.mention]
    }, { quoted: m.raw }).catch(() => {});
  },
};
