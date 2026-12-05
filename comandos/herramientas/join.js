export default {
  name: 'join',
  aliases: ['unirse', 'entrar'],
  description: 'Solicita el ingreso del bot a un grupo de WhatsApp',
  owner: true,
  async execute(m, { bot, args, prefix, personality }) {
    const marker = personality.emoji('🌳');
    let code;

    try {
      if (args.length !== 1) throw new Error();

      const url = new URL(args[0]);

      if (
        url.protocol !== 'https:' ||
        url.host !== 'chat.whatsapp.com' ||
        url.username ||
        url.password
      ) throw new Error();

      code = url.pathname.match(/^\/([A-Za-z0-9_-]{22})\/?$/)?.[1];

      if (!code) throw new Error();
    } catch {
      return m.reply(
        `> ${marker} Usa *${prefix}join* seguido de un enlace válido de invitación de WhatsApp.`
      );
    }

    await m.react('🕓');

    try {
      const group = await bot.groupGetInviteInfo(code);
      const name = group.subject || 'Grupo de WhatsApp';
      const joinedId = await bot.groupAcceptInvite(code);
      const groups = await bot.groupFetchAllParticipating().catch(() => null);
      const joined = groups && Object.hasOwn(groups, group.id || joinedId);

      await m.react('✅');

      if (joined || (!groups && joinedId && !group.joinApprovalMode)) {
        return m.reply(
          `> ${marker} El bot ingresó correctamente a *${name}*.`
        );
      }

      if (group.joinApprovalMode) {
        return m.reply(
          `> ${marker} Invitación procesada para *${name}*. El ingreso requiere aprobación de un administrador.`
        );
      }

      return m.reply(
        `> ${marker} Invitación procesada para *${name}*, pero no se pudo confirmar el ingreso.`
      );
    } catch (error) {
      await m.react('❌');

      const status = error.output?.statusCode ??
        error.statusCode ??
        error.data?.attrs?.code;

      const message = String(status) === '403'
        ? 'WhatsApp rechazó el ingreso.'
        : ['404', '410'].includes(String(status))
          ? 'El enlace es inválido o ha caducado.'
          : 'No se pudo procesar la invitación.';

      return m.reply(`> ${marker} ${message}`);
    }
  },
};
