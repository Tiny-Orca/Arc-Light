export default {
  name: 'subbot',
  aliases: ['serbot', 'jadibot', 'code'],
  description: 'Vincula tu número como Sub-Bot mediante código de emparejamiento.',
  async execute(m, { args, bot, db, subbots, personality, prefix, utils }) {
    if (!subbots) return m.reply(`> ${personality.emoji('🌳')} _El gestor de Sub-Bots no está disponible._`);

    const divider = personality.menu?.divider;
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('✨');
    const action = (args[0] || '').toLowerCase();

    if (action === 'help' || action === 'ayuda') {
      return m.reply([
        divider,
        `${e1} *Sub-Bots (${globalThis.botName})* ${e3}`,
        `• *${prefix}subbot* — _Vincula tu propio número_`,
        `• *${prefix}subbot <número>* — _Vincula un número específico_`,
        `• *${prefix}subbot status* — _Ver estado de tu Sub-Bot_`,
        `• *${prefix}subbot stop* — _Cerrar y eliminar tu Sub-Bot_`,
        `• *${prefix}subbot on / off* — _Activar o desactivar Sub-Bots en el grupo (admins)_`,
        `• *${prefix}bots* — _Ver sockets activos_`,
        divider,
      ].filter(Boolean).join('\n'));
    }

    if (action === 'on' || action === 'off') {
      if (!m.isGroup) return m.reply(`> ${e2} _Este ajuste solo funciona en grupos._`);
      if (!m.isAdmin && !m.isOwner) return m.reply(`> ${e2} _Necesitas ser administrador para cambiar esto._`);
      const disabled = action === 'off';
      db.updateGroup(m.chat, { subbotDisabled: disabled });
      await m.react('✅');
      return m.reply(
        `${e1} *Sub-Bots* \`${disabled ? 'desactivados' : 'activados'}\` en este grupo ${e3}\n` +
        `> ${e2} _${disabled ? 'Los Sub-Bots ignorarán mensajes en este grupo.' : 'Los Sub-Bots ya pueden responder aquí.'}_`
      );
    }

    if (action === 'status' || action === 'estado') {
      const num = resolvePhone(m, args[1]);
      if (!num) return m.reply(`> ${e2} _No pude detectar tu número. Usa_ \`${prefix}subbot status <número>\``);
      const client = subbots.get(num);
      if (!client) return m.reply(`> ${e2} _No tienes un Sub-Bot activo para_ \`+${num}\``);
      return m.reply(
        `${e1} *Estado de Sub-Bot* ${e3}\n` +
        `> ${e2} *Número:* \`+${client.number}\`\n` +
        `> *Estado:* \`${client.connected ? 'Conectado' : 'Conectando...'}\`\n` +
        `> *Activo:* \`${utils.formatUptime(client.stats.uptimeMs)}\``
      );
    }

    if (action === 'stop' || action === 'del' || action === 'delete') {
      const num = m.isOwner && args[1] ? onlyDigits(args[1]) : resolvePhone(m);
      if (!num) return m.reply(`> ${e2} _No pude identificar el número de tu sesión._`);
      const stopped = await subbots.stop(num, { deleteSession: true });
      if (!stopped) return m.reply(`> ${e2} _No se encontró ninguna sesión para_ \`+${num}\``);
      await m.react('✅');
      return m.reply(`${e1} Sub-Bot \`+${num}\` *desconectado y eliminado* ${e3}`);
    }

    const phoneArg = action === 'create' || action === 'crear' ? args[1] : args[0];
    const targetNumber = resolvePhone(m, phoneArg);
    if (!targetNumber) {
      return m.reply(`> ${e2} _Ingresa un número válido con código de país. Ejemplo:_ \`${prefix}subbot 51999999999\``);
    }

    if (subbots.has(targetNumber)) {
      return m.reply(`> ${e2} _Ya existe un Sub-Bot activo para_ \`+${targetNumber}\`_. Usa_ \`${prefix}subbot stop\` _para cerrarlo._`);
    }

    if (!m.isOwner) {
      const wait = (cooldowns.get(m.sender) || 0) + COOLDOWN_MS - Date.now();
      if (wait > 0) {
        return m.reply(`> ${e2} _Espera_ *${Math.ceil(wait / 1000)}s* _antes de solicitar otro código._`);
      }
    }

    if (subbots.count >= subbots.maxSubbots) {
      return m.reply(`> ${e2} _Se alcanzó el límite de_ *${subbots.maxSubbots}* _Sub-Bots activos. Intenta más tarde._`);
    }

    cooldowns.set(m.sender, Date.now());
    await m.react('🕓');

    try {
      await subbots.spawn(targetNumber, {
        onCode: async code => {
          const clean = String(code).replace(/[^a-zA-Z0-9]/g, '');
          const formatted = clean.match(/.{1,4}/g)?.join('-') || clean;
          const info = [
            divider,
            `${e1} *Código de Vinculación (Sub-Bot)* ${e3}`,
            `> ${e2} *Número:* \`+${targetNumber}\``,
            `> *Código:* \`${formatted}\``,
            '',
            `1. Abre *WhatsApp* en tu teléfono`,
            `2. Ve a *Dispositivos vinculados* → *Vincular dispositivo*`,
            `3. Elige *Vincular con el número de teléfono*`,
            `4. Ingresa el código enviado abajo _(expira en 60s)_`,
            divider,
          ].filter(v => v !== undefined && v !== null).join('\n');

          const m1 = await m.reply(info);
          const m2 = await m.reply(formatted);
          setTimeout(() => {
            if (m1?.key) bot.send(m.chat, { delete: m1.key }).catch(() => {});
            if (m2?.key) bot.send(m.chat, { delete: m2.key }).catch(() => {});
          }, 60_000).unref?.();
        },
        onOpen: async () => {
          await m.react('✅');
          await m.reply(`${e1} *Sub-Bot conectado con éxito* \`+${targetNumber}\` ${e3}\n> ${e2} _Tu número ya puede responder comandos._`);
        },
        onError: async err => {
          await m.react('❌');
          await m.reply(`> ${e2} _No se pudo vincular_ \`+${targetNumber}\`: _${err.message}_`);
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
