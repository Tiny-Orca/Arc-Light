import config from '../../config.js';

export default {
  name: 'menu',
  aliases: ['help', 'menu'],
  description: 'Muestra la lista de comandos',
  async execute(m, { prefix, handler }) {
    await m.react('🕓');
    let sections = '';
    for (const [category, cmds] of handler.categories) {
      const title = category.charAt(0).toUpperCase() + category.slice(1);
      const list = cmds.map(c => `> ◦ ${prefix}${c.name}`).join('\n');
      sections += `\n> *${title}*\n${list}\n`;
    }
    const text = `Hola @${m.senderNumber}, mi nombre es *${config.botName}*
🐳 *Prefijos:* ${config.prefixes.join(' ')}
🦀 *Comandos:* ${handler.commands.length}
${sections.trimEnd()}`;
    const media = Buffer.isBuffer(config.img) ? config.img : { url: config.img };
    const payload = config.img
      ? { image: media, caption: text, mentions: [m.sender] }
      : { text, mentions: [m.sender] };
    await m.reply(payload);
  },
};
