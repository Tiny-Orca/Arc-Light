const onlyDigits = v => {
  const str = String(v ?? '');
  return str.replace(/\D/g, '');
};

export default {
  name: 'ban1',
  aliases: ['reportnumber'],
  description: 'Reporta un número usando el Bot Principal y todos los Sub-Bots.',
  owner: true,
  async execute(m, { args, bot, subbots, personality, prefix }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');

    const targetRaw = args[0];
    const timesRaw = args[1];

    if (!targetRaw || !timesRaw) {
      return m.reply(`> ${e2} Uso incorrecto. Ejemplo: *${prefix}ban 504xxxxxxx 5*`);
    }

    const targetNum = onlyDigits(targetRaw);
    const times = parseInt(timesRaw);

    if (!targetNum || isNaN(times) || times <= 0) {
      return m.reply(`> ${e2} Por favor, proporciona un número válido y una cantidad de repeticiones numérica.`);
    }

    if (!subbots) {
      return m.reply(`> ${e2} El gestor de Sub-Bots no está disponible.`);
    }

    const allBots = [bot, ...subbots.list];

    await m.react('⏳');
    await m.reply(`${e1} Iniciando reporte masivo a \`+${targetNum}\` por ${times} veces con ${allBots.length} bots. ${e3}`);

    for (let i = 0; i < times; i++) {
      for (const currentBot of allBots) {
        try {
          await currentBot.sendMessage(`${targetNum}@s.whatsapp.net`, { text: 'Reportado' });
        } catch (err) {
          console.error('Error al reportar:', err);
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    await m.react('✅');
    return m.reply(`${e1} Proceso de reporte finalizado correctamente. ${e3}`);
  },
};
