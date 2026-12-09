import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const W = 720
const H = 1280
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_CHARS = 2000
const PAD = 45
const TEXT_W = W - PAD * 2
const PHOTO_Y = 121
const PHOTO_H = 332
const BOTTOM = 1200
const REG = 'QuoteReg'
const BOLD = 'QuoteBold'
const BODY_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/gowunbatang/GowunBatang-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/gowunbatang/GowunBatang-Regular.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/nanummyeongjo/NanumMyeongjo-Regular.ttf'
]
const TITLE_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/nanummyeongjo/NanumMyeongjo-Bold.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/nanummyeongjo/NanumMyeongjo-Bold.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/gowunbatang/GowunBatang-Bold.ttf'
]
const BODY_SP = 0.03

const active = new Set()
const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

async function grab(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) })
    if (!res.ok) throw new Error('font')
    return Buffer.from(await res.arrayBuffer())
}

async function loadFamily(urls, name) {
    for (const url of urls) {
        try {
            if (GlobalFonts.register(await grab(url), name)) return true
        } catch {}
    }
    throw new Error('No se pudo cargar la fuente.')
}

let fontReady = null
function loadFonts() {
    if (!fontReady) {
        fontReady = Promise.all([loadFamily(BODY_URLS, REG), loadFamily(TITLE_URLS, BOLD)]).catch(e => {
            fontReady = null
            throw e
        })
    }
    return fontReady
}

const spacedWidth = (ctx, s, sp) => {
    if (!sp) return ctx.measureText(s).width
    let w = 0
    for (const ch of s) w += ctx.measureText(ch).width + sp
    return w
}

const drawSpaced = (ctx, s, x, y, sp) => {
    if (!sp) {
        ctx.fillText(s, x, y)
        return
    }
    let cx = x
    for (const ch of s) {
        ctx.fillText(ch, cx, y)
        cx += ctx.measureText(ch).width + sp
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

function coverRect(ctx, img, x, y, w, h) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    const k = Math.max(w / img.width, h / img.height)
    const dw = img.width * k
    const dh = img.height * k
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
    ctx.restore()
}

function wrapWords(ctx, text, maxW, sp = 0) {
    const rows = []
    const m = str => spacedWidth(ctx, str, sp)
    const space = m(' ')
    for (const para of text.replace(/\r/g, '').replace(/\t/g, ' ').split('\n')) {
        const words = para.split(/ +/).filter(Boolean)
        if (!words.length) {
            rows.push({ words: [], last: true })
            continue
        }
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

function wrapPlain(ctx, text, maxW) {
    return wrapWords(ctx, text.replace(/\n/g, ' '), maxW).map(r => r.words.join(' '))
}

function drawJustified(ctx, row, x, y, maxW, sp) {
    const { words, last } = row
    if (!words.length) return
    if (last || words.length === 1) {
        drawSpaced(ctx, words.join(' '), x, y, sp)
        return
    }
    const total = words.reduce((t, w) => t + spacedWidth(ctx, w, sp), 0)
    const gap = (maxW - total) / (words.length - 1)
    let cx = x
    for (const w of words) {
        drawSpaced(ctx, w, cx, y, sp)
        cx += spacedWidth(ctx, w, sp) + gap
    }
}

async function render({ photo, title, body, from }) {
    await loadFonts()
    const img = await loadImage(photo)
    if (!img.width || !img.height || img.width * img.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)
    coverRect(ctx, img, PAD, PHOTO_Y, TEXT_W, PHOTO_H)

    let tSize = 52
    let tLines
    for (const size of [52, 46, 40, 34]) {
        tSize = size
        ctx.font = `700 ${size}px '${BOLD}'`
        tLines = wrapPlain(ctx, title, TEXT_W)
        if (tLines.length <= 1) break
    }
    tLines = tLines.slice(0, 2)
    const tLead = tSize * 1.15
    const titleTop = PHOTO_Y + PHOTO_H + 20
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = '#111111'
    tLines.forEach((l, i) => ctx.fillText(l, PAD, titleTop + tSize * 0.95 + i * tLead))
    const bodyStart = titleTop + tSize * 0.95 + (tLines.length - 1) * tLead + 58

    let size = 22
    let rows
    let lead
    for (; size > 13; size -= 1) {
        ctx.font = `400 ${size}px '${REG}'`
        rows = wrapWords(ctx, body, TEXT_W, size * BODY_SP)
        lead = size * 1.75
        const end = bodyStart + (rows.length - 1) * lead + (from ? size * 2.5 : 0)
        if (end <= BOTTOM) break
    }
    ctx.font = `400 ${size}px '${REG}'`
    rows = wrapWords(ctx, body, TEXT_W, size * BODY_SP)
    lead = size * 1.75
    let y = bodyStart + (rows.length - 1) * lead + (from ? size * 2.5 : 0)
    if (y > BOTTOM) throw new Error('El texto es demasiado largo.')

    ctx.fillStyle = '#333333'
    y = bodyStart
    for (const row of rows) {
        drawJustified(ctx, row, PAD, y, TEXT_W, size * BODY_SP)
        y += lead
    }
    if (from) drawSpaced(ctx, `\u201CTersampaikan Oleh ${from}\u201D`, PAD, y + size * 0.75, size * BODY_SP)

    return canvas.encode('png')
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

    const raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    const p = `${usedPrefix || '.'}${command || 'photoquote'}`
    const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null
    const usage = `Envía o responde a una foto.\nUso: ${p} título|texto|autor\nEl autor es opcional.`

    if (!source) return say(usage)

    const parts = raw.split('|').map(s => s.trim())
    const [title, body, from = ''] = parts
    if (!title || !body) return say(usage)
    if (raw.length > MAX_CHARS) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El texto admite hasta ${MAX_CHARS} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = await getPhoto(bot, source)
        const image = await render({ photo, title, body, from })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[QUOTEFOTO]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "photoquote",
    aliases: [],
    description: "Genera una cita sobre una fotografía.",
    category: "maker",
    execute: handler
};
