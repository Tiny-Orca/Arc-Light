import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const background = 'https://u.pone.rs/lfkiawyg.jpg'

const W = 675
const BASE_H = 1200
const SCALE = 2
const MAX_CHARS = 1500
const MAX_LINES = 80
const FAMILY = 'IqcSans'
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
    msg: ['see u, hopefully we will meet in the next', 417],
    menu: ['Teruskan', 106],
    hint: ['Ketuk dan tahan untuk menanggapi super', 382]
}
const HINT = 'Ketuk dan tahan untuk menanggapi super'
const BAR_EMOJI = ['❤️', '😂', '😮', '😢', '😡', '👍']
const BAR_X = [80, 165, 250, 337, 422, 508]
const MENU = [
    ['Balas', 'reply'],
    ['Teruskan', 'forward'],
    ['Salin', 'copy'],
    ['Laporkan', 'report']
]

const X0 = 18
const BAR_W = 640
const BAR_H = 124
const MENU_W = 244
const ROW = 71.5
const MENU_H = ROW * MENU.length
const GAP = 21
const MAX_BUBBLE = 463
const PAD_X = 20
const PAD_T = 14
const PAD_B = 15
const LH = 30
const ICON = 36
const EMS = 56
const RED = '#ee1d52'

const MAX_BYTES = 10 * 1024 * 1024
const IMG_PAD = 5
const IMG_R = 25
const IMG_MAX_H = 620
const IMG_MIN_W = 300
const CAP_PAD_T = 8
const CAP_PAD_B = 12
const STICKER_MAX = 250
const BLOCK_GAP = 10

const BAR_TOP = 381
const TOP_SAFE = 100
const BOTTOM_SAFE = 200
const BAND = 400

const CLEAN = 'auto'
const ZONES = [
    [18, 381, 640, 124],
    [18, 526, 463, 89],
    [18, 636, 244, 286]
]
const ZONE_PAD = 22
const ZONE_FEATHER = 14
const CELL = 6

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
    try {
        return (bgBuf ??= await grab(background, 20000))
    } catch {
        throw new Error('No se pudo cargar el fondo.')
    }
}

const ICONS = {
    reply: ['M9.5 4.6 L3.4 10.7 L9.5 16.8', 'M3.8 10.7 H13.2 C18 10.7 20.6 13.6 20.6 19.4'],
    forward: ['M21.4 2.8 L2.8 10.2 L10 13.4 L13.2 20.6 Z', 'M21.4 2.8 L10 13.4'],
    copy: [
        'M16 6.8 V5.2 Q16 3 13.8 3 H5.8 Q3.6 3 3.6 5.2 V14.2 Q3.6 16.4 5.8 16.4 H7.4',
        'M9.7 7.2 H18 Q20.4 7.2 20.4 9.6 V18.6 Q20.4 21 18 21 H9.7 Q7.3 21 7.3 18.6 V9.6 Q7.3 7.2 9.7 7.2 Z'
    ],
    report: [
        'M6.2 3 H17.8 Q21 3 21 6.2 V14.4 Q21 17.6 17.8 17.6 H13.6 L9.8 21.2 V17.6 H6.2 Q3 17.6 3 14.4 V6.2 Q3 3 6.2 3 Z',
        'M12 7 V11.3'
    ]
}

function drawIcon(ctx, name, cx, cy, color) {
    ctx.save()
    ctx.translate(cx - ICON / 2, cy - ICON / 2)
    ctx.scale(ICON / 24, ICON / 24)
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 1.6
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const d of ICONS[name]) ctx.stroke(new Path2D(d))
    if (name === 'report') {
        ctx.beginPath()
        ctx.arc(12, 13.7, 1.05, 0, Math.PI * 2)
        ctx.fill()
    }
    ctx.restore()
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

function fit(ctx, [sample, target], fallback) {
    ctx.font = `100px ${STACK}`
    const v = (100 * target) / ctx.measureText(sample).width
    return Number.isFinite(v) ? Math.min(Math.max(v, 14), 42) : fallback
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

function drawEmoji(ctx, img, g, x, y, size) {
    if (img) return ctx.drawImage(img, x, y, size, size)
    ctx.save()
    ctx.font = `${size * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
    ctx.fillText(g, x, y + size * 0.82)
    ctx.restore()
}

function cover(cv, img) {
    const cx = cv.getContext('2d')
    cx.imageSmoothingQuality = 'high'
    const k = Math.max(cv.width / img.width, cv.height / img.height)
    cx.drawImage(img, (cv.width - img.width * k) / 2, (cv.height - img.height * k) / 2, img.width * k, img.height * k)
}

const inZone = (x, y) => ZONES.some(([rx, ry, rw, rh]) => x >= rx && x < rx + rw && y >= ry && y < ry + rh)

function hasUi(d) {
    let zs = 0
    let zn = 0
    let os = 0
    let on = 0
    for (let y = 150; y < BASE_H; y++) {
        for (let x = 0; x < W - 1; x++) {
            const i = (y * W + x) * 4
            const diff = Math.abs(d[i + 5] - d[i + 1])
            if (inZone(x, y)) {
                zs += diff
                zn++
            } else {
                os += diff
                on++
            }
        }
    }
    const z = zs / Math.max(zn, 1)
    const o = os / Math.max(on, 1)
    return z > 1 && z > o * 2.5
}

function buildPatch(flat) {
    const gw = Math.ceil(W / CELL)
    const gh = Math.ceil(BASE_H / CELL)
    const n = gw * gh
    const small = createCanvas(gw, gh)
    const sx = small.getContext('2d')
    sx.imageSmoothingQuality = 'high'
    sx.drawImage(flat, 0, 0, gw, gh)
    const src = sx.getImageData(0, 0, gw, gh).data

    const rects = ZONES.map(([x, y, w, h]) => [
        x - ZONE_PAD <= 0 ? -1e4 : x - ZONE_PAD,
        y - ZONE_PAD,
        x + w + ZONE_PAD >= W ? 1e4 : x + w + ZONE_PAD,
        y + h + ZONE_PAD
    ])
    const mask = new Uint8Array(n)
    const f = new Float32Array(n * 3)
    for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
            const i = y * gw + x
            const cx = (x + 0.5) * CELL
            const cy = (y + 0.5) * CELL
            mask[i] = rects.some(([x0, y0, x1, y1]) => cx > x0 && cx < x1 && cy > y0 && cy < y1) ? 1 : 0
            for (let c = 0; c < 3; c++) f[i * 3 + c] = src[i * 4 + c]
        }
    }

    for (let x = 0; x < gw; x++) {
        let y = 0
        while (y < gh) {
            if (!mask[y * gw + x]) {
                y++
                continue
            }
            let y1 = y
            while (y1 < gh && mask[y1 * gw + x]) y1++
            const a = y - 1
            const b = y1
            for (let yy = y; yy < y1; yy++) {
                for (let c = 0; c < 3; c++) {
                    const va = a >= 0 ? f[(a * gw + x) * 3 + c] : null
                    const vb = b < gh ? f[(b * gw + x) * 3 + c] : null
                    if (va === null && vb === null) continue
                    f[(yy * gw + x) * 3 + c] = va === null ? vb : vb === null ? va : va + ((vb - va) * (yy - a)) / (b - a)
                }
            }
            y = y1
        }
    }

    for (let it = 0; it < 300; it++) {
        for (let y = 0; y < gh; y++) {
            for (let x = 0; x < gw; x++) {
                const i = y * gw + x
                if (!mask[i]) continue
                const l = x > 0 ? i - 1 : i
                const r = x < gw - 1 ? i + 1 : i
                const u = y > 0 ? i - gw : i
                const d = y < gh - 1 ? i + gw : i
                for (let c = 0; c < 3; c++) f[i * 3 + c] = (f[l * 3 + c] + f[r * 3 + c] + f[u * 3 + c] + f[d * 3 + c]) / 4
            }
        }
    }

    const fill = createCanvas(gw, gh)
    const fx = fill.getContext('2d')
    const fi = fx.getImageData(0, 0, gw, gh)
    for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) fi.data[i * 4 + c] = f[i * 3 + c]
        fi.data[i * 4 + 3] = 255
    }
    fx.putImageData(fi, 0, 0)

    const up = createCanvas(W, BASE_H)
    const ux = up.getContext('2d')
    ux.imageSmoothingQuality = 'high'
    ux.drawImage(fill, 0, 0, W, BASE_H)
    const pd = ux.getImageData(0, 0, W, BASE_H)
    for (let y = 0; y < BASE_H; y++) {
        for (let x = 0; x < W; x++) {
            let a = 0
            for (const [x0, y0, x1, y1] of rects) {
                const m = Math.min(x - x0, x1 - x, y - y0, y1 - y)
                if (m > 0) a = Math.max(a, Math.min(1, m / ZONE_FEATHER))
            }
            pd.data[(y * W + x) * 4 + 3] = Math.round(a * 255)
        }
    }
    ux.putImageData(pd, 0, 0)
    return up
}

function buildPlate(img) {
    const plate = createCanvas(W * SCALE, BASE_H * SCALE)
    cover(plate, img)
    if (CLEAN === false) return plate
    const flat = createCanvas(W, BASE_H)
    cover(flat, img)
    if (CLEAN === 'auto' && !hasUi(flat.getContext('2d').getImageData(0, 0, W, BASE_H).data)) return plate
    plate.getContext('2d').drawImage(buildPatch(flat), 0, 0, W * SCALE, BASE_H * SCALE)
    return plate
}

function card(ctx, x, y, w, h, r, fill, shadow) {
    ctx.save()
    if (shadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.13)'
        ctx.shadowBlur = 24 * SCALE
        ctx.shadowOffsetY = 4 * SCALE
    }
    ctx.fillStyle = fill
    roundRect(ctx, x, y, w, h, r)
    ctx.fill()
    ctx.restore()
}

function outline(ctx, x, y, w, h, r = 30) {
    ctx.strokeStyle = 'rgba(200,200,206,0.9)'
    ctx.lineWidth = 1.5
    roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r)
    ctx.stroke()
}

function roundRectC(ctx, x, y, w, h, [tl, tr, br, bl]) {
    ctx.beginPath()
    ctx.moveTo(x + tl, y)
    ctx.lineTo(x + w - tr, y)
    ctx.arcTo(x + w, y, x + w, y + tr, tr)
    ctx.lineTo(x + w, y + h - br)
    ctx.arcTo(x + w, y + h, x + w - br, y + h, br)
    ctx.lineTo(x + bl, y + h)
    ctx.arcTo(x, y + h, x, y + h - bl, bl)
    ctx.lineTo(x, y + tl)
    ctx.arcTo(x, y, x + tl, y, tl)
    ctx.closePath()
}

function fitBox(w, h, maxW, maxH, minW = 0) {
    let k = Math.min(maxW / w, maxH / h, 4)
    if (w * k < minW) k = Math.min(minW / w, maxH / h, 4)
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]
}

async function render({ text, media }) {
    await loadFonts()

    const bg = await loadImage(await getBg()).catch(() => {
        throw new Error('No se pudo cargar el fondo.')
    })
    if (!bg.width || !bg.height || bg.width * bg.height > 25000000) throw new Error('Dimensiones del fondo no válidas.')

    let pic = null
    if (media) {
        pic = await loadImage(media.buf).catch(() => {
            throw new Error(media.sticker ? 'Sticker no válido.' : 'Imagen no válida.')
        })
        if (!pic.width || !pic.height || pic.width * pic.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')
    }

    const probe = createCanvas(8, 8).getContext('2d')
    const msgFs = fit(probe, REF.msg, 22)
    const menuFs = fit(probe, REF.menu, 22)
    const hintFs = fit(probe, REF.hint, 18)
    const msgFont = `${msgFs}px ${STACK}`
    const menuFont = `${menuFs}px ${STACK}`
    const hintFont = `${hintFs}px ${STACK}`
    const EW = msgFs * 1.18

    probe.font = msgFont
    const spaceW = probe.measureText(' ').width
    const layout = (str, maxW) => {
        probe.font = msgFont
        const out = []
        for (const para of str.replace(/\r/g, '').split('\n')) out.push(...wrap(probe, tokenize(probe, para, spaceW, EW), maxW))
        if (out.length > MAX_LINES) throw new Error(`El texto supera las ${MAX_LINES} líneas.`)
        return out
    }

    const imgs = new Map()
    const allLines = []

    const drawLines = (c, lines, x0, top) => {
        c.font = msgFont
        c.fillStyle = '#111111'
        lines.forEach((ln, i) => {
            const by = top + i * LH + LH / 2 + msgFs * 0.35
            let x = x0
            for (const t of ln.items) {
                if (t.k === 'w') c.fillText(t.s, x, by)
                else if (t.k === 'e') drawEmoji(c, imgs.get(t.s), t.s, x, by - EW * 0.8, EW)
                x += t.w
            }
        })
    }

    const textBlock = str => {
        const lines = layout(str, MAX_BUBBLE - PAD_X * 2)
        allLines.push(...lines)
        const widest = lines.reduce((a, l) => Math.max(a, l.w), 0)
        const bw = Math.min(MAX_BUBBLE, Math.max(64, Math.ceil(widest + PAD_X * 2)))
        const bh = PAD_T + lines.length * LH + PAD_B
        return {
            h: bh,
            draw: (c, y) => {
                card(c, X0, y, bw, bh, 30, 'rgba(255,255,255,0.97)', false)
                outline(c, X0, y, bw, bh)
                drawLines(c, lines, X0 + PAD_X, y + PAD_T)
            }
        }
    }

    const imageBlock = str => {
        const [iw, ih] = fitBox(pic.width, pic.height, MAX_BUBBLE - IMG_PAD * 2, IMG_MAX_H, IMG_MIN_W)
        const bw = iw + IMG_PAD * 2
        const lines = str ? layout(str, bw - PAD_X * 2) : []
        allLines.push(...lines)
        const capTop = IMG_PAD + ih + CAP_PAD_T
        const bh = lines.length ? capTop + lines.length * LH + CAP_PAD_B : IMG_PAD * 2 + ih
        return {
            h: bh,
            draw: (c, y) => {
                card(c, X0, y, bw, bh, 30, 'rgba(255,255,255,0.97)', false)
                outline(c, X0, y, bw, bh)
                const rb = lines.length ? 12 : IMG_R
                c.save()
                roundRectC(c, X0 + IMG_PAD, y + IMG_PAD, iw, ih, [IMG_R, IMG_R, rb, rb])
                c.clip()
                c.drawImage(pic, X0 + IMG_PAD, y + IMG_PAD, iw, ih)
                c.restore()
                if (lines.length) drawLines(c, lines, X0 + PAD_X, y + capTop)
            }
        }
    }

    const blocks = []
    if (pic && media.sticker) {
        const [sw, sh] = fitBox(pic.width, pic.height, STICKER_MAX, STICKER_MAX)
        blocks.push({ h: sh, draw: (c, y) => c.drawImage(pic, X0, y, sw, sh) })
        if (text) blocks.push(textBlock(text))
    } else if (pic) blocks.push(imageBlock(text))
    else blocks.push(textBlock(text))

    const msgH = blocks.reduce((a, b) => a + b.h, 0) + BLOCK_GAP * (blocks.length - 1)

    const stackH = BAR_H + GAP + msgH + GAP + MENU_H
    let barY = BAR_TOP
    let H = BASE_H
    if (barY + stackH + BOTTOM_SAFE > H) {
        barY = Math.max(TOP_SAFE, H - BOTTOM_SAFE - stackH)
        if (barY + stackH + BOTTOM_SAFE > H) H = Math.ceil(barY + stackH + BOTTOM_SAFE)
    }
    const msgY = barY + BAR_H + GAP
    const menuY = msgY + msgH + GAP

    const wanted = new Set(BAR_EMOJI)
    for (const l of allLines) for (const t of l.items) if (t.k === 'e') wanted.add(t.s)
    await Promise.all([...wanted].map(async g => imgs.set(g, await loadEmoji(g))))

    const plate = buildPlate(bg)

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    ctx.drawImage(plate, 0, 0, W, BASE_H)
    for (let y = BASE_H, k = 0; y < H; y += BAND, k++) {
        ctx.save()
        if (k % 2 === 0) {
            ctx.translate(0, y + BAND)
            ctx.scale(1, -1)
        } else ctx.translate(0, y)
        ctx.drawImage(plate, 0, (BASE_H - BAND) * SCALE, W * SCALE, BAND * SCALE, 0, 0, W, BAND)
        ctx.restore()
    }

    card(ctx, X0, barY, BAR_W, BAR_H, BAR_H / 2, 'rgba(255,255,255,0.95)', true)
    ctx.font = hintFont
    ctx.fillStyle = '#8b8b90'
    ctx.textAlign = 'center'
    ctx.fillText(HINT, X0 + BAR_W / 2, barY + 24 + hintFs * 0.35)
    ctx.textAlign = 'left'
    const ecy = barY + 74
    BAR_EMOJI.forEach((g, i) => drawEmoji(ctx, imgs.get(g), g, BAR_X[i] - EMS / 2, ecy - EMS / 2, EMS))
    ctx.strokeStyle = '#7b7b80'
    ctx.lineWidth = 2.8
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(592 - 17, ecy)
    ctx.lineTo(592 + 17, ecy)
    ctx.moveTo(592, ecy - 17)
    ctx.lineTo(592, ecy + 17)
    ctx.stroke()

    let cy0 = msgY
    for (const b of blocks) {
        b.draw(ctx, cy0)
        cy0 += b.h + BLOCK_GAP
    }

    card(ctx, X0, menuY, MENU_W, MENU_H, 24, 'rgba(248,248,248,0.96)', true)
    ctx.save()
    roundRect(ctx, X0, menuY, MENU_W, MENU_H, 24)
    ctx.clip()
    ctx.fillStyle = 'rgba(60,60,67,0.22)'
    for (let i = 1; i < MENU.length; i++) ctx.fillRect(X0, menuY + ROW * i - 0.5, MENU_W, 1)
    ctx.restore()
    MENU.forEach(([label, icon], i) => {
        const cy = menuY + ROW * (i + 0.5)
        const color = icon === 'report' ? RED : '#111111'
        ctx.font = menuFont
        ctx.fillStyle = color
        ctx.fillText(label, X0 + 26, cy + menuFs * 0.36)
        drawIcon(ctx, icon, X0 + 197, cy, color)
    })

    return canvas.encode('png')
}

function kindOf(msg) {
    if (!msg) return null
    const mime = msg.mimetype || msg.msg?.mimetype || ''
    if (msg.type === 'stickerMessage' || msg.message?.stickerMessage || mime === 'image/webp') return 'sticker'
    if (mime.startsWith('image/') || msg.type === 'imageMessage' || msg.message?.imageMessage) return 'image'
    return null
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

    const own = kindOf(m)
    const quoted = kindOf(m.quoted)
    const source = own ? m : quoted ? m.quoted : null
    const kind = own || quoted

    let raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    if (!raw && m.quoted && source !== m) raw = (m.quoted.body || m.quoted.caption || '').trim()

    const p = `${usedPrefix || '.'}${command || 'iphonephoto'}`
    if (!raw && !source) return say(`Uso: ${p} texto (o responde a una foto, sticker o mensaje).`)
    if (raw.length > MAX_CHARS) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El texto admite hasta ${MAX_CHARS} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const media = source ? { buf: await getMedia(bot, source), sticker: kind === 'sticker' } : null
        const image = await render({ text: raw, media })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[IQC5]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "iphonephoto",
    aliases: [],
    description: "Genera una burbuja de chat de iPhone con texto o multimedia.",
    category: "maker",
    execute: handler
};
