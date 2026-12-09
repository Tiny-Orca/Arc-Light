import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const W = 736
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_CHARS = 2500
const MAX_LINES = 120
const MAX_REACT = 3
const TZ = 'Asia/Jakarta'
const FAMILY = 'IgSans'
const STACK = `"${FAMILY}", "${FAMILY}JP", "${FAMILY}KR", "${FAMILY}SM", Roboto, "Helvetica Neue", Helvetica, Arial, sans-serif`

const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf'
]
const EMOJI_BASES = [
    'https://cdn.jsdelivr.net/npm/emoji-datasource-google@15.0.1/img/google/64/',
    'https://unpkg.com/emoji-datasource-google@15.0.1/img/google/64/',
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://unpkg.com/emoji-datasource-apple@15.0.1/img/apple/64/'
]

const FALLBACKS = [
    {
        id: 'JP',
        test: /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u9fff\uff00-\uffef]/u,
        urls: [
            'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notosansjp/NotoSansJP%5Bwght%5D.ttf',
            'https://raw.githubusercontent.com/google/fonts/main/ofl/notosansjp/NotoSansJP%5Bwght%5D.ttf'
        ]
    },
    {
        id: 'KR',
        test: /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/u,
        urls: [
            'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notosanskr/NotoSansKR%5Bwght%5D.ttf',
            'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanskr/NotoSansKR%5Bwght%5D.ttf'
        ]
    },
    {
        id: 'SM',
        test: /[\u02b0-\u02ff\u2070-\u209f\u2190-\u2bff]/u,
        urls: [
            'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notosanssymbols2/NotoSansSymbols2-Regular.ttf',
            'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssymbols2/NotoSansSymbols2-Regular.ttf'
        ]
    }
]

const REF = {
    ts: [400, 'Today 10:44 am', 137],
    label: [400, 'Replied to your story', 173],
    body: [400, 'Bro is so beautiful, Handsome, pretty,', 423]
}

const BG = '#000000'
const BUBBLE = '#262626'
const MUTED = '#a8a8a8'
const BAR = '#3d3d3d'
const WHITE = '#ffffff'

const TS_CY = 36
const LABEL_CY = 104
const LABEL_X = 36
const BAR_X = 16
const THUMB_X = 36
const THUMB_Y = 124
const THUMB_W = 177
const THUMB_H = 282
const THUMB_R = 30
const BUB_X = 16
const BUB_GAP = 9
const MAX_BUBBLE = 577
const PAD_X = 24
const PAD_Y = 19
const PILL_H = 48
const PILL_PAD = 13
const PILL_EMOJI = 32
const PILL_GAP = 4
const PILL_X = 10
const PILL_UP = 5
const RING = 3.5
const HEART = '\u2764\uFE0F'

const OFF = /^(off|-|0|no|tidak|mati|hide|none)$/i

const active = new Set()
const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const isEmoji = g =>
    /^[#*0-9]\uFE0F?\u20E3$/u.test(g) ||
    /\p{Regional_Indicator}/u.test(g) ||
    (/\p{Extended_Pictographic}/u.test(g) && g.codePointAt(0) > 0xff)

async function grab(url, ms = 12000) {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
}

async function loadFont() {
    for (const url of FONT_URLS) {
        try {
            const buf = await grab(url, 30000)
            if (buf.length > 50000 && GlobalFonts.register(buf, FAMILY)) return true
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

const fallbackTried = new Set()
async function loadFallbacks(text) {
    await Promise.all(
        FALLBACKS.filter(f => !fallbackTried.has(f.id) && f.test.test(text)).map(async f => {
            fallbackTried.add(f.id)
            for (const url of f.urls) {
                try {
                    const buf = await grab(url, 45000)
                    if (buf.length > 50000 && GlobalFonts.register(buf, FAMILY + f.id)) return
                } catch {}
            }
        })
    )
}

const emojiCache = new Map()
const emojiKeys = g => {
    const cp = Array.from(g, c => c.codePointAt(0).toString(16))
    const bare = cp.filter(c => c !== 'fe0f')
    const keys = [cp.join('-'), bare.join('-')]
    if (!cp.includes('fe0f')) keys.push([bare[0], 'fe0f', ...bare.slice(1)].join('-'))
    return [...new Set(keys)]
}
const loadEmoji = g => {
    if (!emojiCache.has(g)) {
        emojiCache.set(
            g,
            (async () => {
                for (const base of EMOJI_BASES) {
                    for (const k of emojiKeys(g)) {
                        try {
                            return await loadImage(await grab(`${base}${k}.png`, 10000))
                        } catch {}
                    }
                }
                emojiCache.delete(g)
                return null
            })()
        )
    }
    return emojiCache.get(g)
}

function fit(ctx, [weight, sample, target], fallback) {
    ctx.font = `${weight} 100px ${STACK}`
    const v = (100 * target) / ctx.measureText(sample).width
    return Number.isFinite(v) ? Math.min(Math.max(v, 12), 80) : fallback
}

function tokenize(ctx, para, spaceW, emojiW) {
    const out = []
    let buf = ''
    const flush = () => {
        if (buf) out.push({ k: 'w', s: buf, w: ctx.measureText(buf).width })
        buf = ''
    }
    for (const { segment: g } of seg.segment(para)) {
        if (isEmoji(g)) {
            flush()
            out.push({ k: 'e', s: g, w: emojiW })
        } else if (/^\s$/u.test(g)) {
            flush()
            out.push({ k: 's', s: ' ', w: spaceW })
        } else buf += g
    }
    flush()
    return out
}

function wrap(ctx, tokens, maxW) {
    const lines = []
    let cur = []
    let curW = 0
    const push = () => {
        while (cur.length && cur[cur.length - 1].k === 's') curW -= cur.pop().w
        lines.push({ items: cur, w: Math.max(curW, 0) })
        cur = []
        curW = 0
    }
    for (const t of tokens) {
        if (t.k === 's') {
            if (cur.length) {
                cur.push(t)
                curW += t.w
            }
            continue
        }
        if (curW + t.w <= maxW) {
            cur.push(t)
            curW += t.w
            continue
        }
        if (cur.length) push()
        if (t.w <= maxW) {
            cur.push(t)
            curW = t.w
            continue
        }
        let part = ''
        for (const { segment: g } of seg.segment(t.s)) {
            if (part && ctx.measureText(part + g).width > maxW) {
                cur = [{ k: 'w', s: part, w: ctx.measureText(part).width }]
                curW = cur[0].w
                push()
                part = g
            } else part += g
        }
        cur = [{ k: 'w', s: part, w: ctx.measureText(part).width }]
        curW = cur[0].w
    }
    push()
    return lines
}

function layout(ctx, text, fs, emojiW, maxW) {
    ctx.font = `400 ${fs}px ${STACK}`
    const spaceW = ctx.measureText(' ').width
    const out = []
    for (const para of text.replace(/\r/g, '').split('\n')) out.push(...wrap(ctx, tokenize(ctx, para, spaceW, emojiW), maxW))
    return out
}

function ellipsize(ctx, str, fs, maxW) {
    ctx.font = `400 ${fs}px ${STACK}`
    if (ctx.measureText(str).width <= maxW) return str
    const chars = [...seg.segment(str)].map(s => s.segment)
    while (chars.length && ctx.measureText(chars.join('').trimEnd() + '…').width > maxW) chars.pop()
    return chars.join('').trimEnd() + '…'
}

function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
}

function coverDraw(ctx, img, x, y, w, h) {
    const k = Math.max(w / img.width, h / img.height)
    ctx.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k)
}

function put(ctx, str, x, y, fs, color, align = 'left') {
    ctx.font = `400 ${fs}px ${STACK}`
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(str, x, y)
    ctx.textAlign = 'left'
}

function drawEmoji(ctx, img, g, x, y, size) {
    if (img) return ctx.drawImage(img, x, y, size, size)
    ctx.save()
    ctx.fillStyle = WHITE
    ctx.font = `${size * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
    ctx.fillText(g, x, y + size * 0.82)
    ctx.restore()
}

function drawLine(ctx, ln, x0, by, fs, color, emojiW, imgs) {
    let x = x0
    for (const t of ln.items) {
        if (t.k === 'w') put(ctx, t.s, x, by, fs, color)
        else if (t.k === 'e') drawEmoji(ctx, imgs.get(t.s), t.s, x, by - emojiW * 0.8, emojiW)
        x += t.w
    }
}

function nowLabel() {
    const t = new Date()
        .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ })
        .toLowerCase()
        .replace(/\s+/g, ' ')
    return `Today ${t}`
}

function parseInput(raw) {
    const parts = raw.replace(/\r/g, '').split('|').map(p => p.trim())
    const caption = (parts[0] || '').replace(/\\n/g, '\n').trim()
    const rc = parts[1] || ''
    let reacts = [HEART]
    if (OFF.test(rc)) reacts = []
    else if (rc) {
        const found = [...seg.segment(rc)].map(s => s.segment).filter(isEmoji).slice(0, MAX_REACT)
        if (found.length) reacts = found
    }
    const tm = parts[2] || ''
    const when = !tm ? nowLabel() : /^\d{1,2}[:.]\d{2}(\s*[ap]m)?$/i.test(tm) ? `Today ${tm}` : tm
    return { caption, react: reacts, when, label: parts[3] || 'Replied to your story' }
}

async function render({ cfg, photo }) {
    await loadFonts()

    if (cfg.caption.length > MAX_CHARS) throw new Error('El texto es demasiado largo.')

    const pic = await loadImage(photo).catch(() => {
        throw new Error('Foto no válida.')
    })
    if (!pic.width || !pic.height || pic.width * pic.height > 25000000) throw new Error('Dimensiones de la foto no válidas.')

    await loadFallbacks([cfg.caption, cfg.when, cfg.label].join('\n'))

    const probe = createCanvas(8, 8).getContext('2d')
    const fs = {
        ts: fit(probe, REF.ts, 20),
        label: fit(probe, REF.label, 19),
        body: fit(probe, REF.body, 25)
    }
    const LH = Math.round(fs.body * 1.32)
    const EW = fs.body * 1.18

    const paras = cfg.caption.split('\n').length
    const lines = layout(probe, cfg.caption, fs.body, EW, MAX_BUBBLE - PAD_X * 2)
    if (lines.length > MAX_LINES) throw new Error('El texto es demasiado largo.')
    const widest = lines.reduce((a, l) => Math.max(a, l.w), 0)
    const wrapped = lines.length > paras

    const reactN = cfg.react.length
    const pillW = reactN ? PILL_PAD * 2 + reactN * PILL_EMOJI + (reactN - 1) * PILL_GAP : 0
    let bubW = wrapped ? MAX_BUBBLE : Math.ceil(widest) + PAD_X * 2
    bubW = Math.min(Math.max(bubW, reactN ? pillW + PILL_X + 24 : 96), MAX_BUBBLE)

    const bubY = THUMB_Y + THUMB_H + BUB_GAP
    const bubH = lines.length * LH + PAD_Y * 2
    const bubBottom = bubY + bubH
    const pillY = bubBottom - PILL_UP
    const H = Math.ceil(reactN ? pillY + PILL_H + RING + 28 : bubBottom + 36)

    const wanted = new Set(cfg.react)
    for (const l of lines) for (const t of l.items) if (t.k === 'e') wanted.add(t.s)
    const imgs = new Map()
    await Promise.all([...wanted].map(async g => imgs.set(g, await loadEmoji(g))))

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    ctx.fillStyle = BG
    ctx.fillRect(0, 0, W, H)

    const whenText = ellipsize(probe, cfg.when, fs.ts, W - 48)
    put(ctx, whenText, W / 2, TS_CY + fs.ts * 0.36, fs.ts, MUTED, 'center')

    const labelText = ellipsize(probe, cfg.label, fs.label, W - LABEL_X - 24)
    put(ctx, labelText, LABEL_X, LABEL_CY + fs.label * 0.36, fs.label, MUTED)

    ctx.fillStyle = BAR
    roundRect(ctx, BAR_X, THUMB_Y, 3.5, THUMB_H, 1.75)
    ctx.fill()

    ctx.save()
    roundRect(ctx, THUMB_X, THUMB_Y, THUMB_W, THUMB_H, THUMB_R)
    ctx.clip()
    ctx.fillStyle = '#1a1a1a'
    ctx.fillRect(THUMB_X, THUMB_Y, THUMB_W, THUMB_H)
    coverDraw(ctx, pic, THUMB_X, THUMB_Y, THUMB_W, THUMB_H)
    ctx.restore()

    ctx.fillStyle = BUBBLE
    roundRect(ctx, BUB_X, bubY, bubW, bubH, Math.min(38, bubH / 2))
    ctx.fill()

    lines.forEach((ln, i) => {
        const by = bubY + PAD_Y + i * LH + LH / 2 + fs.body * 0.36
        drawLine(ctx, ln, BUB_X + PAD_X, by, fs.body, WHITE, EW, imgs)
    })

    if (reactN) {
        const px = BUB_X + PILL_X
        const ring = PILL_H + RING * 2
        ctx.fillStyle = BG
        roundRect(ctx, px - RING, pillY - RING, pillW + RING * 2, ring, ring / 2)
        ctx.fill()
        ctx.fillStyle = BUBBLE
        roundRect(ctx, px, pillY, pillW, PILL_H, PILL_H / 2)
        ctx.fill()
        cfg.react.forEach((g, i) => {
            const ex = px + PILL_PAD + i * (PILL_EMOJI + PILL_GAP)
            drawEmoji(ctx, imgs.get(g), g, ex, pillY + (PILL_H - PILL_EMOJI) / 2, PILL_EMOJI)
        })
    }

    return canvas.encode('png')
}

function isImage(msg) {
    if (!msg) return false
    const mime = msg.mimetype || msg.msg?.mimetype || ''
    return (
        mime.startsWith('image/') ||
        msg.type === 'imageMessage' ||
        msg.type === 'stickerMessage' ||
        Boolean(msg.message?.imageMessage) ||
        Boolean(msg.message?.stickerMessage)
    )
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
    const raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    const cfg = parseInput(raw)

    const p = `${usedPrefix || '.'}${command || 'igreply'}`
    if (!source || !cfg.caption) {
        return say(
            `Envía o responde a una foto.\nUso: ${p} texto|reacción|hora|etiqueta\nHasta 3 emojis; usa off para desactivarlos. Usa \\n para saltos de línea. Hora y etiqueta opcionales.`
        )
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = await getPhoto(bot, source)
        const image = await render({ cfg, photo })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[IGREPLY]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "igreply",
    aliases: [],
    description: "Genera una respuesta a una historia de Instagram.",
    category: "maker",
    execute: handler
};
