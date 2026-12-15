
import { readFileSync } from 'fs';
import { personalityImage } from '../../libreria/personalidades.js';
import { getMenuClock } from '../../libreria/menu-horario.js';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const database = ['SQLite', process.versions.sqlite].filter(Boolean).join(' ');
const divider = '•——————•°•✿•°•——————•';
const defaultTitle = '█▓▒­░⡷⠂ᴀʀᴄ ʟɪɢʜᴛ⠐⢾░▒▓█';
const footer = 'Tiny Orca, Our Owner ୧ ‧₊˚ 🍓 ⋅ ☆';
const memberUrl = 'https://chat.whatsapp.com/DxcssI6424qHBr0jOoS3Zb';
const repoUrl = 'https://github.com/Tiny-Orca/Arc-Light';
const categoryLabel = '𝘊𝘢𝘵𝘦𝘨𝘰𝘳𝘪𝘢𝘴';

const titleCase = value => value.charAt(0).toUpperCase() + value.slice(1);
const categoryId = (prefix, category) => `${prefix}menu categoria ${encodeURIComponent(category)}`;
const count = n => `Contiene ${n} ${n === 1 ? 'comando' : 'comandos'}`;

const categorySections = (categories, prefix) => [{
  title: 'Categorías disponibles',
  rows: [...categories].map(([category, commands]) => ({
    id: categoryId(prefix, category),
    title: titleCase(category),
    description: count(commands.length),
  })),
}];

const categoryFallback = (categories, prefix) => [...categories]
  .map(([category, commands]) => `> *${titleCase(category)}* (${commands.length})\n> ${categoryId(prefix, category)}`)
  .join('\n\n');

export default {
  name: 'menu',
  aliases: ['help', 'menu'],
  description: 'Muestra el menú interactivo y los comandos por categoría',

  async execute(m, { prefix, handler, personality, bot, utils, args = [] }) {
    await m.react('🕓');

    const { menu, name, id } = personality;
    const { categories } = handler;
    const { sock } = bot;
    const heading = menu.title || (id === 'default' ? defaultTitle : name);
    const separator = menu.divider || divider;
    const selection = args[0]?.toLowerCase();
    const sections = categorySections(categories, prefix);
    const fallback = () => categoryFallback(categories, prefix);
    const send = content => sock.sendMessage(m.chat, content, { quoted: m.raw });

    if (selection === 'categoria') {
      let category;
      try { category = decodeURIComponent(args.slice(1).join(' ')); }
      catch { category = ''; }

      const commands = categories.get(category);
      if (!commands) {
        return m.reply(`> ${personality.emoji('🌳')} Categoría no disponible. Usa *${prefix}menu*.`);
      }

      const hasReport = handler.commands.some(({ name, aliases = [] }) =>
        [name, ...aliases].some(alias => ['report', 'reporte'].includes(alias.toLowerCase()))
      );

      return m.reply([
        separator,
        `_*${heading}*_`,
        `*${titleCase(category)}*`,
        `> ${count(commands.length)}`,
        commands.map(({ name }) => `> ◦ ${prefix}${name}`).join('\n'),
        hasReport && menu.report,
      ].filter(Boolean).join('\n\n'));
    }

    if (selection === 'categorias') {
      if (!categories.size) return m.reply('No hay categorías disponibles.');

      try {
        return await send({
          list: {
            body: 'Selecciona la categoría que deseas consultar.',
            buttonText: categoryLabel,
            sections,
          },
        });
      } catch (error) {
        console.warn('[Menu]', error.message);
        return m.reply(fallback());
      }
    }

    const clock = getMenuClock(m, personality);
    const { jid: senderMention, tag: senderTag } = utils.mentionOf(
      m.senderLid || m.sender,
      m.groupMetadata?.participants || [],
    );

    const mentions = [senderMention || m.sender];
    const text = [
      separator,
      `   _*${heading}*_`,
      `> *${clock.greeting}* ${senderTag || `@${m.senderNumber}`} ⋆ ☄.`,
      [
        `✎ *Versión* : ${version}`,
        `✎ *Database* : ${database}`,
        '✎ *Librería* : Baileys',
        `✎ *Origen del número* : ${clock.country}`,
        `✎ *Hora ${clock.source}* : ${clock.time}`,
      ].join('\n'),
      menu.quote && `> _"${menu.quote}"_`,
      '_*ᯓ★ Si encuentras un fallo o algo similar, contacta con los creadores.*_',
    ].filter(Boolean).join('\n\n');

    const buttons = [
      { type: 'cta_url', text: '𝘎𝘳𝘶𝘱𝘰', url: memberUrl },
      { type: 'cta_url', text: '𝘙𝘦𝘱𝘰𝘴𝘪𝘵𝘰𝘳𝘪𝘰', url: repoUrl },
    ];

    if (categories.size) {
      buttons.push({ type: 'single_select', title: categoryLabel, sections });
    }

    const interactive = image => send({
      interactive: {
        ...(image ? { header: { image } } : {}),
        body: text,
        footer,
        nativeFlow: { buttons },
      },
      mentions,
    });

    try {
      const image = await personalityImage(menu.image);
      if (image) return await interactive(image);
    } catch (error) {
      console.warn('[Menu]', error.message);
    }

    try {
      return await interactive();
    } catch (error) {
      console.warn('[Menu]', error.message);
      return m.reply({
        text: [
          text,
          footer,
          `𝘝𝘰𝘭𝘷𝘦𝘳𝘵𝘦 𝘔𝘪𝘦𝘮𝘣𝘳𝘰\n${memberUrl}`,
          `𝘙𝘦𝘱𝘰𝘴𝘪𝘵𝘰𝘳𝘪𝘰 / 𝘊𝘰𝘥𝘪𝘨𝘰\n${repoUrl}`,
          `*${categoryLabel}*\n${fallback()}`,
        ].join('\n\n'),
        mentions,
      });
    }
  },
};
