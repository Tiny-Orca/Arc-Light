const COOLDOWN_MS = 60_000;
const cooldowns = new Map();
const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

export default {
  name: 'subbot',
  aliases: ['serbot', 'jadibot', 'code'],
  description: 'Vincula tu número como Sub-Bot mediante código de emparejamiento.',
  async execute(m, { args, bot, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (!subbots) return m.reply(`> ${e2} El gestor de Sub-Bots no está disponible.`);

    const action = (args[0] || '').toLowerCase();

    if (action === 'stop' || action === 'del' || action === 'delete') {
      let num = '';
      if (m.isOwner) {
        const raw = m.mentionedJid[0] || m.quoted?.sender || args[1] || (bot.isSubbot ? bot.number : m.senderNumber);
        num = subbots.resolveTargetNumber(m, raw);
      } else if (bot.isSubbot && m.isSubbotOwner) {
        num = bot.number;
      } else if (m.senderJid?.endsWith('@s.whatsapp.net')) {
        num = m.senderNumber;
      }

      if (!num) {
        return m.reply(`> ${e2} No se pudo verificar tu número. Ejecuta *${prefix}subbot stop* desde tu propio Sub-Bot.`);
      }

      const stopped = await subbots.stop(num, { deleteSession: true });
      if (!stopped) return m.reply(`> ${e2} No se encontró ninguna sesión para \`+${num}\`.`);
      await m.react('✅');
      return m.reply(`${e1} Sub-Bot \`+${num}\` *desconectado y eliminado* ${e3}`);
    }

    const phoneArg = action === 'create' || action === 'crear' ? args[1] : args[0];
    const argNum = onlyDigits(phoneArg);
    const senderNum = m.senderJid?.endsWith('@s.whatsapp.net') ? onlyDigits(m.senderNumber) : '';
    const num = m.isOwner
      ? (argNum.length >= 8 && argNum.length <= 15 ? argNum : senderNum)
      : (senderNum || (argNum.length >= 8 && argNum.length <= 15 ? argNum : ''));

    if (!num) {
      const text = `> ${e2} No se pudo detectar tu número real. Indícalo con código de país así:
> *${prefix}code 504xxxxxxx*`;
      return m.reply(text);
    }

    if (subbots.has(num)) {
      return m.reply(`> ${e2} Ya existe un Sub-Bot activo para \`+${num}\`. Usa *${prefix}subbot stop* para cerrarlo.`);
    }

    if (!m.isOwner) {
      const wait = (cooldowns.get(m.sender) || 0) + COOLDOWN_MS - Date.now();
      if (wait > 0) {
        return m.reply(`> ${e2} Por favor, espera *${Math.ceil(wait / 1000)}s* antes de solicitar otro código.`);
      }
    }

    if (subbots.count >= subbots.maxSubbots) {
      return m.reply(`> ${e2} Se ha alcanzado el límite máximo de *${subbots.maxSubbots}* Sub-Bots activos.`);
    }

    cooldowns.set(m.sender, Date.now());
    await m.react('🕓');

    try {
      await subbots.spawn(num, {
        onCode: async rawCode => {
          const clean = String(rawCode).replace(/[^a-zA-Z0-9]/g, '');
          const code = clean.match(/.{1,4}/g)?.join('-') || clean;
          const text = `${e1} *Código de Vinculación* ${e3}
> • *Número:* \`+${num}\`
> • *Código:* \`${code}\`

1. Abre *WhatsApp* en tu teléfono
2. Ve a *Dispositivos vinculados* → *Vincular dispositivo*
3. Elige *Vincular con el número de teléfono*
4. Ingresa el código enviado abajo _(expira en 60s)_`;

          const m1 = await m.reply(text);
          const m2 = await m.reply(code);
          setTimeout(() => {
            if (m1?.key) bot.send(m.chat, { delete: m1.key }).catch(() => {});
            if (m2?.key) bot.send(m.chat, { delete: m2.key }).catch(() => {});
          }, 60_000).unref?.();
        },
        onOpen: async () => {
          await m.react('✅');
          const text = `${e1} *Sub-Bot vinculado correctamente* \`+${num}\` ${e3}
> ${e2} _La sesión se encuentra activa y lista para responder comandos._`;
          await m.reply(text);
        },
        onError: async err => {
          await m.react('❌');
          await m.reply(`> ${e2} No se pudo vincular \`+${num}\`: _${err.message}_`);
        },
      });
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${err.message}`);
    }
  },
};
