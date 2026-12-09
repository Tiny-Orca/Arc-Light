import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const background = ''

const W = 720
const SCALE = 2
const TZ = 'Asia/Jakarta'
const MAX_BYTES = 10 * 1024 * 1024
const MAX_NAME = 40
const MAX_TEXT = 1500
const MAX_LINES = 60
const FAMILY = 'IqcSans'
const STACK = `"${FAMILY}", "${FAMILY}JP", "${FAMILY}KR", "${FAMILY}SM", "Helvetica Neue", Helvetica, Arial, sans-serif`

const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/inter/Inter%5Bslnt%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bslnt%2Cwght%5D.ttf'
]
const EMOJI_BASES = [
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://unpkg.com/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@14.0.0/img/apple/64/',
    'https://cdn.jsdelivr.net/npm/emoji-datasource-google@15.0.1/img/google/64/'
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
    name: [700, 'syaaa', 79],
    body: [400, 'so soan ngepost cwe brunya,', 412],
    time: [400, '12:46', 56],
    menu: [400, 'Beri Bintang', 182]
}

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']
const REACT_XS = [95, 174, 252, 330, 408, 486]
const MENU = [
    ['Membalas', 'reply'],
    ['Teruskan', 'forward'],
    ['Salin', 'copy'],
    ['Beri Bintang', 'star'],
    ['Hapus', 'trash']
]

const PALETTE = {
    coral: ['#e05a4b', '#ff8c7b', '#e8493f'],
    orange: ['#e8872d', '#ffb468', '#ea7c1d'],
    gold: ['#c99a1b', '#f0c850', '#bd8d10'],
    green: ['#2fa64b', '#74d98a', '#26a04a'],
    teal: ['#1fa6a0', '#5fd4ce', '#1a9a95'],
    blue: ['#2f7fd6', '#72b2ff', '#2872c9'],
    purple: ['#8f5bd3', '#bb95f4', '#7f4cc6'],
    pink: ['#d6559c', '#f68fc5', '#c8498e']
}
const PAL_KEYS = Object.keys(PALETTE)
const PAL_ALIAS = {
    red: 'coral',
    merah: 'coral',
    coral: 'coral',
    orange: 'orange',
    oren: 'orange',
    jingga: 'orange',
    yellow: 'gold',
    kuning: 'gold',
    gold: 'gold',
    green: 'green',
    hijau: 'green',
    teal: 'teal',
    tosca: 'teal',
    blue: 'blue',
    biru: 'blue',
    purple: 'purple',
    ungu: 'purple',
    pink: 'pink',
    merahmuda: 'pink'
}

const BLOBS = [
    [185, 135, 115, [255, 255, 255], 0.85],
    [175, 320, 105, [255, 255, 255], 0.7],
    [40, 160, 58, [196, 70, 214], 0.85],
    [40, 378, 52, [232, 120, 120], 0.9],
    [610, 495, 115, [210, 240, 205], 0.85],
    [610, 900, 85, [255, 255, 255], 0.5],
    [30, 980, 125, [226, 172, 226], 0.6]
]

const BAR_X = 33
const BAR_W = 609
const BAR_H = 120
const BAR_BASE_TOP = 515
const BUB_X = 95
const BUB_MAX = 548
const PAD_X = 16
const NAME_TOP = 14
const NAME_H = 30
const BASE_MSG_H = 145
const MEDIA_MIN = 260
const MEDIA_MAX = 500
const MEDIA_H_MIN = 220
const MEDIA_H_MAX = 640
const STICKER_MAX = 330
const AV_R = 29
const AV_CX = 47
const MENU_X = 33
const MENU_W = 514
const ITEM_H = 90
const BAND_H = 10
const GAP = 20

const BLOCKED = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1?\]?$|\[?f[cd][0-9a-f]{2}:)/i
const OFF = /^(off|-|0|no|tidak|mati|hide)$/i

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
    faux = ink(700) < ink(400) * 1.08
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

async function loadRemote(url) {
    try {
        const u = new URL(url)
        if (!/^https?:$/.test(u.protocol) || BLOCKED.test(u.hostname)) return null
        const buf = await grab(u.href, 15000)
        if (buf.length > MAX_BYTES) return null
        const img = await loadImage(buf)
        return img.width && img.height && img.width * img.height <= 25000000 ? img : null
    } catch {
        return null
    }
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
        if (t.w <= maxW || t.k !== 'w') {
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

function layout(ctx, text, fs, emojiW, maxW, tail = []) {
    ctx.font = `400 ${fs}px ${STACK}`
    const spaceW = ctx.measureText(' ').width
    const paras = text.replace(/\r/g, '').split('\n')
    const out = []
    paras.forEach((para, i) => {
        const toks = tokenize(ctx, para, spaceW, emojiW)
        if (i === paras.length - 1) toks.push(...tail)
        out.push(...wrap(ctx, toks, maxW))
    })
    return out
}

function ellipsize(ctx, str, weight, fs, maxW) {
    ctx.font = `${weight} ${fs}px ${STACK}`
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

function bubblePath(ctx, x, y, w, h, r) {
    const b = y + h
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, b, r)
    ctx.arcTo(x + w, b, x, b, r)
    ctx.lineTo(x - 15, b)
    ctx.quadraticCurveTo(x, b - 3, x, b - 16)
    ctx.lineTo(x, y + r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
}

function coverDraw(ctx, img, x, y, w, h) {
    const k = Math.max(w / img.width, h / img.height)
    ctx.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k)
}

function put(ctx, str, x, y, fs, weight, color, align = 'left') {
    ctx.font = `${weight} ${fs}px ${STACK}`
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(str, x, y)
    if (weight >= 600 && needsFauxBold()) {
        ctx.strokeStyle = color
        ctx.lineWidth = fs * 0.028
        ctx.lineJoin = 'round'
        ctx.strokeText(str, x, y)
    }
    ctx.textAlign = 'left'
}

function drawEmoji(ctx, img, g, x, y, size) {
    if (img) return ctx.drawImage(img, x, y, size, size)
    ctx.save()
    ctx.fillStyle = '#000'
    ctx.font = `${size * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
    ctx.fillText(g, x, y + size * 0.82)
    ctx.restore()
}

function drawLine(ctx, ln, x0, by, fs, color, emojiW, imgs) {
    let x = x0
    for (const t of ln.items) {
        if (t.k === 'w') put(ctx, t.s, x, by, fs, 400, color)
        else if (t.k === 'e') drawEmoji(ctx, imgs.get(t.s), t.s, x, by - emojiW * 0.8, emojiW)
        x += t.w
    }
}

function shadowOn(ctx, blur, dy, alpha) {
    ctx.shadowColor = `rgba(0,0,0,${alpha})`
    ctx.shadowBlur = blur * SCALE
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = dy * SCALE
}

function shadowOff(ctx) {
    ctx.shadowColor = 'rgba(0,0,0,0)'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
}

function strokeAt(ctx, x, y, d, color, width, flip = false) {
    ctx.save()
    ctx.translate(x, y)
    if (flip) ctx.scale(-1, 1)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(d))
    ctx.restore()
}

function starPath(ro, ri) {
    let d = ''
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? ri : ro
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        d += `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)} `
    }
    return d + 'Z'
}

function menuIcon(ctx, kind, cx, cy, color) {
    const sw = 3.2
    if (kind === 'reply') strokeAt(ctx, cx, cy, 'M-4 -14 L-17 -2 L-4 10 M-17 -2 H3 C12 -2 18 3 18 12 V17', color, sw)
    else if (kind === 'forward') strokeAt(ctx, cx, cy, 'M-4 -14 L-17 -2 L-4 10 M-17 -2 H3 C12 -2 18 3 18 12 V17', color, sw, true)
    else if (kind === 'copy') {
        strokeAt(ctx, cx, cy, 'M-11 -8 H3 Q7 -8 7 -4 V14 Q7 18 3 18 H-11 Q-15 18 -15 14 V-4 Q-15 -8 -11 -8 Z', color, sw)
        strokeAt(ctx, cx, cy, 'M-7 -8 V-13 Q-7 -18 -2 -18 H10 Q15 -18 15 -13 V8 Q15 13 10 13 H7', color, sw)
    } else if (kind === 'star') strokeAt(ctx, cx, cy + 1, starPath(18, 8), color, 3)
    else {
        strokeAt(ctx, cx, cy, 'M-18 -10 H18 M-6 -10 V-15 H6 V-10', color, sw)
        strokeAt(ctx, cx, cy, 'M-13 -10 L-11 15 Q-11 18 -8 18 H8 Q11 18 11 15 L13 -10 M-4 -2 V11 M4 -2 V11', color, sw)
    }
}

function mix(hex, to, t) {
    const n = parseInt(hex.slice(1), 16)
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (to - v) * t))
    return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

function pickPalette(name, input) {
    const c = (input || '').trim().toLowerCase().replace(/\s+/g, '')
    if (/^#[0-9a-f]{6}$/.test(c)) return [c, mix(c, 255, 0.35), mix(c, 0, 0.1)]
    if (PAL_ALIAS[c]) return PALETTE[PAL_ALIAS[c]]
    let h = 0
    for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0
    return PALETTE[PAL_KEYS[h % PAL_KEYS.length]]
}

function paintBackground(ctx, H, img) {
    if (img) {
        const mid = createCanvas(96, Math.max(96, Math.round((96 * H) / W)))
        const tiny = createCanvas(24, Math.max(24, Math.round((24 * H) / W)))
        const t = tiny.getContext('2d')
        t.imageSmoothingEnabled = true
        t.imageSmoothingQuality = 'high'
        coverDraw(t, img, 0, 0, tiny.width, tiny.height)
        const m = mid.getContext('2d')
        m.imageSmoothingEnabled = true
        m.imageSmoothingQuality = 'high'
        m.drawImage(tiny, 0, 0, mid.width, mid.height)
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(mid, 0, 0, W, H)
        return
    }
    const g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#8f9de3')
    g.addColorStop(0.35, '#a6a8ec')
    g.addColorStop(0.7, '#a9a1e6')
    g.addColorStop(1, '#b6a3dc')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    for (const [x, y, r, [cr, cg, cb], a] of BLOBS) {
        const rg = ctx.createRadialGradient(x, y, 0, x, y, r)
        rg.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`)
        rg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`)
        ctx.fillStyle = rg
        ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
}

function nowTime() {
    return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })
}

function parseInput(raw) {
    let parts = raw.replace(/\r/g, '').split('|').map(p => p.trim())
    if (parts.length >= 3 && !parts[0]) parts = parts.slice(1)
    const name = (parts[0] || '').replace(/\\n/g, ' ').replace(/\s*\n\s*/g, ' ').trim()
    const text = (parts[1] || '').replace(/\\n/g, '\n').trim()
    const tm = (parts[2] || '').trim()
    const time = tm && !OFF.test(tm) ? tm.slice(0, 12) : ''
    return { name, text, time, avatar: (parts[3] || '').trim(), color: (parts[4] || '').trim(), count: parts.length }
}

async function render({ cfg, media, sticker }) {
    await loadFonts()

    if (cfg.name.length > MAX_NAME) throw new Error(`El nombre admite hasta ${MAX_NAME} caracteres.`)
    if (cfg.text.length > MAX_TEXT) throw new Error(`El texto admite hasta ${MAX_TEXT} caracteres.`)

    let pic = null
    if (media) {
        pic = await loadImage(media).catch(() => {
            throw new Error('Imagen no válida.')
        })
        if (!pic.width || !pic.height || pic.width * pic.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')
    }
    const av = cfg.avatar ? await loadRemote(cfg.avatar) : null
    const bgImg = background ? await getBg().then(b => loadImage(b)).catch(() => null) : null

    const kind = !pic ? 'text' : sticker ? 'sticker' : 'image'
    if (kind === 'text' && !cfg.text) throw new Error('El texto está vacío.')
    const time = cfg.time || nowTime()

    await loadFallbacks([cfg.name, cfg.text, time].join('\n'))

    const probe = createCanvas(8, 8).getContext('2d')
    const fs = {
        name: fit(probe, REF.name, 24),
        body: fit(probe, REF.body, 28),
        time: fit(probe, REF.time, 21),
        menu: fit(probe, REF.menu, 30)
    }
    const LH = Math.round(fs.body * 1.36)
    const EW = fs.body * 1.28
    probe.font = `400 ${fs.time}px ${STACK}`
    const timeW = Math.ceil(probe.measureText(time).width)
    const tail = [{ k: 't', s: '', w: timeW + 32 }]
    const pal = pickPalette(cfg.name, cfg.color)

    let lines = []
    let bubW = 0
    let msgH = 0
    let mw = 0
    let mh = 0
    let sw = 0
    let sh = 0

    if (kind === 'text') {
        lines = layout(probe, cfg.text, fs.body, EW, BUB_MAX - PAD_X * 2, tail)
        if (lines.length > MAX_LINES) throw new Error('El texto es demasiado largo.')
    } else if (kind === 'image') {
        mw = Math.min(MEDIA_MAX, Math.max(MEDIA_MIN, Math.round(pic.width)))
        mh = Math.min(MEDIA_H_MAX, Math.max(MEDIA_H_MIN, Math.round((mw * pic.height) / pic.width)))
        if (cfg.text) {
            lines = layout(probe, cfg.text, fs.body, EW, mw + 8 - PAD_X * 2, tail)
            if (lines.length > MAX_LINES) throw new Error('El texto es demasiado largo.')
        }
    } else {
        const k = STICKER_MAX / Math.max(pic.width, pic.height)
        sw = Math.round(pic.width * k)
        sh = Math.round(pic.height * k)
    }

    const nameMax = kind === 'image' ? mw + 8 - PAD_X * 2 : kind === 'sticker' ? 400 : BUB_MAX - PAD_X * 2
    const nameStr = ellipsize(probe, cfg.name, 700, fs.name, nameMax)
    probe.font = `700 ${fs.name}px ${STACK}`
    const nameW = Math.ceil(probe.measureText(nameStr).width)

    if (kind === 'text') {
        const widest = lines.reduce((a, l) => Math.max(a, l.w), 0)
        bubW = Math.min(BUB_MAX, Math.max(Math.ceil(widest), nameW, 90) + PAD_X * 2)
        msgH = NAME_TOP + NAME_H + 8 + lines.length * LH + 17
    } else if (kind === 'image') {
        bubW = mw + 8
        msgH = NAME_TOP + NAME_H + 4 + mh + (lines.length ? 8 + lines.length * LH + 17 : 4)
    } else {
        msgH = 48 + sh
    }

    const extra = Math.max(0, msgH - BASE_MSG_H)
    const barTop = Math.max(48, BAR_BASE_TOP - extra)
    const msgTop = barTop + BAR_H + GAP
    const msgBottom = msgTop + msgH
    const menuTop = msgBottom + GAP
    const menuBottom = menuTop + MENU.length * ITEM_H
    const H = Math.ceil(menuBottom + BAND_H)

    const wanted = new Set(REACTIONS)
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

    paintBackground(ctx, H, bgImg)

    shadowOn(ctx, 18, 4, 0.1)
    ctx.fillStyle = '#ffffff'
    roundRect(ctx, BAR_X, barTop, BAR_W, BAR_H, BAR_H / 2)
    ctx.fill()
    shadowOff(ctx)

    REACTIONS.forEach((g, i) => {
        const size = 58
        drawEmoji(ctx, imgs.get(g), g, REACT_XS[i] - size / 2, barTop + BAR_H / 2 - size / 2, size)
    })
    ctx.fillStyle = '#ebe9f1'
    ctx.beginPath()
    ctx.arc(582, barTop + BAR_H / 2, 37, 0, Math.PI * 2)
    ctx.fill()
    strokeAt(ctx, 582, barTop + BAR_H / 2, 'M-14 0 H14 M0 -14 V14', '#85858b', 3.2)

    const bx = BUB_X
    const msgRight = bx + bubW

    if (kind === 'sticker') {
        const pillH = 40
        const pillW = nameW + 28
        shadowOn(ctx, 10, 2, 0.1)
        ctx.fillStyle = '#ffffff'
        roundRect(ctx, bx, msgTop, pillW, pillH, pillH / 2)
        ctx.fill()
        shadowOff(ctx)
        put(ctx, nameStr, bx + 14, msgTop + pillH / 2 + fs.name * 0.36, fs.name, 700, pal[0])
        const sy = msgTop + 48
        ctx.drawImage(pic, bx, sy, sw, sh)
        const tw = timeW + 20
        ctx.fillStyle = 'rgba(0,0,0,0.38)'
        roundRect(ctx, bx + sw - tw - 6, sy + sh - 36, tw, 30, 15)
        ctx.fill()
        put(ctx, time, bx + sw - 16, sy + sh - 21 + fs.time * 0.36, fs.time, 400, '#ffffff', 'right')
    } else {
        shadowOn(ctx, 10, 2, 0.12)
        ctx.fillStyle = '#ffffff'
        bubblePath(ctx, bx, msgTop, bubW, msgH, 24)
        ctx.fill()
        shadowOff(ctx)

        put(ctx, nameStr, bx + PAD_X, msgTop + NAME_TOP + NAME_H / 2 + fs.name * 0.36, fs.name, 700, pal[0])

        let textTop = msgTop + NAME_TOP + NAME_H + 8
        if (kind === 'image') {
            const ix = bx + 4
            const iy = msgTop + NAME_TOP + NAME_H + 4
            ctx.save()
            roundRect(ctx, ix, iy, mw, mh, 20)
            ctx.clip()
            ctx.fillStyle = '#e8e8ec'
            ctx.fillRect(ix, iy, mw, mh)
            coverDraw(ctx, pic, ix, iy, mw, mh)
            ctx.restore()
            textTop = iy + mh + 8
            if (!lines.length) {
                const tw = timeW + 20
                ctx.fillStyle = 'rgba(0,0,0,0.38)'
                roundRect(ctx, ix + mw - tw - 12, iy + mh - 40, tw, 30, 15)
                ctx.fill()
                put(ctx, time, ix + mw - 22, iy + mh - 25 + fs.time * 0.36, fs.time, 400, '#ffffff', 'right')
            }
        }

        lines.forEach((ln, i) => {
            const by = textTop + i * LH + LH / 2 + fs.body * 0.36
            drawLine(ctx, ln, bx + PAD_X, by, fs.body, '#000000', EW, imgs)
        })
        if (lines.length) {
            const lastBase = textTop + (lines.length - 1) * LH + LH / 2 + fs.body * 0.36
            put(ctx, time, msgRight - 22, lastBase + 8, fs.time, 400, '#8e8e93', 'right')
        }
    }

    const avCy = msgBottom - 3 - AV_R
    ctx.save()
    ctx.beginPath()
    ctx.arc(AV_CX, avCy, AV_R, 0, Math.PI * 2)
    ctx.clip()
    if (av) coverDraw(ctx, av, AV_CX - AV_R, avCy - AV_R, AV_R * 2, AV_R * 2)
    else {
        const g = ctx.createLinearGradient(0, avCy - AV_R, 0, avCy + AV_R)
        g.addColorStop(0, pal[1])
        g.addColorStop(1, pal[2])
        ctx.fillStyle = g
        ctx.fillRect(AV_CX - AV_R, avCy - AV_R, AV_R * 2, AV_R * 2)
    }
    ctx.restore()
    if (!av) {
        const letter = ([...seg.segment(cfg.name || '?')][0]?.segment || '?').toUpperCase()
        put(ctx, letter, AV_CX, avCy + 31 * 0.36, 31, 700, '#ffffff', 'center')
    }

    shadowOn(ctx, 24, 6, 0.12)
    ctx.fillStyle = '#ffffff'
    roundRect(ctx, MENU_X, menuTop, MENU_W, menuBottom + BAND_H + 400 - menuTop, 26)
    ctx.fill()
    shadowOff(ctx)

    MENU.forEach(([label, icon], i) => {
        const top = menuTop + i * ITEM_H
        const cy = top + ITEM_H / 2
        const red = icon === 'trash'
        const color = red ? '#d7414f' : '#000000'
        put(ctx, label, MENU_X + 34, cy + fs.menu * 0.36, fs.menu, 400, color)
        menuIcon(ctx, icon, MENU_X + MENU_W - 54, cy, red ? '#d7414f' : '#0b0b0b')
        if (i < MENU.length - 1) {
            ctx.fillStyle = '#d9d9de'
            ctx.fillRect(MENU_X, top + ITEM_H - 0.5, MENU_W, 1)
        }
    })
    ctx.fillStyle = '#e8e8ec'
    ctx.fillRect(MENU_X, menuBottom, MENU_W, BAND_H + 400)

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

function isSticker(msg) {
    return Boolean(msg) && (msg.type === 'stickerMessage' || Boolean(msg.message?.stickerMessage))
}

function isVideo(msg) {
    if (!msg) return false
    const mime = msg.mimetype || msg.msg?.mimetype || ''
    return mime.startsWith('video/') || msg.type === 'videoMessage' || Boolean(msg.message?.videoMessage)
}

async function getMedia(sock, msg) {
    if (Number(msg.msg?.fileLength || 0) > MAX_BYTES) throw new Error('La imagen no debe superar 10 MB.')
    let buffer
    if (typeof msg.download === 'function') buffer = await msg.download()
    else if (typeof sock.downloadMediaMessage === 'function') buffer = await sock.downloadMediaMessage(msg)
    else throw new Error('La descarga de imágenes no está disponible.')
    if (!buffer?.length) throw new Error('No se pudo descargar la imagen.')
    if (buffer.length > MAX_BYTES) throw new Error('La imagen no debe superar 10 MB.')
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

    const p = `${usedPrefix || '.'}${command || 'groupchat'}`
    if (!source && (isVideo(m) || isVideo(m.quoted))) return say('No se admiten videos ni GIF. Envía o responde a una imagen o sticker.')
    if (!cfg.name || (!source && !cfg.text)) {
        return say(
            `Uso: ${p} nombre|texto|hora|avatar|color\nEnvía o responde a una imagen o sticker. Los stickers ignoran el texto. Hora predeterminada WIB; avatar admite URL. Color: código hex o red, orange, green, teal, blue, purple, pink. Usa \\n para saltos de línea.`
        )
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const media = source ? await getMedia(bot, source) : null
        const image = await render({ cfg, media, sticker: isSticker(source) })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[IQCGRUP]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "groupchat",
    aliases: [],
    description: "Genera una burbuja de chat grupal de iPhone.",
    category: "maker",
    execute: handler
};
