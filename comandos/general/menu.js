import { readFileSync } from 'fs';
import { Button } from 'bugleys';
import { personalityImage } from '../../libreria/personalidades.js';
import { getMenuClock } from '../../libreria/menu-horario.js';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const database = ['SQLite', process.versions.sqlite].filter(Boolean).join(' ');
const divider = 'â€¢â€”â€”â€”â€”â€”â€”â€¢Â°â€¢âœ¿â€¢Â°â€¢â€”â€”â€”â€”â€”â€”â€¢';
const defaultTitle = 'â–ˆâ–“â–’Â­â–‘â¡·â ‚á´€Ê€á´„ ÊŸÉªÉ¢Êœá´›â â¢¾â–‘â–’â–“â–ˆ';
const footer = 'Tiny Orca, Our Owner à­§ â€§â‚ŠËš ðŸ“ â‹… â˜†';
const memberUrl = 'https://chat.whatsapp.com/HT8j3jikO1A0pcJMy6HKXi?s=cl&p=a&iam=2';
const repoUrl = 'https://github.com/Tiny-Orca/Arc-Light';
const categoryLabel = 'ð˜Šð˜¢ð˜µð˜¦ð˜¨ð˜°ð˜³ð˜ªð˜¢ð˜´';
const titleCase = value => value.charAt(0).toUpperCase() + value.slice(1);
const categoryId = (prefix, category) => `${prefix}menu categoria ${encodeURIComponent(category)}`;

function populateCategories(button, categories, prefix) {
  button.addSelection(categoryLabel).makeSection('CategorÃ­as disponibles');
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
  description: 'Muestra el menÃº interactivo y los comandos por categorÃ­a',
  async execute(m, { prefix, handler, personality, bot, args = [] }) {
    await m.react('ðŸ•“');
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
        return m.reply(`> ${personality.emoji('ðŸŒ³')} CategorÃ­a no disponible. Usa *${prefix}menu*.`);
      }
      const list = commands.map(command => `> â—¦ ${prefix}${command.name}`).join('\n');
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
      if (!categories.size) return m.reply('No hay categorÃ­as disponibles.');
      const button = populateCategories(new Button(bot.sock)
        .setBody('Selecciona la categorÃ­a que deseas consultar.'), categories, prefix);
      try { return await button.send(m.chat, { quoted: m.raw }); }
      catch (error) {
        console.warn('[Menu] No se pudo enviar la selecciÃ³n:', error.message);
        return m.reply(categoryFallback(categories, prefix));
      }
    }

    const clock = getMenuClock(m, personality);
    const text = [
      menu.divider || divider,
      `   _*${heading}*_`,
      `> *${clock.greeting}* @${m.senderNumber} â‹† â˜„.`,
      [`âœŽ *VersiÃ³n* : ${version}`, `âœŽ *Database* : ${database}`, 'âœŽ *LibrerÃ­a* : Baileys / Bugleys', `âœŽ *Origen del nÃºmero* : ${clock.country}`, `âœŽ *Hora ${clock.source}* : ${clock.time}`].join('\n'),
      menu.quote && `> _"${menu.quote}"_`,
      '_*á¯“â˜… Si encuentras un fallo o algo similar, *contacta con el creador.*_',
    ].filter(Boolean).join('\n\n');

    const mentions = [m.sender];
    const createButton = () => {
      const button = new Button(bot.sock)
        .setBody(text)
        .setFooter(footer)
        .setContextInfo({ mentionedJid: mentions })
        .setParams({ bottom_sheet: {
          in_thread_buttons_limit: 0,
          list_title: 'Selecciona lo que buscas',
          button_title: 'Click AquÃ­',
        } })
        .addUrl('ð˜ð˜°ð˜­ð˜·ð˜¦ð˜³ð˜µð˜¦ ð˜”ð˜ªð˜¦ð˜®ð˜£ð˜³ð˜°', memberUrl)
        .addUrl('ð˜™ð˜¦ð˜±ð˜°ð˜´ð˜ªð˜µð˜°ð˜³ð˜ªð˜° / ð˜Šð˜°ð˜¥ð˜ªð˜¨ð˜°', repoUrl);
      if (categories.size) populateCategories(button, categories, prefix);
      return button;
    };

    const options = { quoted: m.raw };
    let image;
    try { image = await personalityImage(menu.image); }
    catch (error) { console.warn('[Menu] No se pudo cargar la imagen:', error.message); }
    if (image) {
      try { return await createButton().setMedia({ image }).send(m.chat, options); }
      catch (error) { console.warn('[Menu] No se pudo enviar el menÃº con imagen:', error.message); }
    }
    try { return await createButton().send(m.chat, options); }
    catch (error) {
      console.warn('[Menu] No se pudo enviar el menÃº interactivo:', error.message);
      return m.reply({ text: [text, footer,
        `ð˜ð˜°ð˜­ð˜·ð˜¦ð˜³ð˜µð˜¦ ð˜”ð˜ªð˜¦ð˜®ð˜£ð˜³ð˜°\n${memberUrl}`,
        `ð˜™ð˜¦ð˜±ð˜°ð˜´ð˜ªð˜µð˜°ð˜³ð˜ªð˜° / ð˜Šð˜°ð˜¥ð˜ªð˜¨ð˜°\n${repoUrl}`,
        `*${categoryLabel}*\n${categoryFallback(categories, prefix)}`,
      ].join('\n\n'), mentions });
    }
  },
};
