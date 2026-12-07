import chalk from 'chalk';
import wrapAnsi from 'wrap-ansi';
import { stripVTControlCharacters } from 'util';

const border = chalk.hex('#7C3AED');
const label = chalk.hex('#C4B5FD').bold;
const value = chalk.hex('#EDE9FE');
const muted = chalk.hex('#94A3B8');
const accent = chalk.hex('#A78BFA');
const BAR = border('│');

const clean = v => stripVTControlCharacters(String(v ?? '')).replace(/[\x00-\x09\x0B-\x1F\x7F-\x9F\u200e\u200f]/g, '');
const number = v => Number(v?.toNumber?.() ?? v?.low ?? v) || 0;

const types = {
  conversation: 'Texto',
  extendedTextMessage: 'Texto',
  imageMessage: 'Imagen',
  videoMessage: 'Video',
  stickerMessage: 'Sticker',
  documentMessage: 'Documento',
  documentWithCaptionMessage: 'Documento',
  contactMessage: 'Contacto',
  contactsArrayMessage: 'Contactos',
  interactiveResponseMessage: 'Botón interactivo',
};

function formatBytes(bytes) {
  if (bytes <= 0) return '0 B';
  const i = Math.max(0, Math.min(4, Math.floor(Math.log2(bytes) / 10)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${['B', 'KB', 'MB', 'GB', 'TB'][i]}`;
}

function formatBody(body, mentions = []) {
  const text = clean(body);
  const ids = (mentions || []).map(jid => String(jid).split('@')[0].split(':')[0]);
  const format = (str, depth = 3) => str.replace(/```([\s\S]+?)```|`([^`\n]+)`|([*_~])(.+?)\3|https?:\/\/[^\s<>()]+|@\d+/g, (match, block, code, mark, content) => {
    if (block != null || code != null) return chalk.bgHex('#1E293B')(block ?? code);
    if (mark) return ({ '*': chalk.bold, _: chalk.italic, '~': chalk.strikethrough })[mark](depth ? format(content, depth - 1) : content);
    return match.startsWith('@') ? (ids.includes(match.slice(1)) ? accent(match) : match) : chalk.blue(match);
  });
  return format(text.length > 600 ? `${text.slice(0, 600)}…` : text)
    .split('\n').map(line => line.startsWith('>') ? muted.italic(`┃ ${line.slice(1).trim()}`) : line.replace(/^[-*]\s/, accent('• ')));
}

export function logCommand(m, { bot, prefix, invoked, command, durationMs = 0, error = null } = {}) {
  try {
    const botName = clean(bot?.sock?.user?.name || bot?.sock?.user?.verifiedName || globalThis.botName || 'ArcLight');
    const botNum = bot?.number ? `+${clean(bot.number)}` : 'Desconocido';
    const botRole = bot?.isSubbot ? accent('[ Sub-Bot ]') : chalk.green('[ Principal ]');
    const sender = clean(m.senderNumber ? `+${m.senderNumber}` : m.sender);
    const role = m.isOwner ? chalk.yellow('[ Owner ]') : m.isAdmin ? accent('[ Admin ]') : '';
    const chat = clean(m.isGroup ? m.groupMetadata?.subject || m.chat : m.pushName || sender);
    const cmd = clean(`${prefix || ''}${invoked || command || ''}`);
    const alias = invoked && command && invoked !== command ? muted(` → ${clean(command)}`) : '';
    const status = error ? chalk.red(`✕ ${durationMs}ms`) : chalk.green(`✓ ${durationMs}ms`);
    const time = new Date(number(m.raw?.messageTimestamp) * 1000 || Date.now()).toLocaleString('es-ES', { hour12: false });
    const type = m.type === 'audioMessage' ? m.msg?.ptt ? 'Nota de voz (PTT)' : 'Audio' : types[m.type] || m.type?.replace(/Message$/, '') || 'Desconocido';
    const size = formatBytes(number(m.msg?.fileLength) || Buffer.byteLength(String(m.msg?.vcard || m.body || '')));
    const width = Math.min(32, Math.max(14, (process.stdout.columns || Number(process.env.COLUMNS) || 33) - 1));
    const line = '─'.repeat(width - 1);
    const wrap = (text, key = '') => wrapAnsi(value(text), width - (key ? 8 : 2), { hard: true, trim: false })
      .split('\n').map((part, i) => `${BAR} ${key ? i ? '      ' : `${label(key.padEnd(5))} ` : ''}${part}`).join('\n');
    const row = (key, text) => wrap(text, key);

    const lines = [
      border('╭── ') + accent.bold('ARCLIGHT') + border(` ${'─'.repeat(width - 13)}`),
      row('CMD', `${chalk.bold(cmd)}${alias}  ${status}`),
      row('BOT', `${botName} ${muted(botNum)} ${botRole}`),
      row('USER', `${sender} ${muted(clean(m.pushName || ''))} ${role}`),
      row('CHAT', `${chat} ${accent(m.isGroup ? '[ Grupo ]' : '[ Privado ]')}`),
      row('TIME', time),
      row('TYPE', `${type} ${muted(`· ${size}`)}`),
    ];

    if (m.body) lines.push(border(`├${line}`), ...formatBody(m.body, m.mentionedJid).map(text => wrap(text)));
    if (/document/i.test(m.type)) lines.push(row('FILE', clean(m.msg?.fileName || m.msg?.displayName || 'Documento')));
    if (/audio|video/i.test(m.type)) lines.push(row('DUR', `${number(m.msg?.seconds)}s`));
    if (error) lines.push(row('ERROR', chalk.red(clean(error.message || error))));

    console.log(`\n${lines.join('\n')}\n${border(`╰${line}`)}\n`);
  } catch (err) {
    console.error(chalk.red('[ArcLight Logger]'), err.message);
  }
}

export default logCommand;