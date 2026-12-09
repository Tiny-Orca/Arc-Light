import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const background = 'https://u.pone.rs/ueadjycs.jpg'

const W = 736
const REF_H = 797
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_NAME = 100
const MAX_BIO = 300
const MAX_MEMBERS = 20
const MAX_NAME_LINES = 6
const MAX_BIO_LINES = 10
const FAMILY = 'GrupSans'
const STACK = `"${FAMILY}", "Helvetica Neue", Helvetica, Arial, sans-serif`

const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/inter/Inter%5Bslnt%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bslnt%2Cwght%5D.ttf'
]
const EMOJI_BASES = [
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://unpkg.com/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@14.0.0/img/apple/64/'
]

const REF = {
    title: ['Group info', 147],
    edit: ['Edit', 55],
    name: ['We hate everyone', 415],
    sub: ['4 members', 141],
    label: ['Search', 61],
    bio: ['Bhad mai jaye clg aur log', 311]
}

const HEADER_Y = 30
const AV_TOP = 130
const AV_D = 224
const NAME_GAP = 51
const NAME_LH = 56
const NAME_MAXW = 640
const SUB_GAP = 56
const BTN_GAP_TOP = 56
const BTN_X0 = 30
const BTN_ALL_W = 676
const BTN_GAP = 15.4
const BTN_H = 137
const BTN_R = 24
const ICON = 40
const CARD_GAP = 30
const BIO_X = 30
const BIO_W = 676
const BIO_TEXT_X = 61
const BIO_MAXW = 579
const BIO_PADV = 27
const BIO_LH = 34
const BOTTOM = 25

const WHITE = '#ffffff'
const GRAY = '#8e8e93'
const GREEN = '#52b96b'
const CHEVRON = '#636366'

const BUTTONS = [
    ['Audio', 'audio'],
    ['Video', 'video'],
    ['Add', 'add'],
    ['Search', 'search']
]

const ICONS = {
    audio: [
        'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z'
    ],
    video: [
        'M3.4 6.6 H13.4 Q15.6 6.6 15.6 8.8 V15.2 Q15.6 17.4 13.4 17.4 H3.4 Q1.2 17.4 1.2 15.2 V8.8 Q1.2 6.6 3.4 6.6 Z',
        'M15.6 10.2 L21.8 7 V17 L15.6 13.8'
    ],
    add: [
        'M13 7.2 A3.6 3.6 0 1 1 5.8 7.2 A3.6 3.6 0 1 1 13 7.2 Z',
        'M2.6 20.6 C2.6 16.4 5.4 13.8 9.4 13.8 C10.4 13.8 11.3 13.9 12.1 14.2',
        'M22.4 17.6 A4.4 4.4 0 1 1 13.6 17.6 A4.4 4.4 0 1 1 22.4 17.6 Z',
        'M15.9 17.6 H20.1 M18 15.5 V19.7'
    ],
    search: [
        'M16.2 10.6 A5.6 5.6 0 1 1 5 10.6 A5.6 5.6 0 1 1 16.2 10.6 Z',
        'M14.8 14.8 L20.8 20.8'
    ]
}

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

let faux = null
function needsFauxBold() {
    if (faux !== null) return faux
    const ink = weight => {
        const c = createCanvas(300, 140)
        const x = c.getContext('2d')
        x.fillStyle = '#000'
        x.fillRect(0, 0, 300, 140)
        x.fillStyle = '#fff'
        x.font = `${weight} 80px ${STACK}`
        x.fillText('We hate', 6, 100)
        const d = x.getImageData(0, 0, 300, 140).data
        let s = 0
        for (let i = 0; i < d.length; i += 4) s += d[i]
        return s
    }
    faux = ink(800) < ink(400) * 1.1
    return faux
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

let bgBuf = null
async function getBg() {
    return (bgBuf ??= await grab(background, 20000))
}

function fit(ctx, weight, [sample, target], fallback) {
    ctx.font = `${weight} 100px ${STACK}`
    const v = (100 * target) / ctx.measureText(sample).width
    return Number.isFinite(v) ? Math.min(Math.max(v, 14), 80) : fallback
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

function layout(ctx, text, weight, fs, emojiW, maxW) {
    ctx.font = `${weight} ${fs}px ${STACK}`
    const spaceW = ctx.measureText(' ').width
    const out = []
    for (const para of text.replace(/\r/g, '').split('\n')) out.push(...wrap(ctx, tokenize(ctx, para, spaceW, emojiW), maxW))
    return out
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

function cover(cv, img) {
    const cx = cv.getContext('2d')
    cx.imageSmoothingQuality = 'high'
    const k = Math.max(cv.width / img.width, cv.height / img.height)
    cx.drawImage(img, (cv.width - img.width * k) / 2, (cv.height - img.height * k) / 2, img.width * k, img.height * k)
}

function put(ctx, str, x, y, fs, weight, color, align = 'left') {
    ctx.font = `${weight} ${fs}px ${STACK}`
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(str, x, y)
    if (weight >= 600 && needsFauxBold()) {
        ctx.strokeStyle = color
        ctx.lineWidth = fs * (weight >= 800 ? 0.05 : 0.025)
        ctx.lineJoin = 'round'
        ctx.strokeText(str, x, y)
    }
    ctx.textAlign = 'left'
}

function drawEmoji(ctx, img, g, x, y, size) {
    if (img) return ctx.drawImage(img, x, y, size, size)
    ctx.save()
    ctx.font = `${size * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
    ctx.fillText(g, x, y + size * 0.82)
    ctx.restore()
}

function drawLine(ctx, ln, x0, by, fs, weight, color, emojiW, imgs) {
    let x = x0
    for (const t of ln.items) {
        if (t.k === 'w') put(ctx, t.s, x, by, fs, weight, color)
        else if (t.k === 'e') drawEmoji(ctx, imgs.get(t.s), t.s, x, by - emojiW * 0.8, emojiW)
        x += t.w
    }
}

function drawIcon(ctx, name, cx, cy, color) {
    ctx.save()
    ctx.translate(cx - ICON / 2, cy - ICON / 2)
    ctx.scale(ICON / 24, ICON / 24)
    ctx.strokeStyle = color
    ctx.lineWidth = 1.9
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const d of ICONS[name]) ctx.stroke(new Path2D(d))
    ctx.restore()
}

function pickColors(bg) {
    const def = { page: '#0a0a0a', card: '#171717' }
    if (!bg) return def
    const cv = createCanvas(W, REF_H)
    cover(cv, bg)
    const cx = cv.getContext('2d')
    const avg = (x, y) => {
        const d = cx.getImageData(x - 2, y - 2, 5, 5).data
        const n = d.length / 4
        let r = 0
        let g = 0
        let b = 0
        for (let i = 0; i < d.length; i += 4) {
            r += d[i]
            g += d[i + 1]
            b += d[i + 2]
        }
        return [r / n, g / n, b / n]
    }
    const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    const page = avg(14, 300)
    const card = avg(108, 534)
    if (lum(page) > 45 || lum(card) > 70 || lum(card) < lum(page) + 2) return def
    const css = c => `rgb(${c.map(Math.round).join(',')})`
    return { page: css(page), card: css(card) }
}

function fmtMembers(v) {
    const s = (v || '').trim().slice(0, MAX_MEMBERS)
    if (!s) return '2 members'
    if (/^[\d.,]+\s*[kKmM]?$/.test(s)) return `${s} ${s === '1' ? 'member' : 'members'}`
    return s
}

function drawAvatar(ctx, pic) {
    const cx = W / 2
    const cy = AV_TOP + AV_D / 2
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, AV_D / 2, 0, Math.PI * 2)
    ctx.clip()
    if (pic) {
        const k = Math.max(AV_D / pic.width, AV_D / pic.height)
        ctx.drawImage(pic, cx - (pic.width * k) / 2, cy - (pic.height * k) / 2, pic.width * k, pic.height * k)
    } else {
        ctx.fillStyle = '#2a2a2c'
        ctx.fillRect(cx - AV_D / 2, cy - AV_D / 2, AV_D, AV_D)
        ctx.fillStyle = '#6c6c70'
        ctx.beginPath()
        ctx.arc(cx, cy - 28, 38, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(cx, cy + 92, 74, Math.PI, 0)
        ctx.fill()
    }
    ctx.restore()
}

async function render({ name, members, bio, photo }) {
    await loadFonts()

    const bg = await getBg().then(b => loadImage(b)).catch(() => null)
    const colors = pickColors(bg)

    let pic = null
    if (photo) {
        pic = await loadImage(photo).catch(() => {
            throw new Error('Foto no válida.')
        })
        if (!pic.width || !pic.height || pic.width * pic.height > 25000000) throw new Error('Dimensiones de la foto no válidas.')
    }

    const probe = createCanvas(8, 8).getContext('2d')
    const fs = {
        title: fit(probe, 600, REF.title, 26),
        edit: fit(probe, 600, REF.edit, 26),
        name: fit(probe, 800, REF.name, 46),
        sub: fit(probe, 400, REF.sub, 25),
        label: fit(probe, 600, REF.label, 22),
        bio: fit(probe, 400, REF.bio, 25)
    }
    const EWN = fs.name * 1.05
    const EWB = fs.bio * 1.2

    const nameLines = layout(probe, name, 800, fs.name, EWN, NAME_MAXW)
    if (nameLines.length > MAX_NAME_LINES) throw new Error('El nombre del grupo es demasiado largo.')
    const bioLines = bio ? layout(probe, bio, 400, fs.bio, EWB, BIO_MAXW) : []
    if (bioLines.length > MAX_BIO_LINES) throw new Error('La biografía es demasiado larga.')

    const nameC0 = AV_TOP + AV_D + NAME_GAP
    const subC = nameC0 + (nameLines.length - 1) * NAME_LH + SUB_GAP
    const btnTop = subC + BTN_GAP_TOP
    const btnBottom = btnTop + BTN_H
    const bioTop = btnBottom + CARD_GAP
    const bioH = bioLines.length ? BIO_PADV * 2 + bioLines.length * BIO_LH : 0
    const bottom = bioLines.length ? bioTop + bioH : btnBottom
    const H = Math.ceil(bottom + BOTTOM)

    const wanted = new Set()
    for (const l of [...nameLines, ...bioLines]) for (const t of l.items) if (t.k === 'e') wanted.add(t.s)
    const imgs = new Map()
    await Promise.all([...wanted].map(async g => imgs.set(g, await loadEmoji(g))))

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    ctx.fillStyle = colors.page
    ctx.fillRect(0, 0, W, H)

    ctx.strokeStyle = WHITE
    ctx.lineWidth = 4.4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(38, 13.5)
    ctx.lineTo(21.5, 30)
    ctx.lineTo(38, 46.5)
    ctx.stroke()
    put(ctx, 'Group info', W / 2, HEADER_Y + fs.title * 0.36, fs.title, 600, WHITE, 'center')
    put(ctx, 'Edit', 705, HEADER_Y + fs.edit * 0.36, fs.edit, 600, WHITE, 'right')

    drawAvatar(ctx, pic)

    nameLines.forEach((ln, i) => {
        const by = nameC0 + i * NAME_LH + fs.name * 0.36
        drawLine(ctx, ln, W / 2 - ln.w / 2, by, fs.name, 800, WHITE, EWN, imgs)
    })

    const memText = fmtMembers(members)
    ctx.font = `400 ${fs.sub}px ${STACK}`
    const gw = ctx.measureText('Group').width
    const dw = ctx.measureText(' · ').width
    const mw = ctx.measureText(memText).width
    const sby = subC + fs.sub * 0.36
    let sx = W / 2 - (gw + dw + mw) / 2
    put(ctx, 'Group', sx, sby, fs.sub, 400, GRAY)
    sx += gw
    put(ctx, ' · ', sx, sby, fs.sub, 400, GRAY)
    sx += dw
    put(ctx, memText, sx, sby, fs.sub, 400, GREEN)

    const bw = (BTN_ALL_W - BTN_GAP * (BUTTONS.length - 1)) / BUTTONS.length
    BUTTONS.forEach(([label, icon], i) => {
        const x = BTN_X0 + i * (bw + BTN_GAP)
        ctx.fillStyle = colors.card
        roundRect(ctx, x, btnTop, bw, BTN_H, BTN_R)
        ctx.fill()
        drawIcon(ctx, icon, x + bw / 2, btnTop + 49, GREEN)
        put(ctx, label, x + bw / 2, btnTop + 98 + fs.label * 0.36, fs.label, 600, WHITE, 'center')
    })

    if (bioLines.length) {
        ctx.fillStyle = colors.card
        roundRect(ctx, BIO_X, bioTop, BIO_W, bioH, BTN_R)
        ctx.fill()
        bioLines.forEach((ln, i) => {
            const by = bioTop + BIO_PADV + i * BIO_LH + BIO_LH / 2 + fs.bio * 0.36 - 1
            drawLine(ctx, ln, BIO_TEXT_X, by, fs.bio, 400, WHITE, EWB, imgs)
        })
        const cy = bioTop + bioH / 2
        ctx.strokeStyle = CHEVRON
        ctx.lineWidth = 3.2
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        ctx.moveTo(662, cy - 11)
        ctx.lineTo(673, cy)
        ctx.lineTo(662, cy + 11)
        ctx.stroke()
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
    const parts = raw.split('|').map(s => s.trim())
    const name = (parts[0] || '').replace(/\s*\n\s*/g, ' ')
    const members = parts[1] || ''
    const bio = parts.slice(2).join('|').trim()

    const p = `${usedPrefix || '.'}${command || 'iosgroup'}`
    if (!name) return say(`Uso: ${p} nombre|miembros|biografía\nEnvía o responde a una foto de grupo.`)
    if (name.length > MAX_NAME) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El nombre del grupo admite hasta ${MAX_NAME} caracteres.`)
    }
    if (bio.length > MAX_BIO) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`La biografía admite hasta ${MAX_BIO} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ name, members, bio, photo })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[GRUPIP]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "iosgroup",
    aliases: [],
    description: "Genera una pantalla de información de grupo de WhatsApp en iOS.",
    category: "maker",
    execute: handler
};
