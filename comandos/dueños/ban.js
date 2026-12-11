const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

const SPAM_FLOW = 'account_info_report';
const REPORT_TIMEOUT = 20_000;
const WA_NET = 's.whatsapp.net';

const hasQuery = n => !!n && typeof n.query === 'function' && typeof n.sendNode === 'function';
const hasReport = n => !!n && (hasQuery(n) || typeof n.reportUser === 'function');
const keyOf = v => onlyDigits(String(v ?? '').split('@')[0].split(':')[0]);
const isAlive = s => !s?.ws || s.ws.isOpen !== false;

const toSocket = x => {
  if (!x) return null;
  if (hasReport(x)) return x;
  for (const k of ['sock', 'socket', 'client', 'conn', 'waSocket']) {
    let v;
    try { v = x[k]; } catch { continue; }
    if (hasReport(v)) return v;
  }
  return null;
};

const toArray = list => {
  if (!list) return [];
  if (list instanceof Map || list instanceof Set) return [...list.values()];
  if (Array.isArray(list)) return list;
  if (typeof list === 'object') return Object.values(list);
  return [];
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
    if (times > 30) {
      return m.reply(`> ${e2} Máximo *30* repeticiones por ejecución.`);
    }

    const mainSock = toSocket(bot?.sock || bot?.socket || bot);
    const mainNum = keyOf(mainSock?.user?.id) || keyOf(bot?.number) || keyOf(m.senderNumber);

    let index = [];
    if (subbots && typeof subbots.list === 'function') {
      try { index = toArray(await Promise.resolve(subbots.list())).filter(Boolean); } catch {}
    }

    const byNumber = new Map();
    for (const item of index) {
      const n = keyOf(item?.number) || keyOf(item?.jid);
      if (n) byNumber.set(n, item);
    }

    const nums = new Set();
    const addEntries = list => {
      for (const e of toArray(list)) {
        if (!e || e === mainSock || e.isMain) continue;
        const n = keyOf(e.number) || keyOf(e.jid) || keyOf(toSocket(e)?.user?.id);
        if (n && n !== mainNum) nums.add(n);
      }
    };

    if (subbots && typeof subbots.getActiveBots === 'function') {
      for (const call of [() => subbots.getActiveBots(null, true), () => subbots.getActiveBots()]) {
        try {
          const res = await Promise.resolve(call());
          if (toArray(res).length) { addEntries(res); break; }
        } catch (err) {
          console.error(`[BanError] getActiveBots: ${describe(err)}`);
        }
      }
    }
    for (const n of byNumber.keys()) if (n !== mainNum) nums.add(n);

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

    if (mainSock) attach(mainSock);

    for (const num of nums) {
      let sock = null;

      if (typeof subbots?.isBotConnected === 'function') {
        try { if (!subbots.isBotConnected(num)) { skipped++; mapping.push(`+${num} → cerrado`); continue; } } catch {}
      }

      if (typeof subbots?.get === 'function') {
        try { sock = toSocket(await Promise.resolve(subbots.get(num))); } catch {}
      }
      if (!sock) sock = toSocket(byNumber.get(num));

      mapping.push(`+${num} → ${attach(sock) ? '✅' : '❌'}`);
    }

    if (debug) {
      const main = sockets[0];
      const lines = [
        `${e1} *Diagnóstico v7*`,
        `> números: ${nums.size} · sockets: ${sockets.length} · descartados: ${skipped}`,
        `> query(): ${typeof main?.query} · user: ${main?.user?.id || 'n/d'}`,
        mapping.length ? `> Emparejado:\n${mapping.map(x => `> • ${x}`).join('\n')}` : '> Sin sub-bots activos.'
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
      return m.reply(`> ${e2} Solo ${sockets.length} socket utilizable. Corré *${prefix}ban debug ${targetNum}*.`);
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
        if (i) await new Promise(r => setTimeout(r, i * 350));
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
      (skipped ? `, *${skipped}* omitidos` : '') + `. ${e3}`;

    if (errors.length) {
      return m.reply(`${resumen}\n> ${e2} Errores:\n${errors.slice(0, 3).map(e => `> • ${e}`).join('\n')}`);
    }
    return m.reply(resumen);
  },
};
