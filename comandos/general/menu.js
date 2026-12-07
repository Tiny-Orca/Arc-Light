import { readFileSync } from 'fs';
import { Button } from 'bugleys';
import { personalityImage } from '../../libreria/personalidades.js';
import { getMenuClock } from '../../libreria/menu-horario.js';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const database = ['SQLite', process.versions.sqlite].filter(Boolean).join(' ');
const divider = '•——————•°•✿•°•——————•';
const defaultTitle = '█▓▒­░⡷⠂ᴀʀᴄ ʟɪɢʜᴛ⠐⢾░▒▓█';
const footer = 'Tiny Orca, Our Owner ୧ ‧₊˚ 🍓 ⋅ ☆';
const memberUrl = 'https://chat.whatsapp.com/HT8j3jikO1A0pcJMy6HKXi?s=cl&p=a&iam=2';
const repoUrl = 'https://github.com/Tiny-Orca/Arc-Light';
const categoryLabel = '𝘊𝘢𝘵𝘦𝘨𝘰𝘳𝘪𝘢𝘴';
const titleCase = value => value.charAt(0).toUpperCase() + value.slice(1);
const categoryId = (prefix, category) => `${prefix}menu categoria ${encodeURIComponent(category)}`;

function populateCategories(button, categories, prefix) {
  button.addSelection(categoryLabel).makeSection('Categorías disponibles');
  for (const [category, commands] of categories) {
    button.makeRow('', titleCase(category),
      `Contiene ${commands.length} ${commands.length === 1 ? 'comando' : 'comandos'}`,
      categoryId(prefix, category));
  }
  return button;
}

function categoryFallback(categories, prefix) {
  return [...categories].map(([category, commands]) =>
    `> *${titleCase(category)}* (${commands.length})\n> ${categoryId(prefix, category)}`
  ).join('\n\n');
}

export default {
  name: 'menu',
  aliases: ['help', 'menu'],
  description: 'Muestra el menú interactivo y los comandos por categoría',
  async execute(m, { prefix, handler, personality, bot, utils, args = [] }) {
    await m.react('🕓');
    const { menu, name, id } = personality;
    const categories = handler.categories;
    const heading = menu.title || (id === 'default' ? defaultTitle : name);
    const selection = args[0]?.toLowerCase();

    if (selection === 'categoria') {
      let category;
      try { category = decodeURIComponent(args.slice(1).join(' ')); }
      catch { category = ''; }
      const commands = categories.get(category);
      if (!commands) {
        return m.reply(`> ${personality.emoji('🌳')} Categoría no disponible. Usa *${prefix}menu*.`);
      }
      const list = commands.map(command => `> ◦ ${prefix}${command.name}`).join('\n');
      const hasReport = handler.commands.some(command =>
        [command.name, ...(command.aliases || [])].some(alias => ['report', 'reporte'].includes(alias.toLowerCase())),
      );
      return m.reply([
        menu.divider || divider,
        `_*${heading}*_`,
        `*${titleCase(category)}*`,
        `> Contiene ${commands.length} ${commands.length === 1 ? 'comando' : 'comandos'}`,
        list,
        hasReport && menu.report,
      ].filter(Boolean).join('\n\n'));
    }

    if (selection === 'categorias') {
      if (!categories.size) return m.reply('No hay categorías disponibles.');
      const button = populateCategories(new Button(bot.sock)
        .setBody('Selecciona la categoría que deseas consultar.'), categories, prefix);
      try { return await button.send(m.chat, { quoted: m.raw }); }
      catch (error) {
        console.warn('[Menu] No se pudo enviar la selección:', error.message);
        return m.reply(categoryFallback(categories, prefix));
      }
    }

    const clock = getMenuClock(m, personality);
    const { jid: senderMention, tag: senderTag } = utils.mentionOf(
      m.senderLid || m.sender,
      m.groupMetadata?.participants || [],
    );
    const text = [
      menu.divider || divider,
      `   _*${heading}*_`,
      `> *${clock.greeting}* ${senderTag || `@${m.senderNumber}`} ⋆ ☄.`,
      [`✎ *Versión* : ${version}`, `✎ *Database* : ${database}`, '✎ *Librería* : Baileys / Bugleys', `✎ *Origen del número* : ${clock.country}`, `✎ *Hora ${clock.source}* : ${clock.time}`].join('\n'),
      menu.quote && `> _"${menu.quote}"_`,
      '_*ᯓ★ Si encuentras un fallo o algo similar, contacta con los creadores._',
    ].filter(Boolean).join('\n\n');

    const mentions = [senderMention || m.sender];
    const createButton = () => {
      const button = new Button(bot.sock)
        .setBody(text)
        .setFooter(footer)
        .setContextInfo({ mentionedJid: mentions })
        .setParams({ bottom_sheet: {
          in_thread_buttons_limit: 0,
          list_title: 'Selecciona lo que buscas',
          button_title: 'Click Aquí',
        } })
        .addUrl('𝘝𝘰𝘭𝘷𝘦𝘳𝘵𝘦 𝘔𝘪𝘦𝘮𝘣𝘳𝘰', memberUrl)
        .addUrl('𝘙𝘦𝘱𝘰𝘴𝘪𝘵𝘰𝘳𝘪𝘰 / 𝘊𝘰𝘥𝘪𝘨𝘰', repoUrl);
      if (categories.size) populateCategories(button, categories, prefix);
      return button;
    };

    const options = { quoted: m.raw };
    let image;
    try { image = await personalityImage(menu.image); }
    catch (error) { console.warn('[Menu] No se pudo cargar la imagen:', error.message); }
    if (image) {
      try { return await createButton().setMedia({ image }).send(m.chat, options); }
      catch (error) { console.warn('[Menu] No se pudo enviar el menú con imagen:', error.message); }
    }
    try { return await createButton().send(m.chat, options); }
    catch (error) {
      console.warn('[Menu] No se pudo enviar el menú interactivo:', error.message);
      return m.reply({ text: [text, footer,
        `𝘝𝘰𝘭𝘷𝘦𝘳𝘵𝘦 𝘔𝘪𝘦𝘮𝘣𝘳𝘰\n${memberUrl}`,
        `𝘙𝘦𝘱𝘰𝘴𝘪𝘵𝘰𝘳𝘪𝘰 / 𝘊𝘰𝘥𝘪𝘨𝘰\n${repoUrl}`,
        `*${categoryLabel}*\n${categoryFallback(categories, prefix)}`,
      ].join('\n\n'), mentions });
    }
  },
};
