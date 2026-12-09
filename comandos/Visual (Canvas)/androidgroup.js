import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const background = 'https://u.pone.rs/viumxytc.jpg'

const W = 720
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_NAME = 100
const MAX_BIO = 2048
const MAX_MEMBERS = 9999999
const MAX_NAME_LINES = 3
const MAX_DESC_LINES = 3
const FAMILY = 'WaSans'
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
    name: [400, 'Prkitiw', 135],
    sub: [400, 'Grup · 1 anggota', 165],
    desc: [400, 'Having fun', 143],
    btn: [400, 'Bagikan', 85],
    tab: [400, 'Pengaturan', 138],
    row: [400, '1 anggota', 116]
}

const PAGE = '#0b1014'
const TEXT = '#e9edef'
const MUTED = '#8696a0'
const BTN = '#22292d'
const BTN_OFF = '#1b2125'
const DIM = '#3a464d'
const DIM_TX = '#35414a'
const DIV = '#1f282d'
const GREEN = '#21a85b'
const AV_BG = '#0a2a2d'
const AV_FG = '#7fd4c9'

const AV_CX = 360
const AV_CY = 123
const AV_R = 112
const NAME_CY = 306
const NAME_MAXW = 600
const DESC_MAXW = 600
const BTN_W = 120
const BTN_H = 90
const BTN_XS = [51, 217, 383, 549]
const BTN_LABELS = ['Call', 'Status', 'Share', 'Search']
const TAB_LABELS = ['Members', 'Media', 'Settings']
const TAB_STEP = 186
const PENCIL = 22
const PENCIL_GAP = 11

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

const fmtCount = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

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

let bgBuf = null
async function getBg() {
    return (bgBuf ??= await grab(background, 20000))
}

function sampleBg(bg) {
    if (!bg) return { color: PAGE, wall: false }
    const N = 160
    const cx = createCanvas(N, N).getContext('2d')
    cx.drawImage(bg, 0, 0, N, N)
    const d = cx.getImageData(0, 0, N, N).data
    const bins = new Map()
    let bright = 0
    for (let i = 0; i < d.length; i += 4) {
        const r = d[i]
        const g = d[i + 1]
        const b = d[i + 2]
        if (0.2126 * r + 0.7152 * g + 0.0722 * b > 45) bright++
        const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
        let e = bins.get(k)
        if (!e) bins.set(k, (e = { n: 0, r: 0, g: 0, b: 0 }))
        e.n++
        e.r += r
        e.g += g
        e.b += b
    }
    let top = null
    for (const e of bins.values()) if (!top || e.n > top.n) top = e
    const r = top.r / top.n
    const g = top.g / top.n
    const b = top.b / top.n
    const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b <= 70
    return {
        color: dark ? `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})` : PAGE,
        wall: dark && bright / (N * N) < 0.004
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

function truncateLine(ctx, ln, fs, emojiW, maxW, more) {
    ctx.font = `400 ${fs}px ${STACK}`
    const spaceW = ctx.measureText(' ').width
    const moreW = more ? ctx.measureText(more).width + spaceW : 0
    const chars = [...seg.segment(ln.items.map(t => t.s).join(''))].map(s => s.segment)
    for (;;) {
        const toks = tokenize(ctx, chars.join('').trimEnd() + '…', spaceW, emojiW)
        const w = toks.reduce((a, t) => a + t.w, 0) + moreW
        if (w <= maxW || !chars.length) {
            if (more) toks.push({ k: 's', s: ' ', w: spaceW }, { k: 'm', s: more, w: moreW - spaceW })
            return { items: toks, w }
        }
        chars.pop()
    }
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
    ctx.fillStyle = TEXT
    ctx.font = `${size * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
    ctx.fillText(g, x, y + size * 0.82)
    ctx.restore()
}

function strokeAt(ctx, x, y, d, color, width) {
    ctx.save()
    ctx.translate(x, y)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(d))
    ctx.restore()
}

function fillAt(ctx, x, y, d, color) {
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = color
    ctx.fill(new Path2D(d))
    ctx.restore()
}

function pencil(ctx, x, cy) {
    ctx.save()
    ctx.translate(x + PENCIL / 2, cy)
    ctx.scale(1.2, 1.2)
    ctx.translate(-12, -12)
    ctx.fillStyle = GREEN
    ctx.fill(
        new Path2D(
            'M3 17.25 V21 H6.75 L17.81 9.94 L14.06 6.19 Z M20.71 7.04 C21.1 6.65 21.1 6.02 20.71 5.63 L18.37 3.29 C17.98 2.9 17.35 2.9 16.96 3.29 L15.13 5.12 L18.88 8.87 Z'
        )
    )
    ctx.restore()
}

function drawLine(ctx, ln, x0, by, fs, color, emojiW, imgs) {
    let x = x0
    for (const t of ln.items) {
        if (t.k === 'w') put(ctx, t.s, x, by, fs, color)
        else if (t.k === 'm') put(ctx, t.s, x, by, fs, GREEN)
        else if (t.k === 'e') drawEmoji(ctx, imgs.get(t.s), t.s, x, by - emojiW * 0.8, emojiW)
        else if (t.k === 'p') pencil(ctx, x, by - fs * 0.36)
        x += t.w
    }
}

function backArrow(ctx, cx, cy) {
    strokeAt(ctx, cx, cy, 'M15 0 H-15 M0 -14 L-15 0 L0 14', TEXT, 4.2)
}

function qrIcon(ctx, cx, cy) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = TEXT
    ctx.fillStyle = TEXT
    ctx.lineWidth = 3.4
    for (const [x, y] of [[-17, -17], [3, -17], [-17, 3]]) {
        roundRect(ctx, x, y, 14, 14, 3)
        ctx.stroke()
        ctx.fillRect(x + 5, y + 5, 4, 4)
    }
    for (const [x, y, s] of [[3, 3, 5], [12, 3, 5], [3, 12, 5], [12, 12, 5]]) ctx.fillRect(x, y, s, s)
    ctx.restore()
}

function kebab(ctx, cx, cy) {
    ctx.fillStyle = TEXT
    for (const dy of [-13, 0, 13]) {
        ctx.beginPath()
        ctx.arc(cx, cy + dy, 3.8, 0, Math.PI * 2)
        ctx.fill()
    }
}

function groupIcon(ctx, cx, cy) {
    fillAt(ctx, cx, cy, 'M18 -36 A17 17 0 1 0 18 -2 A17 17 0 1 0 18 -36 Z', AV_FG)
    fillAt(ctx, cx, cy, 'M7 36 Q-2 36 -2 27 Q-2 10 22 10 Q47 10 47 27 Q47 36 38 36 Z', AV_FG)
    const head = 'M-18 -37 A22 22 0 1 0 -18 7 A22 22 0 1 0 -18 -37 Z'
    const body = 'M-40 36 Q-49 36 -49 27 Q-49 4 -13 4 Q23 4 23 27 Q23 36 14 36 Z'
    strokeAt(ctx, cx, cy, head, AV_BG, 8)
    strokeAt(ctx, cx, cy, body, AV_BG, 8)
    fillAt(ctx, cx, cy, head, AV_FG)
    fillAt(ctx, cx, cy, body, AV_FG)
}

function videoIcon(ctx, cx, cy, color) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 3.4
    ctx.lineJoin = 'round'
    roundRect(ctx, -26, -11, 26, 22, 5)
    ctx.stroke()
    ctx.fill(new Path2D('M4 -4 L14 -10 V10 L4 4 Z'))
    ctx.stroke(new Path2D('M4 -4 L14 -10 V10 L4 4 Z'))
    ctx.restore()
    strokeAt(ctx, cx + 24, cy, 'M-4 -2.5 L0 2.5 L4 -2.5', color, 2.6)
}

function statusIcon(ctx, cx, cy) {
    const gap = (26 * Math.PI) / 180
    const mid = -Math.PI / 4
    ctx.save()
    ctx.translate(cx - 1, cy + 1)
    ctx.strokeStyle = TEXT
    ctx.lineWidth = 3.4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(0, 0, 16, mid + gap, mid - gap + Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, 7.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
    strokeAt(ctx, cx + 15.5, cy - 15.5, 'M-6 0 H6 M0 -6 V6', TEXT, 3.2)
}

function shareIcon(ctx, cx, cy) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = TEXT
    ctx.lineWidth = 3.2
    for (const [x, y] of [[-13, 0], [13, -14], [13, 14]]) {
        ctx.beginPath()
        ctx.arc(x, y, 5, 0, Math.PI * 2)
        ctx.stroke()
    }
    ctx.restore()
    strokeAt(ctx, cx, cy, 'M-9 -2.6 L8.6 -11.6 M-9 2.6 L8.6 11.6', TEXT, 3.2)
}

function searchIcon(ctx, cx, cy, color, k = 1) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(k, k)
    ctx.strokeStyle = color
    ctx.lineWidth = 3.4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(-3, -3, 10.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.stroke(new Path2D('M5 5 L14 14'))
    ctx.restore()
}

function parseInput(raw) {
    const parts = raw.replace(/\r/g, '').split('|').map(p => p.trim())
    const name = (parts[0] || '').replace(/\\n/g, ' ').replace(/\s*\n\s*/g, ' ').trim()
    let members = parseInt((parts[1] || '').replace(/[^\d]/g, ''), 10)
    if (!Number.isFinite(members) || members < 1) members = 1
    members = Math.min(members, MAX_MEMBERS)
    const bio = (parts[2] || '').replace(/\\n/g, '\n').trim()
    const pencilOn = !OFF.test((parts[3] || '').trim())
    return { name, members, bio, pencil: pencilOn }
}

async function render({ cfg, photo }) {
    await loadFonts()

    if (cfg.name.length > MAX_NAME) throw new Error(`El nombre del grupo admite hasta ${MAX_NAME} caracteres.`)
    if (cfg.bio.length > MAX_BIO) throw new Error(`La biografía admite hasta ${MAX_BIO} caracteres.`)

    let pic = null
    if (photo) {
        pic = await loadImage(photo).catch(() => {
            throw new Error('Foto no válida.')
        })
        if (!pic.width || !pic.height || pic.width * pic.height > 25000000) throw new Error('Dimensiones de la foto no válidas.')
    }

    const bg = await getBg().then(b => loadImage(b)).catch(() => null)
    const page = sampleBg(bg)

    const count = fmtCount(cfg.members)
    const subText = `Group · ${count} members`
    const rowText = `${count} members`

    await loadFallbacks([cfg.name, cfg.bio, subText].join('\n'))

    const probe = createCanvas(8, 8).getContext('2d')
    const fs = {
        name: fit(probe, REF.name, 45),
        sub: fit(probe, REF.sub, 23),
        desc: fit(probe, REF.desc, 28),
        btn: fit(probe, REF.btn, 23),
        tab: fit(probe, REF.tab, 26),
        row: fit(probe, REF.row, 25)
    }
    const NLH = Math.round(fs.name * 1.22)
    const DLH = Math.round(fs.desc * 1.3)
    const EWN = fs.name * 1.1
    const EWD = fs.desc * 1.15

    let nameLines = layout(probe, cfg.name, fs.name, EWN, NAME_MAXW)
    if (nameLines.length > MAX_NAME_LINES) {
        nameLines = nameLines.slice(0, MAX_NAME_LINES)
        nameLines[MAX_NAME_LINES - 1] = truncateLine(probe, nameLines[MAX_NAME_LINES - 1], fs.name, EWN, NAME_MAXW, '')
    }

    let descLines = []
    let showPencil = false
    if (cfg.bio) {
        const plain = layout(probe, cfg.bio, fs.desc, EWD, DESC_MAXW)
        if (plain.length > MAX_DESC_LINES) {
            descLines = plain.slice(0, MAX_DESC_LINES)
            descLines[MAX_DESC_LINES - 1] = truncateLine(probe, descLines[MAX_DESC_LINES - 1], fs.desc, EWD, DESC_MAXW, 'selengkapnya')
        } else {
            descLines = plain
            if (cfg.pencil) {
                const tail = [{ k: 's', s: ' ', w: PENCIL_GAP }, { k: 'p', s: '', w: PENCIL }]
                const withPencil = layout(probe, cfg.bio, fs.desc, EWD, DESC_MAXW, tail)
                if (withPencil.length <= MAX_DESC_LINES) {
                    descLines = withPencil
                    showPencil = true
                }
            }
        }
    }

    const nameTop = NAME_CY - NLH / 2
    const nameBottom = nameTop + nameLines.length * NLH
    const subCy = nameBottom + 25
    const descTop = subCy + 33
    const btnTop = descLines.length ? descTop + descLines.length * DLH + 39 : subCy + 66
    const rowCy = btnTop + 331
    const H = Math.ceil(btnTop + 386)

    const wanted = new Set()
    for (const l of [...nameLines, ...descLines]) for (const t of l.items) if (t.k === 'e') wanted.add(t.s)
    const imgs = new Map()
    await Promise.all([...wanted].map(async g => imgs.set(g, await loadEmoji(g))))

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    ctx.fillStyle = page.color
    ctx.fillRect(0, 0, W, H)
    if (bg && page.wall) coverDraw(ctx, bg, 0, 0, W, H)

    backArrow(ctx, 45, 41)
    qrIcon(ctx, 600, 41)
    kebab(ctx, 678, 41)

    ctx.save()
    ctx.beginPath()
    ctx.arc(AV_CX, AV_CY, AV_R, 0, Math.PI * 2)
    ctx.clip()
    if (pic) coverDraw(ctx, pic, AV_CX - AV_R, AV_CY - AV_R, AV_R * 2, AV_R * 2)
    else {
        ctx.fillStyle = AV_BG
        ctx.fillRect(AV_CX - AV_R, AV_CY - AV_R, AV_R * 2, AV_R * 2)
        groupIcon(ctx, AV_CX, AV_CY)
    }
    ctx.restore()

    nameLines.forEach((ln, i) => {
        const by = nameTop + i * NLH + NLH / 2 + fs.name * 0.36
        drawLine(ctx, ln, W / 2 - ln.w / 2, by, fs.name, TEXT, EWN, imgs)
    })

    const subDraw = ellipsize(probe, subText, fs.sub, W - 60)
    put(ctx, subDraw, W / 2, subCy + fs.sub * 0.36, fs.sub, MUTED, 'center')

    descLines.forEach((ln, i) => {
        const by = descTop + i * DLH + DLH / 2 + fs.desc * 0.36
        drawLine(ctx, ln, W / 2 - ln.w / 2, by, fs.desc, MUTED, EWD, imgs)
    })

    BTN_XS.forEach((x, i) => {
        const off = i === 0
        ctx.fillStyle = off ? BTN_OFF : BTN
        roundRect(ctx, x, btnTop, BTN_W, BTN_H, BTN_H / 2)
        ctx.fill()
        const cx = x + BTN_W / 2
        const cy = btnTop + BTN_H / 2
        if (i === 0) videoIcon(ctx, cx - 5, cy, off ? DIM : TEXT)
        else if (i === 1) statusIcon(ctx, cx, cy)
        else if (i === 2) shareIcon(ctx, cx, cy)
        else searchIcon(ctx, cx, cy, TEXT)
        put(ctx, BTN_LABELS[i], cx, btnTop + 122 + fs.btn * 0.36, fs.btn, off ? DIM_TX : TEXT, 'center')
    })

    ctx.fillStyle = DIV
    ctx.fillRect(0, btnTop + 175, W, 1.6)

    const tabCy = btnTop + 237
    TAB_LABELS.forEach((label, i) => {
        const cx = W / 2 + (i - 1) * TAB_STEP
        put(ctx, label, cx, tabCy + fs.tab * 0.36, fs.tab, i === 0 ? TEXT : MUTED, 'center')
        if (i === 0) {
            probe.font = `400 ${fs.tab}px ${STACK}`
            const tw = Math.ceil(probe.measureText(label).width)
            ctx.fillStyle = GREEN
            roundRect(ctx, cx - tw / 2, btnTop + 277, tw, 5, 2.5)
            ctx.fill()
        }
    })

    const rowDraw = ellipsize(probe, rowText, fs.row, W - 140)
    put(ctx, rowDraw, 31, rowCy + fs.row * 0.36, fs.row, MUTED)
    searchIcon(ctx, 672, rowCy + 2, MUTED, 0.9)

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

    const p = `${usedPrefix || '.'}${command || 'androidgroup'}`
    if (!cfg.name) {
        return say(
            `Uso: ${p} nombre|miembros|biografía|edición\nMiembros debe ser un número; biografía opcional (\\n para saltos de línea). Usa off para ocultar el icono de edición. Envía o responde a una foto de grupo; si no, se usa el icono predeterminado.`
        )
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ cfg, photo })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[GRUPWAANDRO]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "androidgroup",
    aliases: [],
    description: "Genera una pantalla de información de grupo de WhatsApp en Android.",
    category: "maker",
    execute: handler
};
