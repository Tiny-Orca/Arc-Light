import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const OUT_W = 1080
const MAX_H = 2200
const MAX_BYTES = 10 * 1024 * 1024
const MAX_CHARS = 5000
const PAD_X = 38
const PAD_Y = 38
const BASE_SIZE = 34
const MAX_SIZE = 52
const MIN_SIZE = 16
const LEAD = 1.3
const FAMILY = 'StoryMono'
const STACK = `"${FAMILY}", "Courier New", monospace`

const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/apache/specialelite/SpecialElite-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/apache/specialelite/SpecialElite-Regular.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/specialelite/SpecialElite-Regular.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/courierprime/CourierPrime-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/courierprime/CourierPrime-Regular.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/ibmplexmono/IBMPlexMono-Regular.ttf'
]

const BACKGROUNDS = [
    { url: 'https://u.pone.rs/ljbdsuwd.jpg', group: 'biru', style: 'ink' },
    { url: 'https://u.pone.rs/lurfxuwu.jpg', group: 'biru', style: 'ink' },
    { url: 'https://u.pone.rs/wbrckjgj.jpg', group: 'hitam', style: 'red' },
    { url: 'https://u.pone.rs/egibumqi.jpg', group: 'hitam', style: 'red' }
]

const STYLES = {
    ink: { color: '#050608', alpha: 0.93, wash: 0.2 },
    red: { color: '#c8182b', alpha: 1, wash: 0.1, halo: 'rgba(255,255,255,0.92)', haloW: 0.11 },
    light: { color: '#f5f5f5', alpha: 0.95, wash: 0 }
}

const COLORS = {
    merah: '#c8182b',
    red: '#c8182b',
    biru: '#1f4fd8',
    blue: '#1f4fd8',
    hijau: '#13803a',
    green: '#13803a',
    kuning: '#e0a800',
    yellow: '#e0a800',
    oranye: '#e06a00',
    orange: '#e06a00',
    ungu: '#7b2cbf',
    purple: '#7b2cbf',
    pink: '#e0408a',
    putih: '#ffffff',
    white: '#ffffff',
    hitam: '#050608',
    black: '#050608',
    abu: '#5b6068',
    gray: '#5b6068',
    tosca: '#0e9aa7',
    cyan: '#0e9aa7',
    coklat: '#7a4a21',
    brown: '#7a4a21',
    emas: '#b8860b',
    gold: '#b8860b',
    navy: '#0b1f5c'
}

const active = new Set()
const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

async function grab(url, ms = 15000) {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
}

async function loadFont() {
    for (const url of FONT_URLS) {
        try {
            const buf = await grab(url, 30000)
            if (buf.length > 20000 && GlobalFonts.register(buf, FAMILY)) return true
        } catch {}
    }
    throw new Error('No se pudo cargar la fuente.')
}

let fontReady = null
function loadFonts() {
    if (!fontReady) {
        fontReady = loadFont().catch(e => {
            fontReady = null
            throw e
        })
    }
    return fontReady
}

const bgCache = new Map()
async function getBackground(url) {
    if (bgCache.has(url)) return bgCache.get(url)
    try {
        const buf = await grab(url, 20000)
        bgCache.set(url, buf)
        return buf
    } catch {
        throw new Error('No se pudo cargar el fondo.')
    }
}

function isImage(msg) {
    if (!msg) return false
    const mime = msg.mimetype || msg.msg?.mimetype || ''
    return mime.startsWith('image/') || msg.type === 'imageMessage' || Boolean(msg.message?.imageMessage)
}

async function getPhoto(sock, msg) {
    if (Number(msg.msg?.fileLength || 0) > MAX_BYTES) throw new Error('La foto no debe superar 10 MB.')
    let buffer
    if (typeof msg.download === 'function') buffer = await msg.download()
    else if (typeof sock.downloadMediaMessage === 'function') buffer = await sock.downloadMediaMessage(msg)
    else throw new Error('La descarga de imágenes no está disponible.')
    if (!buffer?.length) throw new Error('No se pudo descargar la foto.')
    if (buffer.length > MAX_BYTES) throw new Error('La foto no debe superar 10 MB.')
    return Buffer.from(buffer)
}

function colorOf(token) {
    if (COLORS[token]) return COLORS[token]
    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(token) ? token : null
}

function luma(hex) {
    let h = hex.replace('#', '')
    if (h.length === 3) h = [...h].map(c => c + c).join('')
    const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

function customStyle(base, color) {
    return {
        color,
        alpha: 1,
        wash: base.wash,
        halo: luma(color) > 0.6 ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.9)',
        haloW: 0.1
    }
}

function drawCover(ctx, img, w, h) {
    const k = Math.max(w / img.width, h / img.height)
    ctx.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k)
}

function brightness(canvas) {
    const t = createCanvas(16, 16).getContext('2d')
    t.imageSmoothingQuality = 'high'
    t.drawImage(canvas, 0, 0, 16, 16)
    const d = t.getImageData(0, 0, 16, 16).data
    let l = 0
    for (let i = 0; i < d.length; i += 4) l += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    return l / 256
}

function measurer(ctx) {
    const cache = new Map()
    return s => {
        let w = cache.get(s)
        if (w === undefined) {
            w = ctx.measureText(s).width
            cache.set(s, w)
        }
        return w
    }
}

function wrapWords(ctx, text, maxW) {
    const rows = []
    const m = measurer(ctx)
    const space = m(' ')
    for (const para of text.replace(/\r/g, '').replace(/\t/g, ' ').split('\n')) {
        const words = para.split(/ +/).filter(Boolean)
        if (!words.length) continue
        let line = []
        let lw = 0
        const flush = last => {
            if (line.length) rows.push({ words: line, last })
            line = []
            lw = 0
        }
        for (let word of words) {
            while (m(word) > maxW && word.length > 1) {
                let cut = word.length - 1
                while (cut > 1 && m(word.slice(0, cut)) > maxW) cut--
                flush(false)
                rows.push({ words: [word.slice(0, cut)], last: false })
                word = word.slice(cut)
            }
            const ww = m(word)
            const next = line.length ? lw + space + ww : ww
            if (next <= maxW) {
                line.push(word)
                lw = next
            } else {
                flush(false)
                line.push(word)
                lw = ww
            }
        }
        flush(true)
    }
    return rows
}

function repeatToFill(ctx, text, maxW, cap) {
    const flat = text.replace(/\s*\n+\s*/g, ' ').trim()
    let k = 2
    let rows = []
    for (let i = 0; i < 14; i++) {
        rows = wrapWords(ctx, Array(k).fill(flat).join('  ·  '), maxW)
        if (rows.length >= cap || k >= 40000) break
        k = Math.ceil(k * Math.max(1.2, (cap / Math.max(rows.length, 1)) * 1.05))
    }
    return rows.slice(0, cap)
}

function cutWithEllipsis(ctx, rows, cap, maxW) {
    const out = rows.slice(0, cap)
    const words = [...out[cap - 1].words]
    while (words.length > 1 && ctx.measureText(`${words.join(' ')}…`).width > maxW) words.pop()
    words[words.length - 1] += '…'
    out[cap - 1] = { words, last: true }
    return out
}

function layout(ctx, text, W, H) {
    const maxW = W - PAD_X * 2
    const availH = H - PAD_Y * 2
    const capOf = size => Math.max(1, Math.floor(availH / (size * LEAD)))
    let short = false
    for (let size = MAX_SIZE; size >= MIN_SIZE; size -= 0.5) {
        ctx.font = `${size}px ${STACK}`
        const cap = capOf(size)
        const rows = wrapWords(ctx, text, maxW)
        if (rows.length > cap) continue
        if (size === MAX_SIZE && rows.length < cap * 0.75) {
            short = true
            break
        }
        return { size, maxW, rows }
    }
    if (short) {
        ctx.font = `${BASE_SIZE}px ${STACK}`
        return { size: BASE_SIZE, maxW, rows: repeatToFill(ctx, text, maxW, capOf(BASE_SIZE)) }
    }
    ctx.font = `${MIN_SIZE}px ${STACK}`
    return { size: MIN_SIZE, maxW, rows: cutWithEllipsis(ctx, wrapWords(ctx, text, maxW), capOf(MIN_SIZE), maxW) }
}

function drawRow(ctx, row, x, y, maxW, style, size) {
    const { words, last } = row
    const put = (t, px) => {
        if (style.halo) ctx.strokeText(t, px, y)
        ctx.fillText(t, px, y)
    }
    if (last || words.length === 1) {
        put(words.join(' '), x)
        return
    }
    const total = words.reduce((t, w) => t + ctx.measureText(w).width, 0)
    const gap = (maxW - total) / (words.length - 1)
    let cx = x
    for (const w of words) {
        put(w, cx)
        cx += ctx.measureText(w).width + gap
    }
}

async function render({ text, bg, photo, color }) {
    await loadFonts()
    const img = await loadImage(photo || (await getBackground(bg.url))).catch(() => {
        throw new Error(photo ? 'Foto no válida.' : 'No se pudo cargar el fondo.')
    })
    if (!img.width || !img.height || img.width * img.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')

    const W = OUT_W
    const H = Math.min(MAX_H, Math.round((W * img.height) / img.width))
    const canvas = createCanvas(W, H)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    drawCover(ctx, img, W, H)

    const base = STYLES[photo ? (brightness(canvas) > 0.55 ? 'ink' : 'light') : bg.style]
    const style = color ? customStyle(base, color) : base
    if (style.wash) {
        ctx.fillStyle = `rgba(255,255,255,${style.wash})`
        ctx.fillRect(0, 0, W, H)
    }

    const { size, maxW, rows } = layout(ctx, text, W, H)
    const lead = Math.min((H - PAD_Y * 2) / rows.length, size * LEAD * 1.35)
    ctx.font = `${size}px ${STACK}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = style.color
    ctx.globalAlpha = style.alpha
    if (style.halo) {
        ctx.strokeStyle = style.halo
        ctx.lineWidth = size * style.haloW
        ctx.lineJoin = 'round'
    }
    rows.forEach((row, i) => drawRow(ctx, row, PAD_X, PAD_Y + lead * i + lead / 2 + size * 0.3, maxW, style, size))
    ctx.globalAlpha = 1

    return canvas.encode('jpeg', 93)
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

    const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null
    const strip = v => (v || '').replace(/^\S+\s*/, '')
    let raw = [text, Array.isArray(args) ? args.join(' ') : '', strip(m.body), strip(m.msg?.caption)]
        .map(v => (v || '').trim())
        .find(Boolean) || ''

    let bgToken = ''
    let color = null
    for (let i = 0; i < 2; i++) {
        const token = (raw.split(/\s+/)[0] || '').toLowerCase()
        const t = !bgToken ? ({ blue: 'biru', black: 'hitam' }[token] || token) : token
        if (!bgToken && (/^[1-4]$/.test(t) || t === 'biru' || t === 'hitam')) bgToken = t
        else if (!color && colorOf(t)) color = colorOf(t)
        else break
        raw = raw.slice(token.length).trim()
    }

    let bg
    if (/^[1-4]$/.test(bgToken)) bg = BACKGROUNDS[Number(bgToken) - 1]
    else if (bgToken) {
        const pool = BACKGROUNDS.filter(b => b.group === bgToken)
        bg = pool[Math.floor(Math.random() * pool.length)]
    }
    bg ||= BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)]

    if (!raw && m.quoted && !source) raw = (m.quoted.body || '').trim()

    const p = `${usedPrefix || '.'}${command || 'typequote'}`
    const usage = `Uso: ${p} [1-4/blue/black] [color] texto\nFondo: 1–2 azul, 3–4 negro; aleatorio si se omite. Colores: red, green, yellow, orange, purple, pink, white, gray, cyan, brown, gold, navy o código hex. Indica primero un número para usar blue o black como color del texto. Foto o texto citado opcional.`

    if (!raw) return say(usage)
    if (raw.length > MAX_CHARS) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El texto admite hasta ${MAX_CHARS} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ text: raw, bg, photo, color })
        await bot.sendMessage(chat, { image, mimetype: 'image/jpeg' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[CERITABG]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "typequote",
    aliases: [],
    description: "Genera una cita mecanografiada con foto opcional.",
    category: "maker",
    execute: handler
};
