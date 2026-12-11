const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

export default {
  name: 'ban',
  aliases: ['report', 'ban1'],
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
    const times = Number(timesRaw);

    if (!targetNum || isNaN(times) || !Number.isInteger(times) || times <= 0) {
      return m.reply(`> ${e2} Por favor, proporciona un número válido y una cantidad de repeticiones entera y positiva.`);
    }

    if (!subbots) {
      return m.reply(`> ${e2} El gestor de Sub-Bots no está disponible.`);
    }

    const activeBotsData = subbots.getActiveBots(null, true) || [];
    const allSockets = activeBotsData.map(b => b.sock || b.socket || b);
    
    if (allSockets.length === 0) {
      allSockets.push(bot);
    }

    await m.react('⏳');
    await m.reply(`${e1} Iniciando reporte masivo a \`+${targetNum}\` por ${times} veces con ${allSockets.length} bots. ${e3}`);

    let successfulReports = 0;

    for (let i = 0; i < times; i++) {
      for (const socket of allSockets) {
        try {
          if (socket && typeof socket.reportUser === 'function') {
            await socket.reportUser(`${targetNum}@s.whatsapp.net`);
            successfulReports++;
          } else {
            console.error(`[BanError] El bot no posee la función reportUser.`);
          }
        } catch (err) {
          console.error(`[BanError] Error reportando: ${err.message}`);
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    await m.react('✅');
    return m.reply(`${e1} Proceso finalizado. Total de reportes enviados: ${successfulReports}/${times * allSockets.length}. ${e3}`);
  },
};
