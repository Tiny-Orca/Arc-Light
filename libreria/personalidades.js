/* Hola, Dejare esto para las proximas personalidades por si me olvido.
greetings: {
  madrugada: 'ðŸŒ‡ Disfruta la buena vista, Por cierto Â¿Porque tan temprano?',
  manana: 'ðŸŒ… Hola buenos dÃ­as',
  tarde: 'ðŸŒ Hasta ahora, Como va tu dÃ­a?',
  noche: 'ðŸŒŒ Este dÃ­a debe ser muy cansado, Ve a descansar.',
}, */

import { readFile } from 'fs/promises';
import '../config.js';

const personalities = {
  default: {
    get name() { return globalThis.botName; },
    menu: {
      get image() { return globalThis.img; },
    },
  },
  marin: {
    name: 'Marin Kitagawa',
    menu: {
      title: 'áŽ·á—á’áŽ¥á á¦áŽ¥á–á—áŽ¶á—á‡á—',
      divider: 'â€¢â€”â€”â€”â€”â€”â€”â€¢Â°â€¢âœ¿â€¢Â°â€¢â€”â€”â€”â€”â€”â€”â€¢',
      quote: 'Tienes que decir lo que sientes de verdad por tu propio bien.',
      image: new URL('./personalidades/marin.jpg', import.meta.url),
      labels: {
        commands: 'ã€Œ ðŸŒ ã€*Comandos*',
        version: 'ã€Œ ðŸ¤³ ã€*ActualizaciÃ³n*',
        users: 'ã€Œ ðŸ‘©â€â¤ï¸â€ðŸ’‹â€ðŸ‘© ã€*Usuarios*',
      },
      report: '> âœŽ Si deseas crear un reporte, ejecute el comando "report" o "reporte" y la organizaciÃ³n le atenderÃ¡.',
    },
    emojis: { 'ðŸ•“': 'ðŸŒ¸', 'âœ…': 'ðŸ’–', 'âŒ': 'ðŸ’”', 'ðŸŒ³': 'âœ¿', 'ðŸ™': 'ðŸŽ€' },
    commands: {
      adapter: { emojis: { 'âœ…': 'ðŸŒ¸' } },
      menu: { emojis: { 'ðŸ•“': 'ðŸ“–' } },
      ping: { emojis: { 'ðŸ•“': 'âš¡' } },
      play: { emojis: { 'ðŸ•“': 'ðŸŽ§', 'ðŸ™': 'ðŸŽµ' } },
      play2: { emojis: { 'ðŸ•“': 'ðŸŽ¬', 'ðŸ™': 'ðŸŽžï¸' } },
      tema: { emojis: { 'ðŸ•“': 'ðŸŽ¨' } },
      s: { emojis: { 'ðŸ•“': 'ðŸŽ€', 'âœ¨': 'ðŸ’«' } },
      canvas: { emojis: { 'ðŸ•“': 'ðŸ–Œï¸' } },
      pull: { emojis: { 'ðŸ•“': 'ðŸ“¦' } },
    },
  },
};

export const personalityIds = Object.keys(personalities);

export function resolvePersonality(id, command) {
  const key = Object.hasOwn(personalities, id) ? id : 'default';
  const personality = personalities[key];
  const settings = Object.hasOwn(personality.commands ?? {}, command)
    ? personality.commands[command]
    : {};
  const emojis = { ...personality.emojis, ...settings.emojis };

  return {
    id: key,
    name: personality.name,
    menu: personality.menu,
    settings,
    emoji: original => Object.hasOwn(emojis, original) ? emojis[original] : original,
  };
}

export async function personalityImage(source) {
  if (source instanceof URL && source.protocol === 'file:') return readFile(source);
  if (Buffer.isBuffer(source)) return source;
  return source ? { url: String(source) } : null;
}
