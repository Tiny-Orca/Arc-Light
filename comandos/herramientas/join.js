function errorCode(error) {
  const values = [
    typeof error?.data === 'number' || typeof error?.data === 'string' ? error.data : undefined,
    error?.data?.attrs?.code,
    error?.statusCode,
    error?.output?.statusCode,
    error?.code,
  ];
  return values.find(value => value != null && String(value).trim() && String(value) !== 'NaN') ?? 'desconocido';
}

function errorMessage(error, code) {
  const text = String(error?.message || error?.output?.payload?.message || 'Error desconocido');
  return text.replaceAll(code, '[invitación]').replace(/\b\d{7,}(?:[-:]\d+)?(?:@[\w.]+)?\b/g, '[identificador]').replace(/[\r\n]+/g, ' ').slice(0, 220);
}

export default {
  name: 'join',
  aliases: ['unirse', 'entrar'],
  description: 'Solicita el ingreso del bot a un grupo de WhatsApp',
  owner: true,
  async execute(m, { bot, args, prefix, personality }) {
    const marker = personality.emoji('🌳');
    const debug = args.includes('--debug');
    const values = args.filter(arg => arg !== '--debug');
    const trace = [];
    let code;

    try {
      if (values.length !== 1) throw new Error();
      const url = new URL(values[0]);
      if (url.protocol !== 'https:' || url.host !== 'chat.whatsapp.com' || url.username || url.password) throw new Error();
      code = url.pathname.match(/^\/([A-Za-z0-9_-]{22})\/?$/)?.[1];
      if (!code) throw new Error();
    } catch {
      return m.reply(`> ${marker} Usa *${prefix}join* seguido de un enlace válido de WhatsApp.\n> ${prefix}join <enlace> --debug`);
    }

    const sock = bot.sock;
    const react = emoji => Promise.resolve().then(() => m.react(emoji)).catch(() => {});
    const log = (stage, result) => {
      if (debug) trace.push(`${stage}: ${result}`);
    };
    const reply = (text, emoji) => {
      const details = debug ? `\n\n*DEBUG JOIN*\n${trace.map(line => `> ${line}`).join('\n')}` : '';
      if (debug) console.log(`[Join] ${trace.join(' | ')}`);
      return react(emoji).then(() => m.reply(`> ${marker} ${text}${details}`));
    };
    const logError = (stage, error) => log(stage, `${errorCode(error)} — ${errorMessage(error, code)}`);

    log('Enlace', 'válido');
    if (!sock || typeof sock.groupAcceptInvite !== 'function') {
      log('Socket', 'no disponible o incompatible');
      return reply('La conexión de WhatsApp no está disponible.', '❌');
    }

    log('Socket', 'bot.sock disponible');
    await react('🕓');
    let group;

    if (typeof sock.groupGetInviteInfo === 'function') {
      try {
        group = await sock.groupGetInviteInfo(code);
        log('groupGetInviteInfo', `OK; aprobación: ${group?.joinApprovalMode == null ? 'desconocida' : group.joinApprovalMode ? 'sí' : 'no'}`);
      } catch (error) {
        logError('groupGetInviteInfo', error);
      }
    } else {
      log('groupGetInviteInfo', 'no disponible');
    }

    const name = group?.subject || 'grupo de WhatsApp';
    let joinedId;

    try {
      joinedId = await sock.groupAcceptInvite(code);
      log('groupAcceptInvite', joinedId ? 'OK; JID recibido' : 'OK; sin JID');
    } catch (error) {
      logError('groupAcceptInvite', error);
      const status = String(errorCode(error));
      const message = {
        '401': 'WhatsApp no autorizó la operación. Revisa la sesión.',
        '403': 'WhatsApp rechazó el ingreso. Puede deberse a restricciones del grupo o de la cuenta.',
        '404': 'No se encontró la invitación o el grupo.',
        '408': 'WhatsApp no respondió a tiempo. No se pudo confirmar el resultado.',
        '410': 'La invitación ya no está disponible.',
        '429': 'WhatsApp limitó temporalmente las solicitudes.',
      }[status] || 'No se pudo procesar la invitación. Usa --debug para conocer el error.';
      return reply(message, '❌');
    }

    const groupId = group?.id || joinedId;
    if (groupId && typeof sock.groupFetchAllParticipating === 'function') {
      try {
        const groups = await sock.groupFetchAllParticipating();
        if (groups && typeof groups === 'object') {
          const joined = Object.hasOwn(groups, groupId);
          log('groupFetchAllParticipating', joined ? 'membresía confirmada' : 'grupo no encontrado entre las membresías');
          if (joined) return reply(`El bot ya pertenece a *${group?.subject || groups[groupId]?.subject || name}*.`, '✅');
        } else {
          log('groupFetchAllParticipating', 'respuesta no válida');
        }
      } catch (error) {
        logError('groupFetchAllParticipating', error);
      }
    } else {
      log('groupFetchAllParticipating', 'sin JID o método no disponible');
    }

    if (group?.joinApprovalMode) {
      return reply(`Invitación procesada para *${name}*. El grupo requiere aprobación de un administrador; la entrada aún no está confirmada.`, '🕓');
    }

    if (joinedId) {
      return reply(`WhatsApp aceptó la invitación para *${name}*, pero todavía no se pudo verificar la membresía.`, '🕓');
    }

    return reply('WhatsApp procesó la invitación sin devolver un identificador de grupo. No se pudo confirmar el ingreso ni la solicitud pendiente.', '🕓');
  },
};
