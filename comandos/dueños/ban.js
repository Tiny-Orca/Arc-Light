const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

const SPAM_FLOW = 'account_info_report';
const REPORT_TIMEOUT = 20_000;
const WA_NET = 's.whatsapp.net';
const MAX_POOL = 200;

const hasQuery = n => !!n && typeof n.query === 'function' && typeof n.sendNode === 'function';
const hasReport = n => !!n && (hasQuery(n) || typeof n.reportUser === 'function');
const keyOf = v => onlyDigits(String(v ?? '').split('@')[0].split(':')[0]);
const isAlive = s => !s?.ws || s.ws.isOpen !== false;

const ownNames = (obj, levels = 2) => {
  const names = new Set();
  let proto = obj;
  for (let i = 0; i <= levels && proto; i++) {
    try { for (const n of Object.getOwnPropertyNames(proto)) names.add(n); } catch {}
    proto = Object.getPrototypeOf(proto);
  }
  return names;
};

const collectSockets = (node, pool, depth = 0, seen = new Set()) => {
  if (!node || depth > 6 || pool.length >= MAX_POOL) return;
  if (typeof node !== 'object' && typeof node !== 'function') return;
  if (seen.has(node)) return;
  seen.add(node);

  if (hasReport(node)) { pool.push(node); return; }

  const values = [];
  if (node instanceof Map || node instanceof Set) values.push(...node.values());
  else if (Array.isArray(node)) values.push(...node);
  else {
    for (const name of ownNames(node)) {
      if (name === 'constructor' || name === 'parent' || name === 'authState' || name === 'keys') continue;
      let v;
      try { v = node[name]; } catch { continue; }
      if (v && (typeof v === 'object' || typeof v === 'function')) values.push(v);
    }
  }
  for (const v of values) collectSockets(v, pool, depth + 1, seen);
};

const inventory = (obj, depth = 0, seen = new Set(), out = []) => {
  if (!obj || depth > 3 || seen.has(obj) || (typeof obj !== 'object' && typeof obj !== 'function')) return out;
  seen.add(obj);
  for (const name of ownNames(obj)) {
    if (name === 'constructor' || name === 'parent' || name === 'authState' || name === 'keys' || name === 'ev' || name === 'ws') continue;
    let v;
    try { v = obj[name]; } catch { continue; }
    if (!v || typeof v !== 'object') continue;
    const size = v instanceof Map || v instanceof Set ? v.size : Array.isArray(v) ? v.length : '';
    out.push(`${name}(${v.constructor?.name || '?'}${size !== '' ? `:${size}` : ''})`);
    if (depth < 3) inventory(v, depth + 1, seen, out);
  }
  return out;
};

const resolveJid = async (sock, num) => {
  const pn = `${num}@${WA_NET}`;
  try {
    const lid = await sock?.signalRepository?.lidMapping?.getLIDForPN?.(pn);
    if (lid) return lid;
  } catch {}
  return pn;
};

const fire = async (sock, jid) => {
  if (typeof sock.query === 'function') {
    return sock.query(
      {
        tag: 'iq',
        attrs: { xmlns: 'spam', to: WA_NET, type: 'set' },
        content: [{ tag: 'spam_list', attrs: { jid, spam_flow: SPAM_FLOW } }]
      },
      REPORT_TIMEOUT
    );
  }
  if (typeof sock.reportUser === 'function') return sock.reportUser(jid);
  throw new Error('el socket no expone query() ni reportUser()');
};

const describe = err => {
  const code = err?.output?.statusCode ?? err?.data?.code;
  const text = err?.output?.payload?.message || err?.message || String(err);
  return code ? `${code} ${text}` : text;
};

export default {
  name: 'ban',
  aliases: ['report', 'ban1'],
  description: 'Reporta un número usando el Bot Principal y todos los Sub-Bots.',
  owner: true,
  async execute(m, { args, bot, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    const debug = (args[0] || '').toLowerCase() === 'debug';
    const targetNum = onlyDigits(debug ? args[1] : args[0]);
    const times = debug ? 1 : Number(args[1]);

    if (!targetNum) {
      return m.reply(`> ${e2} Uso: *${prefix}ban 504xxxxxxx 5* — diagnóstico: *${prefix}ban debug 504xxxxxxx*`);
    }
    if (targetNum.length < 8 || targetNum.length > 15) {
      return m.reply(`> ${e2} El número debe incluir código de país (entre 8 y 15 dígitos).`);
    }
    if (!Number.isInteger(times) || times <= 0) {
      return m.reply(`> ${e2} La cantidad de repeticiones debe ser un entero positivo.`);
    }

    const pushList = (out, list) => {
      if (!list) return;
      if (list instanceof Map || list instanceof Set) out.push(...list.values());
      else if (Array.isArray(list)) out.push(...list);
      else if (typeof list === 'object') out.push(...Object.values(list));
    };

    const mainSock = bot?.sock || bot?.socket || bot;
    const entries = [];
    if (mainSock) entries.push(mainSock);

    if (subbots && typeof subbots.getActiveBots === 'function') {
      for (const call of [() => subbots.getActiveBots(null, true), () => subbots.getActiveBots()]) {
        try {
          const res = await Promise.resolve(call());
          if (res instanceof Map || res instanceof Set || Array.isArray(res)) { pushList(entries, res); break; }
          if (res && typeof res === 'object') {
            pushList(entries, res.bots || res.list || res.data || res.items);
            if (res.bots || res.list) break;
          }
        } catch (err) {
          console.error(`[BanError] getActiveBots: ${describe(err)}`);
        }
      }
    }

    const pool = [];
    if (subbots) collectSockets(subbots, pool);
    if (mainSock && hasReport(mainSock)) pool.push(mainSock);

    const byKey = new Map();
    const unattributed = [];
    for (const sock of pool) {
      const keys = [keyOf(sock?.user?.id), keyOf(sock?.user?.lid)].filter(Boolean);
      if (!keys.length) { unattributed.push(sock); continue; }
      for (const k of keys) {
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(sock);
      }
    }

    const seen = new Set();
    const sockets = [];
    const mapping = [];
    let skipped = 0;

    const attach = sock => {
      if (!sock || seen.has(sock) || !isAlive(sock)) { if (sock && !isAlive(sock)) skipped++; return false; }
      seen.add(sock);
      sockets.push(sock);
      return true;
    };

    attach(mainSock && hasReport(mainSock) ? mainSock : null);

    for (const entry of entries) {
      if (!entry || entry === mainSock) continue;
      if (entry.isMain) continue;
      const keys = [keyOf(entry.number), keyOf(entry.jid)].filter(Boolean);
      let sock = null;
      for (const k of keys) {
        const candidate = (byKey.get(k) || []).find(s => !seen.has(s));
        if (candidate) { sock = candidate; break; }
      }
      if (!sock) sock = unattributed.find(s => !seen.has(s)) || null;
      const okAttach = attach(sock);
      mapping.push(`+${entry.number || '?'} → ${okAttach ? '✅' : '❌ sin socket'}`);
    }

    if (!sockets.length && unattributed.length) {
      for (const s of unattributed) if (sockets.length < MAX_POOL) attach(s);
    }

    if (debug) {
      const main = sockets[0];
      const props = subbots ? inventory(subbots).slice(0, 24) : [];
      const lines = [
        `${e1} *Diagnóstico*`,
        `> Entradas: ${entries.length} · sockets: ${sockets.length} · descartados: ${skipped}`,
        `> query(): ${typeof main?.query} · reportUser(): ${typeof main?.reportUser}`,
        `> user: ${main?.user?.id || 'n/d'}`,
        props.length ? `> Props gestor: ${props.join(' ')}` : '> Props gestor: n/d',
        mapping.length ? `> Emparejado:\n${mapping.map(x => `> • ${x}`).join('\n')}` : ''
      ];

      if (!main) return m.reply(lines.filter(Boolean).join('\n'));

      try {
        const jid = await resolveJid(main, targetNum);
        await fire(main, jid);
        return m.reply([...lines, `> ✅ Enviado a ${jid}`].filter(Boolean).join('\n'));
      } catch (err) {
        return m.reply([...lines, `> ❌ ${describe(err)}`].filter(Boolean).join('\n'));
      }
    }

    if (sockets.length < 2) {
      await m.react('❌');
      return m.reply(`> ${e2} Solo hay ${sockets.length} socket utilizable. Probá *${prefix}ban debug ${targetNum}* y pegá la salida.`);
    }

    const total = times * sockets.length;
    let ok = 0;
    const errors = [];

    await m.react('⏳');
    await m.reply(`${e1} Reportando \`+${targetNum}\` ×${times} con *${sockets.length}* bots (*${total}* envíos). ${e3}`);

    const jids = new Map();
    for (const sock of sockets) jids.set(sock, await resolveJid(sock, targetNum));

    for (let round = 1; round <= times; round++) {
      const batch = sockets.map((sock, i) => (async () => {
        if (i) await new Promise(r => setTimeout(r, 350));
        try {
          await fire(sock, jids.get(sock));
          ok++;
        } catch (err) {
          const msg = describe(err);
          if (!errors.includes(msg)) errors.push(msg);
          console.error(`[BanError] ronda ${round} (${sock?.user?.id || 'socket'}): ${msg}`);
        }
      })());

      await Promise.allSettled(batch);
      if (round < times) await new Promise(r => setTimeout(r, 1200));
    }

    await m.react(ok ? '✅' : '❌');

    const resumen = `${e1} Finalizado: *${ok}/${total}* aceptados` +
      (total - ok ? `, *${total - ok}* fallidos` : '') +
      (skipped ? `, *${skipped}* cerrados` : '') + `. ${e3}`;

    if (errors.length) {
      return m.reply(`${resumen}\n> ${e2} Errores:\n${errors.slice(0, 3).map(e => `> • ${e}`).join('\n')}`);
    }
    return m.reply(resumen);
  },
};
