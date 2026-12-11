const onlyDigits = v => String(v ?? '').replace(/\D/g, '');
const REPORT_METHODS = ['reportUser', 'reportSpam', 'report'];
const SOCKET_KEYS = ['sock', 'socket', 'client', 'conn', 'waSocket', 'connection'];

const hasReport = o => !!o && REPORT_METHODS.some(k => typeof o[k] === 'function');

const toSocket = entry => {
  if (!entry || (typeof entry !== 'object' && typeof entry !== 'function')) return null;
  if (hasReport(entry)) return entry;
  for (const k of SOCKET_KEYS) if (hasReport(entry[k])) return entry[k];
  for (const k of SOCKET_KEYS) if (typeof entry[k]?.sendMessage === 'function') return entry[k];
  if (typeof entry.sendMessage === 'function') return entry;
  return null;
};

const isAlive = s => !s?.ws || s.ws.isOpen !== false;

const fire = async (sock, jid) => {
  const method = REPORT_METHODS.find(k => typeof sock[k] === 'function');
  if (!method) throw new Error('El socket no expone método de reporte.');
  return sock[method](jid);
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

    const targetNum = onlyDigits(args[0]);
    const times = Number(args[1]);

    if (!targetNum || !args[1]) {
      return m.reply(`> ${e2} Uso incorrecto. Ejemplo: *${prefix}ban 504xxxxxxx 5*`);
    }
    if (targetNum.length < 8 || targetNum.length > 15) {
      return m.reply(`> ${e2} El número debe incluir código de país (entre 8 y 15 dígitos).`);
    }
    if (!Number.isInteger(times) || times <= 0) {
      return m.reply(`> ${e2} La cantidad de repeticiones debe ser un entero positivo.`);
    }
    if (times > 50) {
      return m.reply(`> ${e2} Máximo *50* repeticiones por ejecución.`);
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
          const variants = [() => subbots.getActiveBots(null, true), () => subbots.getActiveBots()];
          for (const call of variants) {
            try {
              const res = await Promise.resolve(call());
              if ((Array.isArray(res) && res.length) || (res instanceof Map && res.size)) {
                pushList(out, res);
                break;
              }
            } catch (err) {
              console.error(`[BanError] getActiveBots: ${err?.message || err}`);
            }
          }
        }
        pushList(out, subbots.bots);
        pushList(out, subbots.sessions);
      }
      return out;
    };

    const seen = new Set();
    const sockets = [];
    let skipped = 0;

    for (const entry of await collect()) {
      const sock = toSocket(entry);
      if (!sock || seen.has(sock)) { if (!sock) skipped++; continue; }
      seen.add(sock);
      if (!isAlive(sock)) { skipped++; continue; }
      sockets.push(sock);
    }

    if (!sockets.length) {
      await m.react('❌');
      return m.reply(`> ${e2} No se encontró ningún socket operativo (${skipped} descartados). Revisá el gestor de Sub-Bots.`);
    }

    const jid = `${targetNum}@s.whatsapp.net`;
    const total = times * sockets.length;
    let ok = 0;
    let fail = 0;

    await m.react('⏳');
    await m.reply(
      `${e1} Reportando \`+${targetNum}\` ×${times} con *${sockets.length}* bots ` +
      `(*${total}* envíos)${skipped ? `, ${skipped} omitidos` : ''}. ${e3}`
    );

    for (let round = 1; round <= times; round++) {
      const batch = sockets.map((sock, i) => (async () => {
        if (i) await new Promise(r => setTimeout(r, i * 350));
        try {
          await fire(sock, jid);
          ok++;
        } catch (err) {
          fail++;
          console.error(`[BanError] ronda ${round}: ${err?.message || err}`);
        }
      })());

      await Promise.allSettled(batch);
      if (round < times) await new Promise(r => setTimeout(r, 1200));
    }

    await m.react(ok ? '✅' : '❌');

    const resumen = `${e1} Finalizado: *${ok}/${total}* reportes aceptados` +
      (fail ? `, *${fail}* fallidos` : '') +
      (skipped ? `, *${skipped}* sockets omitidos` : '') + `. ${e3}`;

    if (!ok && sockets.length) {
      return m.reply(`${resumen}\n> ${e2} Ningún envío prosperó: verificá que la build de Baileys exponga \`reportUser\`.`);
    }
    return m.reply(resumen);
  },
};
