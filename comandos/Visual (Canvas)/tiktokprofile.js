import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const background = 'https://u.pone.rs/fyqhtbae.jpg'

const W = 720
const REF_H = 1280
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_STORIES = 5
const MAX_BIO_LINES = 8
const MAX_NOTE_LINES = 4
const MAX_TITLE_LINES = 5
const FAMILY = 'TiktokSans'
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
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@14.0.0/img/apple/64/'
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
    num: [700, '21.6K', 78],
    lab: [400, 'Following', 107],
    usr: [400, '@kstvcita', 115],
    bio: [400, 'have a good day !!', 223],
    btn: [700, 'TikTok Studio', 167],
    btn2: [700, 'Your orders', 160],
    hl: [400, 'New', 46],
    ttl: [700, 'What are some good', 329],
    upl: [700, 'Upload', 107],
    note: [700, "What's", 75],
    badge: [700, '9+', 25]
}

const PAGE = '#101010'
const WHITE = '#ffffff'
const GRAY = '#9a9a9a'
const TAB_GRAY = '#848484'
const RED = '#fe2c55'
const CYAN = '#18bfe4'
const NOTE_BG = '#393939'
const NOTE_TX = '#adadad'
const RING_NEW = '#404040'
const RING_PHOTO = '#5c5c5c'
const PILL_LINE = '#4d4d4d'
const DIVIDER = '#303030'
const EMPTY_GRAY = '#727272'

const X0 = 24
const NAME_FS = 40
const NAME_BASE = 75
const USER_BASE = 114
const NUM_BASE = 187
const LAB_BASE = 216
const COL_GAP = 29
const AV_CX = 600
const AV_CY = 142
const AV_R = 96
const BIO_BASE = 292
const BIO_LH = 32
const BIO_MAXW = 672
const BTN_H = 58
const HL_GAP = 35
const HL_STEP = 164
const HL_CX = 90
const HL_OUT = 120
const HL_PHOTO = 98
const HL_LABEL_W = 124
const TAB_PAD = 32
const TABS = 5

const KEYS = {
    nama: 'name',
    name: 'name',
    user: 'user',
    username: 'user',
    id: 'user',
    following: 'following',
    mengikuti: 'following',
    followers: 'followers',
    pengikut: 'followers',
    likes: 'likes',
    suka: 'likes',
    bio: 'bio',
    note: 'note',
    catatan: 'note',
    badge: 'badge',
    notif: 'badge',
    story: 'story',
    highlight: 'story',
    sorotan: 'story',
    new: 'new',
    studio: 'studio',
    orders: 'orders',
    kosong: 'empty',
    empty: 'empty',
    tombol: 'button',
    button: 'button',
    tab: 'tab',
    dot: 'dot',
    plus: 'plus'
}
const ORDER = ['name', 'user', 'following', 'followers', 'likes', 'bio', 'note', 'badge']
const KEYRE = /^\s*([A-Za-z]+)\s*[:=]/
const MULTI = new Set(['bio', 'note', 'empty'])
const OFF = /^(off|-|0|no|tidak|mati|hide)$/i
const BLOCKED = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1?\]?$|\[?f[cd][0-9a-f]{2}:)/i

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

function oneLine(ctx, text, weight, fs, emojiW, maxW) {
    ctx.font = `${weight} ${fs}px ${STACK}`
    const spaceW = ctx.measureText(' ').width
    const toks = tokenize(ctx, text, spaceW, emojiW)
    const w = toks.reduce((a, t) => a + t.w, 0)
    if (w <= maxW) return { items: toks, w }
    const chars = [...seg.segment(text)].map(s => s.segment)
    while (chars.length) {
        chars.pop()
        const t2 = tokenize(ctx, chars.join('').trimEnd() + '…', spaceW, emojiW)
        const w2 = t2.reduce((a, t) => a + t.w, 0)
        if (w2 <= maxW) return { items: t2, w: w2 }
    }
    return { items: [], w: 0 }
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

function squircle(ctx, cx, cy, size, n = 2.9) {
    const a = size / 2
    ctx.beginPath()
    for (let i = 0; i <= 160; i++) {
        const t = (i / 160) * Math.PI * 2
        const c = Math.cos(t)
        const s = Math.sin(t)
        const x = cx + a * Math.sign(c) * Math.abs(c) ** (2 / n)
        const y = cy + a * Math.sign(s) * Math.abs(s) ** (2 / n)
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
    }
    ctx.closePath()
}

function coverDraw(ctx, img, cx, cy, size) {
    const k = Math.max(size / img.width, size / img.height)
    ctx.drawImage(img, cx - (img.width * k) / 2, cy - (img.height * k) / 2, img.width * k, img.height * k)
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

function strokePath(ctx, d, color, width) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(d))
}

function star(ctx, cx, cy, ro, ri) {
    ctx.beginPath()
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? ri : ro
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const x = cx + r * Math.cos(a)
        const y = cy + r * Math.sin(a)
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
    }
    ctx.closePath()
}

function pinkGradient(ctx, y0, y1) {
    const g = ctx.createLinearGradient(0, y0, 0, y1)
    g.addColorStop(0, '#ff3d6e')
    g.addColorStop(1, '#ff9cc2')
    return g
}

function studioIcon(ctx, x, cy) {
    ctx.fillStyle = pinkGradient(ctx, cy - 12, cy + 13)
    ctx.beginPath()
    ctx.arc(x + 7, cy - 6.5, 5.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(x + 7, cy + 12.5, 8.5, 9, 0, Math.PI, Math.PI * 2)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = PAGE
    star(ctx, x + 18.5, cy + 7.5, 7.6, 3.6)
    ctx.fill()
    ctx.fillStyle = '#ff6f9f'
    star(ctx, x + 18.5, cy + 7.5, 5.8, 2.5)
    ctx.fill()
}

function bagIcon(ctx, x, cy) {
    ctx.strokeStyle = '#ff4f86'
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(x + 11.5, cy - 4.5, 5, Math.PI, Math.PI * 2)
    ctx.stroke()
    const g = ctx.createLinearGradient(0, cy - 4, 0, cy + 13)
    g.addColorStop(0, '#ff6c9c')
    g.addColorStop(1, '#d58af5')
    ctx.fillStyle = g
    roundRect(ctx, x + 1, cy - 4, 21, 17, 4.5)
    ctx.fill()
    ctx.strokeStyle = WHITE
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(x + 7, cy + 4.5)
    ctx.lineTo(x + 10.5, cy + 8)
    ctx.lineTo(x + 16.5, cy + 1.5)
    ctx.stroke()
}

function tabIcon(ctx, i, cx, cy, color) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = color
    ctx.fillStyle = color
    if (i === 0) {
        ctx.lineWidth = 4
        ctx.lineCap = 'butt'
        for (const x of [-17.6, -4.3, 8.9]) {
            ctx.beginPath()
            ctx.moveTo(x, -17.5)
            ctx.lineTo(x, -3)
            ctx.moveTo(x, 2.5)
            ctx.lineTo(x, 17.5)
            ctx.stroke()
        }
        ctx.beginPath()
        ctx.moveTo(21, -4)
        ctx.lineTo(34, -4)
        ctx.lineTo(27.5, 3.5)
        ctx.closePath()
        ctx.fill()
    } else if (i === 1) {
        roundRect(ctx, -15.25, -0.25, 30.5, 17.5, 5)
        ctx.lineWidth = 3.5
        ctx.stroke()
        strokePath(ctx, 'M-9 0 V-9 A9 9 0 0 1 9 -9 V0', color, 3.5)
    } else if (i === 2) {
        strokePath(ctx, 'M-3 17 H-8 Q-14 17 -14 11 V-14 M-20 -8.5 L-14 -15 L-8 -8.5', color, 3.5)
        strokePath(ctx, 'M-1 -17 H6 Q13 -17 13 -10 V15 M7 9 L13 16 L19 9', color, 3.5)
    } else if (i === 3) {
        strokePath(ctx, 'M-13 -16 H13 V16 L0 5 L-13 16 Z', color, 3.5)
    } else {
        strokePath(
            ctx,
            'M0 17.5 C-10 9 -18 4 -18 -5 C-18 -12 -13 -16 -8 -16 C-4 -16 -1 -14 0 -11 C1 -14 4 -16 8 -16 C13 -16 18 -12 18 -5 C18 4 10 9 0 17.5 Z',
            color,
            3.5
        )
    }
    ctx.restore()
}

function emptyIcon(ctx, top) {
    ctx.save()
    ctx.strokeStyle = EMPTY_GRAY
    ctx.lineWidth = 3
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.save()
    ctx.translate(371, top + 54)
    ctx.rotate((12 * Math.PI) / 180)
    roundRect(ctx, -29, -26, 58, 52, 10)
    ctx.stroke()
    ctx.restore()
    ctx.fillStyle = PAGE
    roundRect(ctx, 318, top, 64, 63, 11)
    ctx.fill()
    ctx.stroke()
    ctx.save()
    roundRect(ctx, 318, top, 64, 63, 11)
    ctx.clip()
    ctx.beginPath()
    ctx.moveTo(316, top + 48)
    ctx.lineTo(344, top + 31)
    ctx.lineTo(372, top + 60)
    ctx.stroke()
    ctx.restore()
    ctx.beginPath()
    ctx.arc(362, top + 18.5, 7.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
}

function pickPage(bg) {
    if (!bg) return PAGE
    const cv = createCanvas(W, REF_H)
    const cx = cv.getContext('2d')
    const k = Math.max(W / bg.width, REF_H / bg.height)
    cx.drawImage(bg, (W - bg.width * k) / 2, (REF_H - bg.height * k) / 2, bg.width * k, bg.height * k)
    const d = cx.getImageData(398, 868, 5, 5).data
    let r = 0
    let g = 0
    let b = 0
    for (let i = 0; i < d.length; i += 4) {
        r += d[i]
        g += d[i + 1]
        b += d[i + 2]
    }
    const n = d.length / 4
    r /= n
    g /= n
    b /= n
    if (0.2126 * r + 0.7152 * g + 0.0722 * b > 40) return PAGE
    return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`
}

function fmtNum(v) {
    const s = (v ?? '').replace(/\s+/g, '')
    if (!s) return '0'
    const sh = s.match(/^(\d+(?:[.,]\d+)?)([kmbt])(\+?)$/i)
    if (sh) return `${sh[1]}${sh[2].toUpperCase()}${sh[3]}`.slice(0, 10)
    const d = s.match(/^(\d{1,18})(\+?)$/)
    if (d) {
        const n = Number(d[1])
        const plus = d[2]
        if (n >= 1e12) return `${+(n / 1e12).toFixed(1)}T${plus}`
        if (n >= 1e9) return `${+(n / 1e9).toFixed(1)}B${plus}`
        if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}M${plus}`
        if (n >= 1e4) return `${+(n / 1e3).toFixed(1)}K${plus}`
        return `${n}${plus}`
    }
    return s.slice(0, 10)
}

function isKey(s) {
    const m = s.match(KEYRE)
    return Boolean(m && KEYS[m[1].toLowerCase()])
}

function parseLines(raw) {
    const cfg = { story: [] }
    let cur = null
    let hit = false
    for (const line of raw.replace(/\r/g, '').split('\n')) {
        const m = line.match(/^\s*([A-Za-z]+)\s*[:=]\s*(.*)$/)
        const k = m ? KEYS[m[1].toLowerCase()] : null
        if (k) {
            hit = true
            cur = k
            if (k === 'story') cfg.story.push(m[2].trim())
            else cfg[k] = m[2]
        } else if (cur && MULTI.has(cur)) cfg[cur] += '\n' + line
    }
    if (!hit) {
        const [first, ...rest] = raw.replace(/\r/g, '').split('\n')
        cfg.name = first
        cfg.bio = rest.join('\n')
    }
    return cfg
}

function groupKeys(raw) {
    const out = []
    for (const p of raw.split('|')) {
        if (!out.length || isKey(p)) out.push(p.trim())
        else out[out.length - 1] += '|' + p
    }
    return out.join('\n')
}

function parsePositional(raw) {
    const parts = raw.split('|').map(p => p.trim())
    const cfg = { story: [] }
    ORDER.forEach((k, i) => {
        if (parts[i]) cfg[k] = parts[i].replace(/\\n/g, '\n')
    })
    for (const p of parts.slice(ORDER.length)) {
        if (!p) continue
        const last = cfg.story.length - 1
        if (/^https?:\/\//i.test(p) && last >= 0 && !/https?:\/\//i.test(cfg.story[last])) cfg.story[last] += '|' + p
        else cfg.story.push(p.replace('>', '|'))
    }
    return cfg
}

function parse(raw) {
    const clean = raw.replace(/\r/g, '').trim()
    const first = clean.split('\n')[0]
    if (!first.includes('|')) return parseLines(clean)
    if (isKey(first)) return parseLines(groupKeys(clean))
    return parsePositional(clean)
}

function toStory(s) {
    const parts = s.split('|').map(p => p.trim())
    const url = parts.find(p => /^https?:\/\//i.test(p)) || ''
    const label = parts.find(p => p && p !== url) || ''
    return { label, url }
}

async function render({ cfg, photo }) {
    await loadFonts()

    const bg = await getBg().then(b => loadImage(b)).catch(() => null)
    const page = pickPage(bg)

    let pic = null
    if (photo) {
        pic = await loadImage(photo).catch(() => {
            throw new Error('Foto no válida.')
        })
        if (!pic.width || !pic.height || pic.width * pic.height > 25000000) throw new Error('Dimensiones de la foto no válidas.')
    }

    const name = (cfg.name || '').trim().replace(/\s*\n\s*/g, ' ')
    const userRaw = (cfg.user || '').trim().replace(/^@+/, '').replace(/\s+/g, '')
    const user = userRaw || name.toLowerCase().replace(/[^a-z0-9_.]/g, '')
    const bio = (cfg.bio || '').trim()
    const note = OFF.test((cfg.note || '').trim()) ? '' : (cfg.note || '').trim()
    const badge = OFF.test((cfg.badge || '').trim()) ? '' : (cfg.badge || '').trim().slice(0, 4)
    const showDot = !OFF.test((cfg.dot || '').trim())
    const showPlus = !OFF.test((cfg.plus || '').trim())
    const tab = Math.min(Math.max(parseInt(cfg.tab, 10) || 1, 1), TABS) - 1
    const labels = {
        add: (cfg.new || '').trim() || 'New',
        studio: (cfg.studio || '').trim() || 'TikTok Studio',
        orders: (cfg.orders || '').trim() || 'Your orders',
        title: (cfg.empty || '').trim() || 'What are some good photos you’ve taken recently?',
        button: (cfg.button || '').trim() || 'Upload'
    }
    const stats = [
        [fmtNum(cfg.following), 'Following'],
        [fmtNum(cfg.followers), 'Followers'],
        [fmtNum(cfg.likes), 'Likes']
    ]
    const stories = cfg.story.map(toStory).filter(s => s.url || s.label).slice(0, MAX_STORIES)

    await loadFallbacks(
        [name, user, bio, note, badge, ...Object.values(labels), ...stories.map(x => x.label)].join('\n')
    )

    const probe = createCanvas(8, 8).getContext('2d')
    const fs = {
        num: fit(probe, REF.num, 31),
        lab: fit(probe, REF.lab, 24),
        usr: fit(probe, REF.usr, 26),
        bio: fit(probe, REF.bio, 25),
        btn: (fit(probe, REF.btn, 26) + fit(probe, REF.btn2, 26)) / 2,
        hl: fit(probe, REF.hl, 22),
        ttl: fit(probe, REF.ttl, 32),
        upl: fit(probe, REF.upl, 32),
        note: fit(probe, REF.note, 25),
        badge: fit(probe, REF.badge, 23)
    }
    const EWB = fs.bio * 1.2

    probe.font = `700 ${fs.badge}px ${STACK}`
    const badgeW = badge ? Math.ceil(probe.measureText(badge).width) + 31 : 0
    const nameMax = AV_CX - AV_R - 12 - X0 - (badge ? badgeW + 8 : 0)
    let nameLine = null
    let nameFs = NAME_FS
    for (; nameFs >= 26; nameFs--) {
        probe.font = `700 ${nameFs}px ${STACK}`
        const spaceW = probe.measureText(' ').width
        const toks = tokenize(probe, name, spaceW, nameFs * 1.05)
        const w = toks.reduce((a, t) => a + t.w, 0)
        if (w <= nameMax) {
            nameLine = { items: toks, w }
            break
        }
    }
    if (!nameLine) {
        nameFs = 26
        nameLine = oneLine(probe, name, 700, nameFs, nameFs * 1.05, nameMax)
    }

    const userText = user ? ellipsize(probe, `@${user}`, 400, fs.usr, AV_CX - AV_R - 12 - X0) : ''

    const bioLines = bio ? layout(probe, bio, 400, fs.bio, EWB, BIO_MAXW) : []
    if (bioLines.length > MAX_BIO_LINES) throw new Error('La biografía es demasiado larga.')

    const noteLines = note ? layout(probe, note, 700, fs.note, fs.note * 1.1, 124) : []
    if (noteLines.length > MAX_NOTE_LINES) throw new Error('La nota es demasiado larga.')

    const titleLines = layout(probe, labels.title, 700, fs.ttl, fs.ttl * 1.05, 380)
    if (titleLines.length > MAX_TITLE_LINES) throw new Error('El texto de estado vacío es demasiado largo.')

    const btnTop = bioLines.length ? BIO_BASE + (bioLines.length - 1) * BIO_LH + 31 : 262
    const btnCy = btnTop + BTN_H / 2
    const hlTop = btnTop + BTN_H + HL_GAP
    const hlCy = hlTop + HL_OUT / 2
    const tabCy = hlTop + 241
    const titleBase = hlTop + 527
    const lastBase = titleBase + (titleLines.length - 1) * 44
    const upTop = lastBase + 35
    probe.font = `700 ${fs.upl}px ${STACK}`
    const upLabel = ellipsize(probe, labels.button, 700, fs.upl, 300)
    const upW = Math.ceil(probe.measureText(upLabel).width) + 69
    const upH = 86
    const H = Math.ceil(upTop + upH)

    const wanted = new Set()
    for (const l of [nameLine, ...bioLines, ...noteLines, ...titleLines]) for (const t of l.items) if (t.k === 'e') wanted.add(t.s)
    const imgs = new Map()
    const remote = await Promise.all(stories.map(s => (s.url ? loadRemote(s.url) : null)))
    await Promise.all([...wanted].map(async g => imgs.set(g, await loadEmoji(g))))

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    ctx.fillStyle = page
    ctx.fillRect(0, 0, W, H)

    drawLine(ctx, nameLine, X0, NAME_BASE, nameFs, 700, WHITE, nameFs * 1.05, imgs)
    if (badge) {
        const bx = X0 + nameLine.w + 8
        ctx.fillStyle = RED
        roundRect(ctx, bx, 43, badgeW, 36, 18)
        ctx.fill()
        put(ctx, badge, bx + badgeW / 2, 61 + fs.badge * 0.36, fs.badge, 700, WHITE, 'center')
    }
    if (userText) put(ctx, userText, X0, USER_BASE, fs.usr, 400, GRAY)

    let sx = X0
    for (const [num, lab] of stats) {
        put(ctx, num, sx, NUM_BASE, fs.num, 700, WHITE)
        put(ctx, lab, sx, LAB_BASE, fs.lab, 400, GRAY)
        ctx.font = `700 ${fs.num}px ${STACK}`
        const nw = ctx.measureText(num).width
        ctx.font = `400 ${fs.lab}px ${STACK}`
        sx += Math.max(nw, ctx.measureText(lab).width) + COL_GAP
    }

    ctx.save()
    ctx.beginPath()
    ctx.arc(AV_CX, AV_CY, AV_R, 0, Math.PI * 2)
    ctx.clip()
    if (pic) coverDraw(ctx, pic, AV_CX, AV_CY, AV_R * 2)
    else {
        ctx.fillStyle = '#2a2a2a'
        ctx.fillRect(AV_CX - AV_R, AV_CY - AV_R, AV_R * 2, AV_R * 2)
        ctx.fillStyle = '#6c6c6c'
        ctx.beginPath()
        ctx.arc(AV_CX, AV_CY - 24, 36, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(AV_CX, AV_CY + 90, 70, Math.PI, Math.PI * 2)
        ctx.fill()
    }
    ctx.restore()

    if (noteLines.length) {
        const nw = Math.ceil(noteLines.reduce((a, l) => Math.max(a, l.w), 0)) + 31
        const nh = noteLines.length * 29 + 14
        const bottom = Math.max(95, 10 + nh)
        const nx = AV_CX - nw / 2
        const ny = bottom - nh
        ctx.fillStyle = NOTE_BG
        roundRect(ctx, nx, ny, nw, nh, 22)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(AV_CX - 9, bottom - 1)
        ctx.lineTo(AV_CX + 9, bottom - 1)
        ctx.lineTo(AV_CX, bottom + 9)
        ctx.closePath()
        ctx.lineJoin = 'round'
        ctx.fill()
        noteLines.forEach((ln, i) => {
            const by = ny + 7 + i * 29 + 14.5 + fs.note * 0.36
            drawLine(ctx, ln, AV_CX - ln.w / 2, by, fs.note, 700, NOTE_TX, fs.note * 1.1, imgs)
        })
    }

    if (showPlus) {
        ctx.fillStyle = page
        ctx.beginPath()
        ctx.arc(672, 216, 26.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = CYAN
        ctx.beginPath()
        ctx.arc(672, 216, 23, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = WHITE
        ctx.lineWidth = 4.4
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(661, 216)
        ctx.lineTo(683, 216)
        ctx.moveTo(672, 205)
        ctx.lineTo(672, 227)
        ctx.stroke()
    }

    bioLines.forEach((ln, i) => drawLine(ctx, ln, X0, BIO_BASE + i * BIO_LH, fs.bio, 400, WHITE, EWB, imgs))

    const studioText = ellipsize(probe, labels.studio, 700, fs.btn, 230)
    const ordersText = ellipsize(probe, labels.orders, 700, fs.btn, 230)
    probe.font = `700 ${fs.btn}px ${STACK}`
    const sw = Math.ceil(probe.measureText(studioText).width)
    const ow = Math.ceil(probe.measureText(ordersText).width)
    const p1w = 18 + 24 + 9 + sw + 18
    const p2x = X0 + p1w + 17
    const p2w = 19 + 24 + 9 + ow + (showDot ? 33 : 19)
    ctx.strokeStyle = PILL_LINE
    ctx.lineWidth = 1.6
    roundRect(ctx, X0, btnTop, p1w, BTN_H, BTN_H / 2)
    ctx.stroke()
    roundRect(ctx, p2x, btnTop, p2w, BTN_H, BTN_H / 2)
    ctx.stroke()
    studioIcon(ctx, X0 + 18, btnCy)
    bagIcon(ctx, p2x + 19, btnCy)
    put(ctx, studioText, X0 + 18 + 24 + 9, btnCy + 8.5, fs.btn, 700, WHITE)
    put(ctx, ordersText, p2x + 19 + 24 + 9, btnCy + 8.5, fs.btn, 700, WHITE)
    if (showDot) {
        ctx.fillStyle = RED
        ctx.beginPath()
        ctx.arc(p2x + p2w - 26, btnTop + 20, 8, 0, Math.PI * 2)
        ctx.fill()
    }

    const tiles = [{ add: true, label: labels.add }, ...stories]
    tiles.forEach((t, i) => {
        const cx = HL_CX + i * HL_STEP
        if (t.add) {
            squircle(ctx, cx, hlCy, HL_OUT - 3.5)
            ctx.strokeStyle = RING_NEW
            ctx.lineWidth = 3.5
            ctx.stroke()
            ctx.strokeStyle = WHITE
            ctx.lineWidth = 4.2
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(cx - 14, hlCy)
            ctx.lineTo(cx + 14, hlCy)
            ctx.moveTo(cx, hlCy - 14)
            ctx.lineTo(cx, hlCy + 14)
            ctx.stroke()
        } else {
            squircle(ctx, cx, hlCy, HL_OUT - 4)
            ctx.strokeStyle = RING_PHOTO
            ctx.lineWidth = 4
            ctx.stroke()
            ctx.save()
            squircle(ctx, cx, hlCy, HL_PHOTO)
            ctx.clip()
            const img = remote[i - 1]
            if (img) coverDraw(ctx, img, cx, hlCy, HL_PHOTO)
            else {
                ctx.fillStyle = '#262626'
                ctx.fillRect(cx - HL_PHOTO / 2, hlCy - HL_PHOTO / 2, HL_PHOTO, HL_PHOTO)
            }
            ctx.restore()
        }
        const text = ellipsize(probe, t.label || '', 400, fs.hl, HL_LABEL_W)
        if (text) put(ctx, text, cx, hlTop + 156, fs.hl, 400, WHITE, 'center')
    })

    const slot = (W - TAB_PAD * 2) / TABS
    for (let i = 0; i < TABS; i++) tabIcon(ctx, i, TAB_PAD + slot * (i + 0.5), tabCy, i === tab ? WHITE : TAB_GRAY)
    ctx.fillStyle = DIVIDER
    ctx.fillRect(0, hlTop + 281 - 0.5, W, 1)
    ctx.fillStyle = '#f6f6f6'
    ctx.fillRect(TAB_PAD + slot * (tab + 0.5) - 40, hlTop + 277, 80, 4)

    emptyIcon(ctx, hlTop + 385)
    titleLines.forEach((ln, i) => {
        const by = titleBase + i * 44
        drawLine(ctx, ln, W / 2 - ln.w / 2, by, fs.ttl, 700, '#f5f5f5', fs.ttl * 1.05, imgs)
    })
    ctx.fillStyle = RED
    roundRect(ctx, W / 2 - upW / 2, upTop, upW, upH, upH / 2)
    ctx.fill()
    put(ctx, upLabel, W / 2, upTop + upH / 2 + fs.upl * 0.36, fs.upl, 700, WHITE, 'center')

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
    const cfg = raw ? parse(raw) : { story: [] }

    const p = `${usedPrefix || '.'}${command || 'tiktokprofile'}`
    if (!(cfg.name || '').trim() && !(cfg.user || '').trim()) {
        return say(
            `Uso: ${p} nombre|usuario|seguidos|seguidores|me gusta|biografía|nota|insignia\nHistoria opcional: |Etiqueta>URLfoto. Deja vacíos los campos que no uses; usa \\n para saltos de línea. Envía o responde a una foto de perfil.`
        )
    }
    if (!(cfg.name || '').trim()) cfg.name = cfg.user

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ cfg, photo })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[PROFILETIKTOK]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "tiktokprofile",
    aliases: [],
    description: "Genera una maqueta de perfil de TikTok.",
    category: "maker",
    execute: handler
};
