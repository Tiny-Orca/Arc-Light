import { readFileSync } from 'node:fs';
import config from '../../config.js';
import { personalityImage } from '../../libreria/personalidades.js';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

export default {
  name: 'menu',
  aliases: ['help', 'menu'],
  description: 'Muestra la lista de comandos',
  async execute(m, { prefix, handler, personality }) {
    await m.react('🕓');
    const sections = Array.from(handler.categories, ([category, commands]) => {
      const title = category.charAt(0).toUpperCase() + category.slice(1);
      const list = commands.map(command => `> ◦ ${prefix}${command.name}`).join('\n');
      return `> *${title}*\n${list}`;
    }).join('\n\n');

    const { name, menu } = personality;
    const commandCount = handler.commands.length;
    const groupSize = m.groupMetadata?.size ?? m.groupMetadata?.participants?.length ?? '—';
    const header = menu.labels
      ? [
        menu.divider,
        menu.title || name,
        menu.quote && `> _"${menu.quote}"_`,
        [
          `${menu.labels.commands} : ${commandCount}`,
          `${menu.labels.version} : ${version}`,
          `${menu.labels.users} : ${groupSize}`,
        ].join('\n'),
      ].filter(Boolean).join('\n\n')
      : `Hola @${m.senderNumber}, mi nombre es *${name}*\n🐳 *Prefijos:* ${config.prefixes.join(' ')}\n🦀 *Comandos:* ${commandCount}`;
    const hasReport = handler.commands.some(command =>
      [command.name, ...(command.aliases || [])].some(alias => ['report', 'reporte'].includes(alias.toLowerCase())),
    );
    const text = [header, sections, hasReport && menu.report].filter(Boolean).join('\n\n');
    const mentions = [m.sender];
    try {
      const image = await personalityImage(menu.image);
      if (image) return await m.reply({ image, caption: text, mentions });
    } catch (error) {
      console.warn('[Menu] No se pudo enviar la imagen:', error.message);
    }
    return m.reply({ text, mentions });
  },
};
