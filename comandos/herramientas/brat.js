import sharp from 'sharp';

const SIZE = 300;
const PADDING = 12;
const FONT = 'Arial Narrow, Liberation Sans Narrow, Sans Bold';
const REF = 100;

const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const word = (text, size) => sharp({
  text: { text: escape(text), font: `${FONT} ${size}`, rgba: true, dpi: 72 },
}).png().toBuffer({ resolveWithObject: true });

async function measure(words) {
  const sizes = new Map();
  for (const w of new Set(words)) {
    const { info } = await word(w, REF);
    sizes.set(w, { width: info.width / REF, height: info.height / REF });
  }
  return sizes;
}

function layout(words, sizes) {
  const maxWidth = SIZE - PADDING * 2;
  const space = 0.22;
  for (let fs = 200; fs >= 12; fs -= 4) {
    const w = t => sizes.get(t).width * fs;
    const lines = [];
    let line = [words[0]];
    for (const t of words.slice(1)) {
      const width = line.reduce((a, x) => a + w(x), 0) + space * fs * line.length + w(t);
      if (width < maxWidth) line.push(t);
      else { lines.push(line); line = [t]; }
    }
    lines.push(line);
    const lh = fs * 0.95;
    const widest = Math.max(...lines.map(l => l.reduce((a, x) => a + w(x), 0)));
    if (lines.length * lh < SIZE - PADDING * 2 && widest < maxWidth) return { fs, lines, lh };
  }
  const fs = 12;
  return { fs, lines: [words], lh: fs * 0.95 };
}

async function renderBrat(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const sizes = await measure(words);
  const { fs, lines, lh } = layout(words, sizes);
  const maxWidth = SIZE - PADDING * 2;
  const top = (SIZE - lines.length * lh) / 2;
  const layers = [];
  for (const [row, line] of lines.entries()) {
    const widths = line.map(t => sizes.get(t).width * fs);
    const gap = line.length > 1 ? (maxWidth - widths.reduce((a, b) => a + b, 0)) / (line.length - 1) : 0;
    let x = PADDING;
    for (const [i, t] of line.entries()) {
      const { data, info } = await word(t, fs);
      layers.push({
        input: data,
        left: Math.max(0, Math.round(x)),
        top: Math.max(0, Math.round(top + row * lh - (info.height - lh) / 2)),
      });
      x += widths[i] + gap;
    }
  }
  const page = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: '#ffffff' } })
    .composite(layers).png().toBuffer();
  return sharp(page).blur(1.6).jpeg({ quality: 10, chromaSubsampling: '4:2:0' }).toBuffer();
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
  
