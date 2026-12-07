export default {
  name: 'advertencias',
  aliases: ['warns', 'adv'],
  description: 'Activa o desactiva el modo advertencias (3 advertencias antes de expulsar).',
  group: true,
  admin: true,
  async execute(m, { personality, db, utils, args, prefix }) {
    const opt = args[0]?.toLowerCase();
    const divider = personality.menu?.divider;
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    if (opt === 'on' || opt === 'off') {
      const advertencias = opt === 'on';
      db.updateGroup(m.chat, { advertencias });
      await m.react('✅');
      return m.reply(
        `${e1} *Advertencias* \`${advertencias ? 'activadas' : 'desactivadas'}\` ${e3}\n` +
        (advertencias
          ? `> ${e2} _Al superar las *3* advertencias el usuario será expulsado._`
          : `> ${e2} _Los infractores serán expulsados inmediatamente._`)
      );
    }

    if (opt === 'reset') {
      const target = m.mentionedJid[0] || m.quoted?.sender;
      if (!target) {
        return m.reply(`> ${e2} _Menciona o cita al usuario para reiniciar sus advertencias._`);
      }
      const participants = m.groupMetadata?.participants || [];
      const { jid, tag, part } = utils.mentionOf(target, participants);
      const group = db.getGroup(m.chat);
      const warnings = { ...(group.warnings || {}) };
      for (const k of [target, jid, part?.id, part?.lid, part?.phoneNumber].filter(Boolean)) {
        delete warnings[k];
        delete warnings[utils.normalizeJid(k)];
      }
      db.updateGroup(m.chat, { warnings });
      await m.react('✅');
      return m.reply({
        text: `${e2} Advertencias reiniciadas para ${tag} ${e3}`,
        mentions: [jid],
      });
    }

    const group = db.getGroup(m.chat);
    return m.reply([
      divider,
      `${e1} *Sistema de Advertencias* ${e3}`,
      `> ${e2} *Estado:* \`${group.advertencias ? 'Activadas (máx. 3)' : 'Desactivadas'}\``,
      `• *${prefix}advertencias on* — _Activar advertencias_`,
      `• *${prefix}advertencias off* — _Expulsión directa_`,
      `• *${prefix}advertencias reset @user* — _Limpiar advertencias_`,
      divider,
    ].filter(Boolean).join('\n'));
  },
};
