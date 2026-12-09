import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const BACKGROUND = 'https://u.pone.rs/vmsohlbi.jpg'
const FAMILY = 'TulisTangan'
const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/indieflower/IndieFlower-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/indieflower/IndieFlower-Regular.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/patrickhand/PatrickHand-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/patrickhand/PatrickHand-Regular.ttf'
]

const REF_W = 735
const SCALE = 2
const MAX_CHARS = 5000
const MAX_PAGES = 5
const FONT_SIZE = 22
const SPACING = 0.4
const LINES = 29
const FIRST_LINE = 165.5
const LAST_LINE = 980.5
const LEFT = 78
const RIGHT = 692
const BASELINE_UP = 6
const PENS = { biru: '#1b2a6b', hitam: '#17171a', merah: '#b3141c' }

const active = new Set()
const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

let bgImg = null
async function loadBackground() {
    if (bgImg) return bgImg
    const res = await fetch(BACKGROUND, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) throw new Error('No se pudo obtener la imagen de la página.')
    bgImg = await loadImage(Buffer.from(await res.arrayBuffer()))
    return bgImg
}

let fontReady = null
function loadFont() {
    if (!fontReady) {
        fontReady = (async () => {
            for (const url of FONT_URLS) {
                try {
                    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
                    if (!res.ok) continue
                    const buf = Buffer.from(await res.arrayBuffer())
                    if (GlobalFonts.register(buf, FAMILY)) return true
                } catch {}
            }
            throw new Error('No se pudo cargar la fuente manuscrita.')
        })().catch(e => {
            fontReady = null
            throw e
        })
    }
    return fontReady
}

const advCache = new Map()
const adv = (ctx, ch) => {
    let v = advCache.get(ch)
    if (v === undefined) {
        v = ctx.measureText(ch).width + SPACING
        advCache.set(ch, v)
    }
    return v
}
const widthOf = (ctx, s) => {
    let w = 0
    for (const ch of s) w += adv(ctx, ch)
    return w
}

function layout(ctx, text, maxW) {
    const rows = []
    const paras = text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n')
    for (const para of paras) {
        if (!para.trim()) {
            rows.push('')
            continue
        }
        let line = ''
        for (const word of para.split(/ +/).filter(Boolean)) {
            let w = word
            while (widthOf(ctx, w) > maxW && w.length > 1) {
                let cut = w.length - 1
                while (cut > 1 && widthOf(ctx, w.slice(0, cut)) > maxW) cut--
                if (line) {
                    rows.push(line)
                    line = ''
                }
                rows.push(w.slice(0, cut))
                w = w.slice(cut)
            }
            const test = line ? `${line} ${w}` : w
            if (widthOf(ctx, test) <= maxW) line = test
            else {
                rows.push(line)
                line = w
            }
        }
        if (line) rows.push(line)
    }
    return rows
}

function drawRow(ctx, row, x, base) {
    const drift = (Math.random() - 0.5) * 1.6
    const slope = (Math.random() - 0.5) * 0.012
    let cx = x
    for (const ch of row) {
        const a = adv(ctx, ch)
        if (ch !== ' ') {
            const s = 0.95 + Math.random() * 0.1
            ctx.save()
            ctx.translate(cx, base + drift + (cx - x) * slope + (Math.random() - 0.5) * 1.6)
            ctx.rotate((Math.random() - 0.5) * 0.07)
            ctx.scale(s, s)
            ctx.globalAlpha = 0.86 + Math.random() * 0.1
            ctx.fillText(ch, 0, 0)
            ctx.restore()
        }
        cx += a
    }
}

const lineY = i => FIRST_LINE + (i * (LAST_LINE - FIRST_LINE)) / (LINES - 1)

function fmtDate(date) {
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    }).format(date)
}

function renderPage(tpl, rows, pageNo, dateText, ink) {
    const k = tpl.width / REF_W
    const canvas = createCanvas(tpl.width * SCALE, tpl.height * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(tpl, 0, 0, tpl.width, tpl.height)
    ctx.scale(k, k)
    ctx.font = `${FONT_SIZE}px '${FAMILY}'`
    ctx.fillStyle = ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    drawRow(ctx, String(pageNo), 58, 121)
    drawRow(ctx, dateText, 532, 121)
    rows.forEach((row, i) => {
        if (row) drawRow(ctx, row, LEFT, lineY(i) - BASELINE_UP)
    })
    return canvas.encode('png')
}

async function render(text, ink) {
    const [tpl] = await Promise.all([loadBackground(), loadFont()])
    const measure = createCanvas(10, 10).getContext('2d')
    measure.font = `${FONT_SIZE}px '${FAMILY}'`
    const rows = layout(measure, text, RIGHT - LEFT)
    while (rows.length && !rows[rows.length - 1]) rows.pop()
    const pages = []
    for (let i = 0; i < rows.length; i += LINES) pages.push(rows.slice(i, i + LINES))
    if (!pages.length) throw new Error('El texto está vacío.')
    if (pages.length > MAX_PAGES) throw new Error(`El texto supera las ${MAX_PAGES} páginas.`)
    const dateText = fmtDate(new Date())
    const out = []
    for (let i = 0; i < pages.length; i++) out.push(await renderPage(tpl, pages[i], i + 1, dateText, ink))
    return out
}

const handler = async (m, { bot: arcBot, prefix: arcPrefix = '.', command: arcCommand, text: arcText, args: arcArgs = [] }) => {
    const actualBody = String(m.body || '');
    const actualPrefix = arcPrefix || '.';
    const invoked = actualBody.startsWith(actualPrefix) ? actualBody.slice(actualPrefix.length).trimStart().split(/\s+/, 1)[0].toLowerCase() : '';
    const rawInput = actualBody.startsWith(actualPrefix) && invoked ? actualBody.slice(actualPrefix.length).trimStart().slice(invoked.length).trim() : (arcText ?? arcArgs.join(' '));
    const transport = {
        sendMessage: (chat, payload, options) => payload.react ? m.react(payload.react.text) : arcBot.send(chat, payload, options)
    };
    const { sock, conn, usedPrefix, command, text, args } = { sock: transport, conn: transport, usedPrefix: actualPrefix, command: invoked || arcCommand, text: rawInput, args: arcArgs, reply: m.reply };
    const bot = sock || conn
    const chat = m.chat || m.raw?.key?.remoteJid
    const say = t => bot.sendMessage(chat, { text: t }, { quoted: m.raw })
    const key = keyOf(m)

    if (active.has(key)) {
        await react(bot, chat, m.raw?.key, '⏳')
        return say('⏳ Todavía hay una solicitud en proceso.')
    }

    let raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    let pen = 'biru'
    const token = raw.split(/\s/)[0].toLowerCase()
    const first = ({ blue: 'biru', black: 'hitam', red: 'merah' })[token] || token
    if (PENS[first]) {
        pen = first
        raw = raw.slice(token.length).trim()
    }
    if (!raw) raw = String(m.quoted?.body || m.quoted?.msg?.text || m.quoted?.msg?.conversation || '').trim()
    const p = `${usedPrefix || '.'}${command || 'notebook'}`

    if (!raw) return say(`Uso: ${p} [color] texto\nColores: blue (azul, predeterminado), black (negro), red (rojo). También puedes responder a un texto.`)
    if (raw.length > MAX_CHARS) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El texto admite hasta ${MAX_CHARS} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const images = await render(raw, PENS[pen])
        for (const image of images) await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[NULIS2]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "notebook",
    aliases: [],
    description: "Genera texto manuscrito en páginas de cuaderno.",
    category: "maker",
    execute: handler
};
