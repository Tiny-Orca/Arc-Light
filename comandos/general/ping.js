export default {
  name: 'ping',
  aliases: ['p', 'latencia'],
  description: 'Muestra una mínima información del estado del bot.',
  async execute(m, { bot, utils }) {
    const start = performance.now();
    await m.react('🕓');
    const latency = (performance.now() - start).toFixed(2);
    const uptime = utils.formatUptime(bot.stats.uptimeMs);
    const ram = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
    const text = `*${latency} ms*
> • *Actividad:* ${uptime}
> • *RAM:* ${ram} MB`;
    await m.reply(text);
  },
};
