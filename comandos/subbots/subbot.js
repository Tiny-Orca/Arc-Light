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

    if (!subbots) {
      return m.reply(`> ${e2} El gestor de Sub-Bots no se encuentra disponible en este momento.`);
    }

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
        return m.reply(`> ${e2} No fue posible verificar su número. Ejecute *${prefix}subbot stop* directamente desde su propio Sub-Bot.`);
      }

      const stopped = await subbots.stop(num, { deleteSession: true });
      if (!stopped) {
        return m.reply(`> ${e2} No se encontró ninguna sesión activa asociada a \`+${num}\`.`);
      }

      await m.react('✅');
      return m.reply(`${e1} La sesión de Sub-Bot \`+${num}\` ha sido *desconectada y eliminada* correctamente ${e3}`);
    }

    const phoneArg = action === 'create' || action === 'crear' ? args[1] : args[0];
    const argNum = onlyDigits(phoneArg);
    const senderNum = m.senderJid?.endsWith('@s.whatsapp.net') ? onlyDigits(m.senderNumber) : '';
    const num = m.isOwner
      ? (argNum.length >= 8 && argNum.length <= 15 ? argNum : senderNum)
      : (senderNum || (argNum.length >= 8 && argNum.length <= 15 ? argNum : ''));

    if (!num) {
      const text = `> ${e2} No fue posible detectar su número automáticamente. Por favor, indíquelo con código de país:
> • *Ejemplo:* ${prefix}code 504xxxxxxx`;
      return m.reply(text);
    }

    if (subbots.has(num)) {
      return m.reply(`> ${e2} Ya existe una sesión de Sub-Bot activa para \`+${num}\`. Utilice *${prefix}subbot stop* si desea cerrarla.`);
    }

    if (!m.isOwner) {
      if (cooldowns.size > 1000) {
        const now = Date.now();
        for (const [k, ts] of cooldowns) {
          if (now - ts >= COOLDOWN_MS) cooldowns.delete(k);
        }
        while (cooldowns.size > 1000) cooldowns.delete(cooldowns.keys().next().value);
      }
      const wait = (cooldowns.get(m.sender) || 0) + COOLDOWN_MS - Date.now();
      if (wait > 0) {
        return m.reply(`> ${e2} Por favor, aguarde *${Math.ceil(wait / 1000)} segundos* antes de solicitar un nuevo código.`);
      }
    }

    if (subbots.count >= subbots.maxSubbots) {
      return m.reply(`> ${e2} Se ha alcanzado la capacidad máxima de *${subbots.maxSubbots}* Sub-Bots activos en este servidor.`);
    }

    cooldowns.set(m.sender, Date.now());
    await m.react('🕓');

    try {
      await subbots.spawn(num, {
        onCode: async rawCode => {
          const clean = String(rawCode).replace(/[^a-zA-Z0-9]/g, '');
          const code = clean.match(/.{1,4}/g)?.join('-') || clean;
          const text = `${e1} *Vinculación de Sub-Bot* ${e3}
> • *Número:* \`+${num}\`
> • *Código:* \`${code}\`

*Instrucciones:*
1. Abra *WhatsApp* en su dispositivo.
2. Ingrese a *Dispositivos vinculados* › *Vincular un dispositivo*.
3. Seleccione *Vincular con el número de teléfono*.
4. Introduzca el código enviado a continuación _(expira en 60 segundos)_.`;

          const m1 = await m.reply(text);
          const m2 = await m.reply(code);
          setTimeout(() => {
            if (m1?.key) bot.send(m.chat, { delete: m1.key }).catch(() => {});
            if (m2?.key) bot.send(m.chat, { delete: m2.key }).catch(() => {});
          }, 60_000).unref?.();
        },
        onOpen: async () => {
          await m.react('✅');
          const text = `${e1} *Sub-Bot vinculado correctamente* (\`+${num}\`) ${e3}
> ${e2} La sesión se encuentra activa y lista para operar.`;
          await m.reply(text);
        },
        onError: async err => {
          await m.react('❌');
          await m.reply(`> ${e2} No fue posible completar la vinculación de \`+${num}\`: _${err.message}_`);
        },
      });
    } catch (err) {
      await m.react('❌');
      await m.reply(`> ${e2} Se produjo un error durante la solicitud: _${err.message}_`);
    }
  },
};
