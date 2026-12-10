/* Hola, Dejare esto para las proximas personalidades por si me olvido.
greetings: {
  madrugada: '🌇 Disfruta la buena vista, Por cierto ¿Porque tan temprano?',
  manana: '🌅 Hola buenos días',
  tarde: '🌁 Hasta ahora, Como va tu día?',
  noche: '🌌 Este día debe ser muy cansado, Ve a descansar.',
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
      title: 'ᎷᏗᏒᎥᏁ ᏦᎥᏖᏗᎶᏗᏇᏗ',
      divider: '•——————•°•✿•°•——————•',
      quote: 'Tienes que decir lo que sientes de verdad por tu propio bien.',
      image: new URL('./personalidades/marin.jpg', import.meta.url),
      labels: {
        commands: '「 🌁 」*Comandos*',
        version: '「 🤳 」*Actualización*',
        users: '「 👩‍❤️‍💋‍👩 」*Usuarios*',
      },
      report: '> ✎ Si deseas crear un reporte, ejecute el comando "report" o "reporte" y la organización le atenderá.',
    },
    emojis: { '🕓': '🌸', '✅': '💖', '❌': '💔', '🌳': '✿', '🍙': '🎀' },
    commands: {
      adapter: { emojis: { '✅': '🌸' } },
      menu: { emojis: { '🕓': '📖' } },
      ping: { emojis: { '🕓': '⚡' } },
      play: { emojis: { '🕓': '🎧', '🍙': '🎵' } },
      play2: { emojis: { '🕓': '🎬', '🍙': '🎞️' } },
      ppt: { emojis: { '🍙': '✂️', '✅': '🌸' } },
      tresenraya: { emojis: { '🍙': '❌', '✅': '🌸' } },
      work: { emojis: { '🍙': '🧰' } },
      crime: { emojis: { '🍙': '💸' } },
      balance: { emojis: { '🍙': '💳' } },
      daily: { emojis: { '🍙': '📅' } },
      tema: { emojis: { '🕓': '🎨' } },
      s: { emojis: { '🕓': '🎀' } },
      canvas: { emojis: { '🕓': '🖌️' } },
      pull: { emojis: { '🕓': '📦' } },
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
