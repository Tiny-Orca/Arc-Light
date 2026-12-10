import db from '../../libreria/db.js';
import { resolvePersonality } from '../../libreria/personalidades.js';
import { generateWAMessage, encodeWAMessage, encodeSignedDeviceIdentity } from 'bugleys';

const GANA = { piedra: 'tijera', papel: 'piedra', tijera: 'papel' };
const ICONO = { piedra: '🪨', papel: '📄', tijera: '✂️' };
const JUGADAS = Object.keys(GANA);
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pvps = new Map();
const num = j => String(j || '').split('@')[0].split(':')[0];
const fmt = n => Number(n || 0).toLocaleString('en-US');
const cap = s => s[0].toUpperCase() + s.slice(1);
const coins = j => db.getUser(j).coins || 0;
const addCoins = (j, n) => db.updateUser(j, { coins: Math.max(0, coins(j) + n) });
const mentionOf = s => s.mention || s.jid;
const perOf = p => p.per || resolvePersonality(null, 'ppt');
const E = p => {
  const per = perOf(p);
  return { e1: per.emoji('🍙'), e2: per.emoji('🌳'), e3: per.emoji('🍁') };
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

function crearCodigos() {
  const map = new Map();
  const used = new Set();
  for (const jugada of JUGADAS) {
    let codigo;
    do {
      codigo = Array.from({ length: 4 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');
    } while (used.has(codigo));
    used.add(codigo);
    map.set(codigo, jugada);
  }
  return map;
}

async function senderKeyInfo(sock, chat) {
  const a = sock.authState;
  const s = sock.signalRepository;
  if (!a || !s) throw new Error('El socket no expone authState/signalRepository');
  const meta = await sock.groupMetadata(chat);
  const useLid = String(meta?.addressingMode || '').toLowerCase() === 'lid'
    || (meta?.participants || []).some(q => String(q.id || '').endsWith('@lid'));
  const me = useLid && a.creds.me?.lid ? a.creds.me.lid : a.creds.me.id;
  const addr = s.jidToSignalProtocolAddress(me);
  const pos = addr.lastIndexOf('.');
  if (pos < 0) throw new Error('No pude generar la dirección Signal');
  return { a, s, useLid, me, senderKey: `${chat}::${addr.slice(0, pos)}::${addr.slice(pos + 1)}` };
}

async function rotarClave(sock, chat) {
  const { a, senderKey } = await senderKeyInfo(sock, chat);
  await a.keys.set({
    'sender-key': { [senderKey]: null },
    'sender-key-memory': { [chat]: {} }
  });
}

async function enviarSKDM(sock, chat, player, text) {
  const { a, s, useLid, me, senderKey } = await senderKeyInfo(sock, chat);
  const targets = [...new Set([player.jid, player.mention].filter(Boolean))];
  const devs = (await Promise.all(targets.map(t => sock.getUSyncDevices([t], false, false).catch(() => [])))).flat();
  const jids = [...new Set(devs.map(d => d.jid || d.wireJid).filter(Boolean))];
  if (!jids.length) throw new Error(`No encontré dispositivos para ${player.jid}`);

  await a.keys.set({
    'sender-key': { [senderKey]: null },
    'sender-key-memory': { [chat]: {} }
  });

  const msg = await generateWAMessage(chat, { text }, { userJid: a.creds.me.id });
  const bytes = encodeWAMessage(msg.message);
  const enc = await s.encryptGroupMessage({ group: chat, data: bytes, meId: me });

  await sock.assertSessions(jids, false);

  const skdm = {
    senderKeyDistributionMessage: {
      axolotlSenderKeyDistributionMessage: enc.senderKeyDistributionMessage,
      groupId: chat
    }
  };
  const nodes = await sock.createParticipantNodes(jids, skdm, { 'decrypt-fail': 'hide' });
  if (!nodes.nodes?.length) throw new Error('No pude cifrar el SKDM para ningún dispositivo');

  const content = [
    { tag: 'enc', attrs: { v: '2', type: 'skmsg', 'decrypt-fail': 'hide' }, content: enc.ciphertext },
    { tag: 'participants', attrs: {}, content: nodes.nodes }
  ];
  if (nodes.shouldIncludeDeviceIdentity) {
    content.push({ tag: 'device-identity', attrs: {}, content: encodeSignedDeviceIdentity(a.creds.account, true) });
  }

  await sock.sendNode({
    tag: 'message',
    attrs: { to: chat, id: msg.key.id, type: 'text', addressing_mode: useLid ? 'lid' : 'pn' },
    content
  });

  const memory = {};
  for (const jid of jids) memory[jid] = true;
  await a.keys.set({ 'sender-key-memory': { [chat]: memory } });
}

function textoSecreto(p, jugador) {
  const { e1, e2, e3 } = E(p);
  const lista = Object.fromEntries([...p.codes[jugador.jid]].map(([codigo, jugada]) => [jugada, codigo]));
  return `${e1} *Tus opciones* ${e3}\n> ${e2} Solo tú puedes verlas:\n» *${lista.piedra}*\n» *${lista.papel}*\n» *${lista.tijera}*\n\n> • Envía solamente el código de tu elección en el grupo.`;
}

function refund(p) {
  if (!p.held || !p.bet) return;
  addCoins(p.a.jid, p.bet);
  addCoins(p.b.jid, p.bet);
  p.held = false;
}

async function resolvePicks(bot, p) {
  const { e1, e2, e3 } = E(p);
  const a = p.picks[p.a.jid];
  const b = p.picks[p.b.jid];
  if (a === b) {
    refund(p);
    return bot.send(p.chat, { text: `${e1} *¡Empate!* ${e3}\n> ${e2} Ambos eligieron *${cap(a)} ${ICONO[a]}*.${p.bet ? ' La apuesta fue devuelta.' : ''}`, mentions: [mentionOf(p.a), mentionOf(p.b)] }).catch(() => {});
  }
  const winA = GANA[a] === b;
  const ganador = winA ? p.a : p.b;
  const perdedor = winA ? p.b : p.a;
  const g = winA ? a : b;
  const l = winA ? b : a;
  let premio = '';
  if (p.held && p.bet) {
    addCoins(ganador.jid, p.bet * 2);
    p.held = false;
    premio = `\n> • Premio *¥${fmt(p.bet * 2)}*.`;
  }
  return bot.send(p.chat, { text: `${e1} *¡Ganador!* ${e3}\n> ${e2} @${num(mentionOf(ganador))} ganó. *${cap(g)} ${ICONO[g]}* vence a *${cap(l)} ${ICONO[l]}*.${premio}`, mentions: [mentionOf(ganador), mentionOf(perdedor)] }).catch(() => {});
}

function armPlayTimer(bot, p) {
  clearTimeout(p.timer);
  p.timer = setTimeout(async () => {
    if (pvps.get(p.chat) !== p) return;
    pvps.delete(p.chat);
    const { e1, e2, e3 } = E(p);
    const a = p.picks[p.a.jid];
    const b = p.picks[p.b.jid];
    if (!!a !== !!b) {
      const ganador = a ? p.a : p.b;
      const perdedor = a ? p.b : p.a;
      const jugada = a || b;
      let premio = '';
      if (p.held && p.bet) {
        addCoins(ganador.jid, p.bet * 2);
        p.held = false;
        premio = `\n> • Se lleva *¥${fmt(p.bet * 2)}*.`;
      }
      return bot.send(p.chat, { text: `${e1} *¡Ganador!* ${e3}\n> ${e2} @${num(mentionOf(ganador))} ganó, @${num(mentionOf(perdedor))} no eligió y el tiempo se agotó.\n> • @${num(mentionOf(ganador))} había elegido *${cap(jugada)} ${ICONO[jugada]}*.${premio}`, mentions: [mentionOf(ganador), mentionOf(perdedor)] }).catch(() => {});
    }
    refund(p);
    return bot.send(p.chat, { text: `${e1} *Sin ganadores* ${e3}\n> ${e2} Ningún jugador eligió a tiempo.${p.bet ? ' La apuesta fue devuelta.' : ''}`, mentions: [mentionOf(p.a), mentionOf(p.b)] }).catch(() => {});
  }, 60_000);
}

export default {
  name: 'ppt',
  aliases: ['rps'],
  description: 'Jugar piedra, papel o tijera contra el bot o contra otro usuario.',

  async before(m, { bot, group }) {
    if (!m.isGroup) return;
    const p = pvps.get(m.chat);
    if (!p) return;
    p.per = p.per || resolvePersonality(group?.personality, 'ppt');

    if (p.phase === 'playing') {
      const side = isPlayer(p.a, m) ? p.a : isPlayer(p.b, m) ? p.b : null;
      if (!side || p.picks[side.jid]) return;
      const eleccion = p.codes[side.jid]?.get(String(m.body || '').trim().toUpperCase());
      if (!eleccion) return;
      p.picks[side.jid] = eleccion;
      await m.react(perOf(p).emoji('✅')).catch(() => {});
      if (p.picks[p.a.jid] && p.picks[p.b.jid]) {
        clearTimeout(p.timer);
        pvps.delete(m.chat);
        await resolvePicks(bot, p);
      }
      return true;
    }

    if (!isPlayer(p.b, m)) return;
    const { e1, e2, e3 } = E(p);
    const t = String(m.body || '').trim().toLowerCase();
    if (/^(rechazar|rechazo|no)$/.test(t)) {
      clearTimeout(p.timer);
      pvps.delete(m.chat);
      await bot.send(m.chat, { text: `${e1} *Reto rechazado* ${e3}\n> ${e2} @${num(mentionOf(p.b))} rechazó el reto de @${num(mentionOf(p.a))}.`, mentions: [mentionOf(p.a), mentionOf(p.b)] }).catch(() => {});
      return true;
    }
    if (!/^(aceptar|acepto|si|sí)$/.test(t)) return;

    if (p.bet && (coins(p.a.jid) < p.bet || coins(m.sender) < p.bet)) {
      clearTimeout(p.timer);
      pvps.delete(m.chat);
      await m.reply(`> ${e2} El *duelo* se canceló porque uno de los *jugadores* ya no puede cubrir la apuesta.`);
      return true;
    }
    if (p.bet) {
      addCoins(p.a.jid, -p.bet);
      addCoins(m.sender, -p.bet);
      p.held = true;
    }
    p.b.jid = m.sender;
    p.b.nums.add(num(m.sender));
    if (m.senderNumber) p.b.nums.add(String(m.senderNumber));
    if (m.senderLid) p.b.nums.add(num(m.senderLid));
    p.phase = 'playing';
    p.codes = { [p.a.jid]: crearCodigos(), [p.b.jid]: crearCodigos() };
    p.picks = {};

    const sock = bot.sock;
    try {
      await enviarSKDM(sock, p.chat, p.a, textoSecreto(p, p.a));
      await enviarSKDM(sock, p.chat, p.b, textoSecreto(p, p.b));
      await rotarClave(sock, p.chat);
    } catch (e) {
      console.error('[ppt] Error SKDM:', e.message);
      refund(p);
      pvps.delete(m.chat);
      const seguro = await rotarClave(sock, p.chat).then(() => true).catch(() => false);
      if (seguro) await m.reply(`> ${e2} No pude enviar las opciones privadas. El duelo fue cancelado${p.bet ? ' y la apuesta devuelta' : ''}.`);
      return true;
    }

    armPlayTimer(bot, p);
    await bot.send(m.chat, { text: `${e1} *¡A jugar!* ${e3}\n> ${e2} @${num(mentionOf(p.a))} y @${num(mentionOf(p.b))} ya recibieron sus opciones.\n> • Tienen *60 segundos* para enviar su código en este grupo.`, mentions: [mentionOf(p.a), mentionOf(p.b)] }).catch(() => {});
    return true;
  },

  async execute(m, { args, bot, prefix, command, personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const opcion = (args[0] || '').toLowerCase();

    if (GANA[opcion]) {
      const user = db.getUser(m.sender);
      const restante = (user.pptCd || 0) - Date.now();
      if (restante > 0) return m.reply(`> ${e2} Espera *${Math.ceil(restante / 1000)} segundos* para volver a jugar.`);
      const botPick = JUGADAS[Math.floor(Math.random() * 3)];
      const cd = Date.now() + 60_000;
      if (opcion === botPick) {
        const premio = 800 + Math.floor(Math.random() * 700);
        db.updateUser(m.sender, { coins: coins(m.sender) + premio, pptCd: cd });
        return m.reply(`> ${e2} ¡Empate! Ambos eligieron *${cap(opcion)} ${ICONO[opcion]}*. Ganaste *¥${fmt(premio)}*.`);
      }
      if (GANA[opcion] === botPick) {
        const premio = 3000 + Math.floor(Math.random() * 2500);
        db.updateUser(m.sender, { coins: coins(m.sender) + premio, pptCd: cd });
        return m.reply(`${e1} *¡Felicidades, ganaste!* ${e3}\n> ${e2} *${cap(opcion)} ${ICONO[opcion]}* vence a *${cap(botPick)} ${ICONO[botPick]}*. Recibiste *¥${fmt(premio)}*.`);
      }
      const perdida = Math.min(1000 + Math.floor(Math.random() * 2000), coins(m.sender));
      db.updateUser(m.sender, { coins: coins(m.sender) - perdida, pptCd: cd });
      return m.reply(`> ${e2} Perdiste. *${cap(botPick)} ${ICONO[botPick]}* vence a *${cap(opcion)} ${ICONO[opcion]}*. Perdiste *¥${fmt(perdida)}*.`);
    }

    if (!m.isGroup) return m.reply(`> ${e2} Usa *${prefix + command} piedra*, *papel* o *tijera*.`);
    if (pvps.has(m.chat)) return m.reply(`> ${e2} Ya hay un duelo activo en este grupo.`);

    const rival = resolveRival(m);
    if (!rival) return m.reply(`> ${e2} Usa *${prefix + command} piedra* o *${prefix + command} @usuario [apuesta]*.`);

    const a = { jid: m.sender, mention: m.sender, nums: new Set([num(m.sender), m.senderNumber ? String(m.senderNumber) : '', num(m.senderLid)].filter(Boolean)) };
    if (rival.jid === m.sender || rival.nums.has(num(m.sender))) return m.reply(`> ${e2} No puedes retarte a ti mismo.`);
    const botNums = [String(bot.number || ''), num(bot.sock?.user?.lid), num(bot.sock?.user?.id)].filter(Boolean);
    if (botNums.some(n => rival.nums.has(n))) {
      return m.reply(`> ${e2} Para jugar con el bot usa *${prefix + command} piedra*, *papel* o *tijera*.`);
    }

    const apuesta = Number(args.find(x => /^\d+$/.test(x)) || 0);
    if (apuesta) {
      if (apuesta < 50) return m.reply(`> ${e2} La apuesta mínima es de *¥50*.`);
      if (coins(m.sender) < apuesta) return m.reply(`> ${e2} No tienes *¥${fmt(apuesta)}* en tu cartera.`);
      if (coins(rival.jid) < apuesta) return m.reply(`> ${e2} @${num(rival.mention)} no tiene suficiente para aceptar esa apuesta.`);
    }

    const p = { chat: m.chat, phase: 'invite', per: personality, a, b: { jid: rival.jid, mention: rival.mention, nums: rival.nums }, bet: apuesta, held: false, picks: {}, codes: {} };
    p.timer = setTimeout(() => {
      if (pvps.get(m.chat) !== p) return;
      pvps.delete(m.chat);
      const { e2 } = E(p);
      bot.send(m.chat, { text: `> ${e2} El reto de @${num(mentionOf(p.a))} a @${num(mentionOf(p.b))} expiró.`, mentions: [mentionOf(p.a), mentionOf(p.b)] }).catch(() => {});
    }, 60_000);
    pvps.set(m.chat, p);

    return bot.send(m.chat, {
      text: `${e1} *Piedra, papel o tijera* ${e3}\n> ${e2} @${num(m.sender)} retó a @${num(rival.mention)}${apuesta ? ` por *¥${fmt(apuesta)}*` : ''}.\n> • @${num(rival.mention)}, responde *aceptar* o *rechazar*.`,
      mentions: [m.sender, rival.mention]
    }, { quoted: m.raw }).catch(() => {});
  },
};
