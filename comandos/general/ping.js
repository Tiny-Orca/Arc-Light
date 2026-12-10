export default {
  name: 'ping',
  aliases: ['p', 'latencia'],
  description: 'Muestra una mínima información del estado del bot.',
  async execute(m, { bot, utils }) {
    const start = performance.now();
    await m.react('🕓');
    const latency = (performance.now() - start).toFixed(2);
    const uptime = utils.formatUptime(bot.stats.uptimeMs);
    const mem = process.memoryUsage();
    const ram = (mem.rss / 1024 / 1024).toFixed(1);
    const heap = (mem.heapUsed / 1024 / 1024).toFixed(1);
    const text = `*${latency} ms*
> • *Actividad:* ${uptime}
> • *RAM:* ${ram} MB
> • *Heap:* ${heap} MB`;
    await m.reply(text);
  },
};
