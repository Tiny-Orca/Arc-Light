export default {
  name: 'subbot',
  aliases: ['serbot', 'jadibot', 'code'],
  description: 'Vincula tu número como Sub-Bot mediante código de emparejamiento.',
  async execute(m, { args, bot, db, subbots, personality, prefix, utils }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    if (!subbots) return m.reply(`> ${e2} El gestor de Sub-Bots no está disponible.`);

    const action = (args[0] || '').toLowerCase();

    if (action === 'on' || action === 'off') {
      if (!m.isGroup) return m.reply(`> ${e2} Este ajuste solo funciona en grupos.`);
      if (!m.isAdmin && !m.isOwner) return m.reply(`> ${e2} Necesitas ser administrador para cambiar esto.`);
      const disabled = action === 'off';
      db.updateGroup(m.chat, { subbotDisabled: disabled });
      await m.react('✅');
      return m.reply(`${e1} *Sub-Bots* \`${disabled ? 'desactivados' : 'activados'}\` en este grupo ${e3}
> ${e2} _${disabled ? 'Los Sub-Bots ignorarán mensajes aquí.' : 'Los Sub-Bots ya pueden responder aquí.'}_`);
    }

    if (action === 'status' || action === 'estado') {
      const num = resolvePhone(m, args[1]);
      if (!num) return m.reply(`> ${e2} No pude detectar tu número. Usa:\n> *${prefix}subbot status 504xxxxxxx*`);
      const client = subbots.get(num);
      if (!client) return m.reply(`> ${e2} No tienes un Sub-Bot activo para \`+${num}\`.`);
      const uptime = utils.formatUptime(client.stats.uptimeMs);
      return m.reply(`${e1} *Estado de Sub-Bot* ${e3}
> • *Número:* \`+${client.number}\`
> • *Estado:* \`${client.connected ? 'Conectado' : 'Conectando...'}\`
> • *Activo:* \`${uptime}\``);
    }

    if (action === 'stop' || action === 'del' || action === 'delete') {
      const num = m.isOwner && args[1] ? onlyDigits(args[1]) : resolvePhone(m, args[1]);
      if (!num) return m.reply(`> ${e2} No pude detectar tu número. Usa:\n> *${prefix}subbot stop 504xxxxxxx*`);
      const stopped = await subbots.stop(num, { deleteSession: true });
      if (!stopped) return m.reply(`> ${e2} No se encontró ninguna sesión para \`+${num}\`.`);
      await m.react('✅');
      return m.reply(`${e1} Sub-Bot \`+${num}\` *desconectado y eliminado* ${e3}`);
    }

    const phoneArg = action === 'create' || action === 'crear' ? args[1] : args[0];
    const num = resolvePhone(m, phoneArg);
    if (!num) {
      return m.reply(`> ${e2} No pude detectar tu número. Envíalo con código de país así:
> *${prefix}code 504xxxxxxx*`);
    }

    if (subbots.has(num)) {
      return m.reply(`> ${e2} Ya existe un Sub-Bot activo para \`+${num}\`. Usa *${prefix}subbot stop* para cerrarlo.`);
    }

    if (!m.isOwner) {
      const wait = (cooldowns.get(m.sender) || 0) + COOLDOWN_MS - Date.now();
      if (wait > 0) return m.reply(`> ${e2} Espera *${Math.ceil(wait / 1000)}s* antes de pedir otro código.`);
    }

    if (subbots.count >= subbots.maxSubbots) {
      return m.reply(`> ${e2} Se alcanzó el límite de *${subbots.maxSubbots}* Sub-Bots activos.`);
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
          await m.reply(`${e1} *Sub-Bot conectado con éxito* \`+${num}\` ${e3}
> ${e2} _Tu número ya puede responder comandos._`);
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

const COOLDOWN_MS = 60_000;
const cooldowns = new Map();
const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

const resolvePhone = (m, explicit = '') => {
  const fromArg = onlyDigits(explicit);
  if (fromArg.length >= 8 && fromArg.length <= 15) return fromArg;
  if (m.senderJid?.endsWith('@s.whatsapp.net')) {
    const n = onlyDigits(m.senderNumber);
    if (n.length >= 8 && n.length <= 15) return n;
  }
  return null;
};
