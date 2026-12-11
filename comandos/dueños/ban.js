const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

const SPAM_FLOW = 'account_info_report';
const REPORT_TIMEOUT = 20_000;
const WA_NET = 's.whatsapp.net';
const MAX_POOL = 200;
const MAX_DEPTH = 6;
const METHOD_CANDIDATES = ['get', 'getBot', 'getSocket', 'getSock', 'getInstance', 'byNumber', 'resolve', 'find', 'at'];
const SKIP = new Set([
  'constructor', 'parent', 'authState', 'keys', 'ev', 'ws', 'logger', 'log', 'options', 'config', 'db', 'utils',
  'personality', '_events', '_eventListeners', '_hooks', 'wamBuffer', 'events', 'buffer', 'serverProps',
  'messageMutex', 'receiptMutex', 'appStatePatchMutex', 'notificationMutex', 'placeholderResendCache', '__proto__'
]);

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

const resolveSocket = (x, depth = 0, seen = new Set()) => {
  if (!x || depth > 3) return null;
  if (typeof x !== 'object' && typeof x !== 'function') return null;
  if (seen.has(x)) return null;
  seen.add(x);
  if (hasReport(x)) return x;
  for (const k of ['sock', 'socket', 'client', 'conn', 'waSocket']) {
    let v;
    try { v = x[k]; } catch { continue; }
    if (hasReport(v)) return v;
  }
  for (const k of ['sock', 'socket', 'client', 'conn']) {
    let v;
    try { v = x[k]; } catch { continue; }
    const s = resolveSocket(v, depth + 1, seen);
    if (s) return s;
  }
  return null;
};

const huntBots = roots => {
  const pairs = [];
  const paths = [];
  const seen = new Set();

  const walk = (node, path, depth) => {
    if (!node || depth > MAX_DEPTH || pairs.length >= MAX_POOL) return;
    if (typeof node !== 'object' && typeof node !== 'function') return;
    if (seen.has(node)) return;
    seen.add(node);

    if (hasReport(node) && depth > 0) {
      pairs.push({ number: keyOf(node?.user?.id) || keyOf(node?.user?.lid), sock: node, path });
      return;
    }

    const kids = [];
    if (node instanceof Map || node instanceof Set) {
      let i = 0;
      for (const v of node.values()) kids.push([`[${i++}]`, v]);
      paths.push(`${path} (${node.constructor?.name || '?'}:${node.size})`);
    } else if (Array.isArray(node)) {
      node.slice(0, 40).forEach((v, i) => kids.push([`[${i}]`, v]));
      paths.push(`${path} (Array:${node.length})`);
    } else {
      const num = keyOf(node.number) || keyOf(node.jid);
      if (num) {
        const s = resolveSocket(node);
        if (s) { seen.add(s); pairs.push({ number: num, sock: s, path }); }
      }
      for (const name of ownNames(node, 1)) {
        if (SKIP.has(name)) continue;
        let v;
        try { v = node[name]; } catch { continue; }
        if (v && typeof v === 'object') kids.push([name, v]);
      }
    }

    for (const [name, v] of kids) walk(v, `${path}.${name}`, depth + 1);
  };

  for (const [label, root] of roots) walk(root, label, 0);
  return { pairs, paths };
};

const probe = async (manager, num) => {
  if (!manager) return null;
  for (const name of METHOD_CANDIDATES) {
    if (typeof manager[name] !== 'function') continue;
    try {
      const res = await Promise.resolve(manager[name](num));
      const sock = resolveSocket(res);
      if (sock) return { sock, via: name };
    } catch {}
  }
  return null;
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

    const roots = [];
    if (subbots) roots.push(['subbots', subbots]);
    if (bot) roots.push(['bot', bot]);
    for (const k of ['subbots', 'subBots', 'clients', 'sockets', 'botManager', 'manager']) {
      const g = globalThis[k];
      if (g && g !== subbots && typeof g === 'object') roots.push([`global.${k}`, g]);
    }

    const { pairs, paths } = huntBots(roots);

    const byNumber = new Map();
    const byUser = new Map();
    const unattributed = [];
    for (const p of pairs) {
      if (p.number) {
        if (!byNumber.has(p.number)) byNumber.set(p.number, []);
        byNumber.get(p.number).push(p.sock);
      }
      const u = keyOf(p.sock?.user?.id) || keyOf(p.sock?.user?.lid);
      if (u) {
        if (!byUser.has(u)) byUser.set(u, []);
        byUser.get(u).push(p.sock);
      }
      if (!p.number && !u) unattributed.push(p.sock);
    }

    const seen = new Set();
    const sockets = [];
    const mapping = [];
    let skipped = 0;

    const attach = sock => {
      if (!sock || seen.has(sock)) return false;
      if (!isAlive(sock)) { skipped++; return false; }
      seen.add(sock);
      sockets.push(sock);
      return true;
    };

    if (mainSock && hasReport(mainSock)) attach(mainSock);

    const subEntries = entries.filter(x => x && x !== mainSock && !x.isMain);
    for (const entry of subEntries) {
      const num = keyOf(entry.number);
      let sock = (byNumber.get(num) || []).find(s => !seen.has(s)) || null;
      let via = sock ? 'árbol' : '';

      if (!sock) {
        const probed = await probe(subbots, num);
        if (probed) { sock = probed.sock; via = probed.via; }
      }
      if (!sock) {
        const alt = keyOf(entry.jid);
        for (const k of [num, alt]) {
          const cand = (byUser.get(k) || []).find(s => !seen.has(s));
          if (cand) { sock = cand; via = 'user.id'; break; }
        }
      }
      if (!sock) sock = unattributed.find(s => !seen.has(s)) || null;
      mapping.push(`+${entry.number || '?'} → ${attach(sock) ? `✅ ${via || 'suelto'}` : '❌'}`);
    }

    if (sockets.length - 1 < subEntries.length) {
      for (const s of unattributed) {
        if (sockets.length - 1 >= subEntries.length) break;
        attach(s);
      }
    }

    if (debug) {
      const main = sockets[0];
      const own = subbots ? Object.getOwnPropertyNames(subbots).join(' ') : 'n/d';
      const methods = subbots ? [...ownNames(subbots, 2)].filter(n => typeof subbots[n] === 'function').join(' ') : 'n/d';
      const lines = [
        `${e1} *Diagnóstico v5*`,
        `> sub-bots: ${subEntries.length} · pares encontrados: ${pairs.length} · sockets: ${sockets.length}`,
        `> query(): ${typeof main?.query} · user: ${main?.user?.id || 'n/d'}`,
        `> Propias gestor: ${own}`,
        `> Métodos gestor: ${methods}`,
        `> Rutas:\n${paths.slice(0, 12).map(p => `> • ${p}`).join('\n') || '> • nada'}`,
        pairs.length ? `> Pares:\n${pairs.slice(0, 10).map(p => `> • ${p.path} → +${p.number || '?'}`).join('\n')}` : '> Pares: ninguno',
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
      return m.reply(`> ${e2} Solo ${sockets.length} socket utilizable. Corré *${prefix}ban debug ${targetNum}* y pegá la salida.`);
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
