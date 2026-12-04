import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const CANVAS_SIZE = 300;
const PADDING = 12;
const REF = 100;

const here = path.dirname(fileURLToPath(import.meta.url));
const fontfile = [
  path.join(here, '..', '..', 'libreria', 'ArialNarrow.ttf'),
  path.join(process.cwd(), 'libreria', 'ArialNarrow.ttf'),
].find(p => p && fs.existsSync(p));
const names = fontfile ? ['Arial Narrow', 'ArialNarrow', 'Liberation Sans Narrow'] : ['Arial', 'Liberation Sans'];
const family = names.map(n => `'${n}'`).join(', ');

const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const probe = (text, size) => sharp({
  text: { text: escape(text), font: `${names.join(', ')} Bold ${size}`, ...(fontfile && { fontfile }), rgba: true, dpi: 72 },
}).png().toBuffer({ resolveWithObject: true }).then(r => r.info.width);

async function advances(words) {
  const base = await probe('II', REF);
  const space = (await probe('I I', REF) - base) / REF;
  const widths = new Map();
  for (const w of new Set(words)) widths.set(w, (await probe(`I${w}I`, REF) - base) / REF);
  return { widths, space };
}

function arrange(words, widths, space) {
  const maxWidth = CANVAS_SIZE - PADDING * 2;
  let fontSize = 200;
  let lines = [];
  let lineHeight = 0;
  while (fontSize > 10) {
    const lineWidth = parts => parts.reduce((a, w) => a + widths.get(w) * fontSize, 0) + (parts.length - 1) * space * fontSize;
    lines = [];
    let current = [words[0]];
    for (let i = 1; i < words.length; i++) {
      if (lineWidth([...current, words[i]]) < maxWidth) current.push(words[i]);
      else { lines.push(current); current = [words[i]]; }
    }
    lines.push(current);
    lineHeight = fontSize * 0.95;
    const widest = Math.max(...lines.map(lineWidth));
    if (lines.length * lineHeight < CANVAS_SIZE - PADDING * 2 && widest < maxWidth) break;
    fontSize -= 4;
  }
  return { fontSize, lines, lineHeight };
}

async function renderBrat(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const { widths, space } = await advances(words);
  const { fontSize, lines, lineHeight } = arrange(words, widths, space);
  const maxWidth = CANVAS_SIZE - PADDING * 2;
  let y = (CANVAS_SIZE - lines.length * lineHeight) / 2 + fontSize * 0.75;
  const nodes = [];
  for (const line of lines) {
    const w = line.map(t => widths.get(t) * fontSize);
    const gap = line.length > 1 ? (maxWidth - w.reduce((a, b) => a + b, 0)) / (line.length - 1) : 0;
    let x = PADDING;
    for (const [i, t] of line.entries()) {
      nodes.push(`<text x="${x.toFixed(2)}" y="${y.toFixed(2)}">${escape(t)}</text>`);
      x += w[i] + gap;
    }
    y += lineHeight;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}">
<rect width="100%" height="100%" fill="#ffffff"/>
<g fill="#000000" font-family="${family}" font-weight="bold" font-size="${fontSize}">${nodes.join('')}</g></svg>`;
  return sharp(Buffer.from(svg), { density: 72 }).blur(2).jpeg({ quality: 10, chromaSubsampling: '4:2:0' }).toBuffer();
}

export default {
  name: 'brat',
  aliases: ['bratsticker'],
  description: 'Crea un sticker o imagen estilo Brat con tu texto (baja resolución y desenfoque).',
  async execute(m, { personality, args, prefix }) {
    const asImage = args.some(t => t.toLowerCase() === '-img');
    const text = (args.filter(t => t.toLowerCase() !== '-img').join(' ') || m.quoted?.text || '').trim().slice(0, 200);
    if (!text) {
      return m.reply(`> ${personality.emoji('🌳')} Escribe un texto o responde a un mensaje. Ej: *${prefix}brat hola mundo*. Usa *-img* para recibir imagen.`);
    }
    await m.react('🕓');
    try {
      const jpg = await renderBrat(text);
      if (asImage) {
        await m.reply({ image: jpg });
      } else {
        const webp = await sharp(jpg).resize(512, 512, { kernel: 'cubic' }).webp({ quality: 80 }).toBuffer();
        await m.reply({ sticker: webp });
      }
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> ${personality.emoji('🌳')} Error: ${err.message}`);
    }
  },
};
