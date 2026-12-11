const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

const SPAM_FLOW = 'account_info_report';
const REPORT_TIMEOUT = 20_000;
const WA_NET = 's.whatsapp.net';

const hasQuery = n => !!n && typeof n.query === 'function' && typeof n.sendNode === 'function';
const hasReport = n => !!n && (hasQuery(n) || typeof n.reportUser === 'function');

const deepSocket = (node, depth = 0, seen = new Set()) => {
  if (!node || depth > 4) return null;
  if (typeof node !== 'object' && typeof node !== 'function') return null;
  if (seen.has(node)) return null;
  seen.add(node);

  if (hasReport(node)) return node;

  for (const key of Object.keys(node)) {
    if (key === 'parent' || key === 'store' || key === 'authState' || key === 'keys') continue;
    let value;
    try { value = node[key]; } catch { continue; }
    if (!value || (typeof value !== 'object' && typeof value !== 'function')) continue;
    const found = deepSocket(value, depth + 1, seen);
    if (found) return found;
  }
  return null;
};

const isAlive = s => !s?.ws || s.ws.isOpen !== false;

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
      if (list instanceof Map) out.push(...list.values());
      else if (Array.isArray(list)) out.push(...list);
      else if (typeof list === 'object') out.push(...Object.values(list));
    };

    const collect = async () => {
      const out = [];
      try { const main = bot?.sock || bot?.socket || bot; if (main) out.push(main); } catch {}

      if (subbots) {
        if (typeof subbots.getActiveBots === 'function') {
          for (const call of [() => subbots.getActiveBots(null, true), () => subbots.getActiveBots()]) {
            try {
              const res = await Promise.resolve(call());
              if (res instanceof Map || Array.isArray(res)) { pushList(out, res); break; }
              if (res && typeof res === 'object') {
                pushList(out, res.bots || res.list || res.data || res.items);
                if (Array.isArray(res.bots) || Array.isArray(res.list)) break;
              }
            } catch (err) {
              console.error(`[BanError] getActiveBots: ${describe(err)}`);
            }
          }
        }
        pushList(out, subbots.bots);
        pushList(out, subbots.sessions);
        pushList(out, subbots.active);
      }
      return out;
    };

    const entries = await collect();
    const seen = new Set();
    const sockets = [];
    const rejects = [];
    let skipped = 0;

    for (const entry of entries) {
      const sock = deepSocket(entry);
      if (!sock) {
        skipped++;
        if (debug) rejects.push(`entrada sin socket: ${entry?.constructor?.name || typeof entry} → [${Object.keys(entry || {}).slice(0, 8).join(', ')}]`);
        continue;
      }
      if (seen.has(sock)) continue;
      seen.add(sock);
      if (!isAlive(sock)) { skipped++; if (debug) rejects.push('socket cerrado'); continue; }
      sockets.push(sock);
    }

    if (debug) {
      const main = sockets[0];
      const lines = [
        `${e1} *Diagnóstico*`,
        `> Entradas: ${entries.length} · sockets válidos: ${sockets.length} · descartados: ${skipped}`,
        `> query(): ${typeof main?.query} · reportUser(): ${typeof main?.reportUser}`,
        `> user: ${main?.user?.id || 'n/d'}`,
        rejects.length ? `> Rechazos:\n${rejects.slice(0, 8).map(r => `> • ${r}`).join('\n')}` : ''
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

    if (!sockets.length) {
      await m.react('❌');
      return m.reply(`> ${e2} Ningún socket operativo (${skipped} descartados). Probá *${prefix}ban debug ${targetNum}*.`);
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
      (skipped ? `, *${skipped}* sockets omitidos` : '') + `. ${e3}`;

    if (errors.length) {
      return m.reply(`${resumen}\n> ${e2} Errores:\n${errors.slice(0, 3).map(e => `> • ${e}`).join('\n')}`);
    }
    return m.reply(resumen);
  },
};
