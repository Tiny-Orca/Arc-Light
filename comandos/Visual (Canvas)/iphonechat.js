import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const background = 'https://u.pone.rs/yyovtuyk.jpg'

const W = 736
const BASE_H = 1308
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_CHARS = 1500
const X0 = 30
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

const REF = { msg: ['dibilang cakep ya emang bang', 379], menu: ['Beri bintang', 150], time: ['21.35', 51] }
const BAR_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏', '👏']
const MENU = [
    ['Balas', 'reply'],
    ['Teruskan', 'forward'],
    ['Salin', 'copy'],
    ['Beri bintang', 'star'],
    ['Hapus', 'trash'],
    ['Lainnya...', 'more']
]

const BAR_W = 603
const BAR_H = 100
const MENU_W = 457
const MENU_H = 475
const ROW = 77.2
const BAND = 13
const GAP_TOP = 24
const GAP_BOTTOM = 25
const MAX_BUBBLE = 603
const PAD_L = 18
const PAD_R = 17
const PAD_T = 10
const PAD_B = 9
const LH = 36
const TIME_GAP = 20
const ICON = 34
const RED = '#eb7a88'

const PHOTO_LUMA = 80
const PHOTO_DIM_MIN = 0.15
const PHOTO_DIM_MAX = 0.6
const BLUR_PHOTO = true
const BLUR_RADIUS = 5
const BLUR_PLATE = 2

const WALL_LUM = 30
const GREEN_FULL = 22.5
const GRAY_BUBBLES = [[28, 845, 566, 1100, 50], [28, 1090, 566, 1166, 62]]
const GRAY_BLUR = 4

const BAR_TOP = 398
const BG_UI = [[30, 398, 603, 100], [30, 522, 485, 91], [30, 638, 457, 475]]
const MENU_ZONE = 4
const BG_UI_PAD = 10
const BG_CELL = 8
const MID_SRC_X = 500
const MID_BOTTOM = 842
const MID_MIN_X = 100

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

let defaultBg = null
async function getDefaultBg() {
    try {
        return (defaultBg ??= await grab(background, 20000))
    } catch {
        throw new Error('No se pudo cargar el fondo.')
    }
}

const star = (() => {
    const p = []
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 4.7 : 11
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        p.push(`${i ? 'L' : 'M'}${(12 + r * Math.cos(a)).toFixed(2)} ${(12.9 + r * Math.sin(a)).toFixed(2)}`)
    }
    return p.join(' ') + ' Z'
})()

const ICONS = {
    reply: ['M9.6 3.4 L1.8 11.2 L9.6 19 V14.6 C15.2 14.6 19.2 16.2 22 21.2 C21.6 12.8 17 8.2 9.6 8.2 Z'],
    copy: [
        'M5.2 8.2 H12.8 Q15.2 8.2 15.2 10.6 V19.6 Q15.2 22 12.8 22 H5.2 Q2.8 22 2.8 19.6 V10.6 Q2.8 8.2 5.2 8.2 Z',
        'M8.4 8.2 V4.8 Q8.4 2.4 10.8 2.4 H18 Q20.4 2.4 20.4 4.8 V14.6 Q20.4 17 18 17 H15.4'
    ],
    star: [star],
    trash: [
        'M3.5 6.6 H20.5',
        'M8.8 6.6 V4.4 Q8.8 2.6 10.6 2.6 H13.4 Q15.2 2.6 15.2 4.4 V6.6',
        'M5.4 6.6 L6.3 19.6 Q6.4 21.6 8.4 21.6 H15.6 Q17.6 21.6 17.7 19.6 L18.6 6.6',
        'M10 10.4 V17.6 M14 10.4 V17.6'
    ],
    more: ['M21.6 12 A9.6 9.6 0 1 1 2.4 12 A9.6 9.6 0 1 1 21.6 12 Z']
}

function drawIcon(ctx, name, cx, cy, color) {
    ctx.save()
    ctx.translate(cx - ICON / 2, cy - ICON / 2)
    ctx.scale(ICON / 24, ICON / 24)
    if (name === 'forward') {
        ctx.translate(24, 0)
        ctx.scale(-1, 1)
    }
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 1.65
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const d of ICONS[name === 'forward' ? 'reply' : name]) ctx.stroke(new Path2D(d))
    if (name === 'more') {
        for (const x of [7.8, 12, 16.2]) {
            ctx.beginPath()
            ctx.arc(x, 12, 1.3, 0, Math.PI * 2)
            ctx.fill()
        }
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
    return Number.isFinite(v) ? Math.min(Math.max(v, 16), 42) : fallback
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

function drawCover(ctx, img, w, h) {
    const k = Math.max(w / img.width, h / img.height)
    ctx.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k)
}

function photoDim(cv) {
    const t = createCanvas(16, 16).getContext('2d')
    t.imageSmoothingQuality = 'high'
    t.drawImage(cv, 0, 0, 16, 16)
    const d = t.getImageData(0, 0, 16, 16).data
    let l = 0
    for (let i = 0; i < d.length; i += 4) l += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    l /= 256
    return Math.min(PHOTO_DIM_MAX, Math.max(PHOTO_DIM_MIN, 1 - PHOTO_LUMA / Math.max(l, 1)))
}

function blurPass(src, dst, w, h, r, horizontal) {
    const len = horizontal ? w : h
    const outer = horizontal ? h : w
    const step = horizontal ? 4 : w * 4
    const lineStep = horizontal ? w * 4 : 4
    const div = r * 2 + 1
    for (let o = 0; o < outer; o++) {
        const base = o * lineStep
        for (let c = 0; c < 3; c++) {
            let sum = 0
            for (let k = -r; k <= r; k++) sum += src[base + Math.min(Math.max(k, 0), len - 1) * step + c]
            for (let i = 0; i < len; i++) {
                dst[base + i * step + c] = sum / div
                sum += src[base + Math.min(i + r + 1, len - 1) * step + c] - src[base + Math.max(i - r, 0) * step + c]
            }
        }
    }
}

function blurCanvas(cv, w, h, r) {
    if (!r) return cv
    const sw = Math.max(8, Math.ceil(w / 4))
    const sh = Math.max(8, Math.ceil(h / 4))
    const small = createCanvas(sw, sh)
    const sx = small.getContext('2d')
    sx.imageSmoothingQuality = 'high'
    sx.drawImage(cv, 0, 0, sw, sh)
    const px = sx.getImageData(0, 0, sw, sh)
    const a = Float32Array.from(px.data)
    const b = new Float32Array(a.length)
    for (let i = 0; i < 3; i++) {
        blurPass(a, b, sw, sh, r, true)
        blurPass(b, a, sw, sh, r, false)
    }
    for (let i = 0; i < a.length; i++) px.data[i] = a[i]
    sx.putImageData(px, 0, 0)
    const up = createCanvas(w, h)
    const ux = up.getContext('2d')
    ux.imageSmoothingQuality = 'high'
    ux.drawImage(small, 0, 0, w, h)
    return up
}

const clamp01 = v => Math.min(1, Math.max(0, v))

function cleanPlate(img) {
    const gw = Math.round(W / BG_CELL)
    const gh = Math.max(8, Math.round((gw * img.height) / img.width))
    const grid = createCanvas(gw, gh)
    const gx = grid.getContext('2d')
    gx.imageSmoothingQuality = 'high'
    gx.drawImage(img, 0, 0, gw, gh)
    const im = gx.getImageData(0, 0, gw, gh)
    const d = im.data
    const n = gw * gh
    const cxOf = x => ((x + 0.5) / gw) * W
    const cyOf = y => ((y + 0.5) / gh) * BASE_H

    for (let i = 0; i < n; i++) {
        const o = i * 4
        const k = clamp01((d[o + 1] - (d[o] + d[o + 2]) / 2) / 4)
        for (let c = 0; c < 3; c++) d[o + c] = WALL_LUM + (d[o + c] - WALL_LUM) * k
    }

    const zone = new Uint8Array(n)
    for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
            const X = cxOf(x)
            const Y = cyOf(y)
            let z = 0
            BG_UI.forEach(([rx, ry, rw, rh], i) => {
                if (X > rx && X < rx + rw && Y > ry && Y < ry + rh) z = 2 + i
                else if (z === 0 && X > rx - BG_UI_PAD && X < rx + rw + BG_UI_PAD && Y > ry - BG_UI_PAD && Y < ry + rh + BG_UI_PAD) z = 1
            })
            zone[y * gw + x] = z
        }
    }

    for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
            if (zone[y * gw + x] !== 1) continue
            let best = -1
            let bd = 1e9
            for (let dy = -3; dy <= 3; dy++) {
                for (let dx = -3; dx <= 3; dx++) {
                    const yy = y + dy
                    const xx = x + dx
                    if (yy < 0 || yy >= gh || xx < 0 || xx >= gw || zone[yy * gw + xx] !== 0) continue
                    const dist = dx * dx + dy * dy
                    if (dist < bd) {
                        bd = dist
                        best = yy * gw + xx
                    }
                }
            }
            const o = (y * gw + x) * 4
            for (let c = 0; c < 3; c++) d[o + c] = best < 0 ? WALL_LUM : d[best * 4 + c]
        }
    }

    const colR = Math.floor((MID_SRC_X / W) * gw)
    for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
            const z = zone[y * gw + x]
            if (z < 2) continue
            const copy = z === MENU_ZONE && cyOf(y) <= MID_BOTTOM && cxOf(x) >= MID_MIN_X
            const o = (y * gw + x) * 4
            const s = (y * gw + colR) * 4
            for (let c = 0; c < 3; c++) d[o + c] = copy ? d[s + c] : WALL_LUM
        }
    }
    gx.putImageData(im, 0, 0)
    return grid
}

function grayMask([x0, y0, x1, y1]) {
    const c = createCanvas(W, BASE_H)
    const x = c.getContext('2d')
    x.fillStyle = '#000'
    x.fillRect(0, 0, W, BASE_H)
    x.fillStyle = '#fff'
    roundRect(x, x0, y0, x1 - x0, y1 - y0, 40)
    x.fill()
    return blurCanvas(c, W, BASE_H, GRAY_BLUR)
}

function composeWallpaper(wallCv, plateCv, grayCvs, w, h, dim) {
    const out = createCanvas(w, h)
    const ox = out.getContext('2d')
    const wl = wallCv.getContext('2d').getImageData(0, 0, w, h)
    const pl = plateCv.getContext('2d').getImageData(0, 0, w, h).data
    const gm = grayCvs.map(c => c.getContext('2d').getImageData(0, 0, w, h).data)
    const d = wl.data
    const keep = 1 - dim
    for (let i = 0; i < d.length; i += 4) {
        const r = pl[i]
        const g = pl[i + 1]
        const b = pl[i + 2]
        const t = 1 - clamp01((g - (r + b) / 2 - 1.5) / GREEN_FULL)
        let R = r + t * (d[i] * keep - WALL_LUM)
        let G = g + t * (d[i + 1] * keep - WALL_LUM)
        let B = b + t * (d[i + 2] * keep - WALL_LUM)
        for (let k = 0; k < gm.length; k++) {
            const m = gm[k][i] / 255
            const lv = GRAY_BUBBLES[k][4]
            R = R * (1 - m) + lv * m
            G = G * (1 - m) + lv * m
            B = B * (1 - m) + lv * m
        }
        d[i] = R
        d[i + 1] = G
        d[i + 2] = B
        d[i + 3] = 255
    }
    ox.putImageData(wl, 0, 0)
    return out
}

function drawEmoji(ctx, img, g, x, y, size) {
    if (img) return ctx.drawImage(img, x, y, size, size)
    ctx.font = `${size * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
    ctx.fillText(g, x, y + size * 0.82)
}

function clock() {
    const d = new Date(Date.now() + 7 * 3600 * 1000)
    return `${String(d.getUTCHours()).padStart(2, '0')}.${String(d.getUTCMinutes()).padStart(2, '0')}`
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

async function render({ text, photo }) {
    await loadFonts()

    const bg = await loadImage(await getDefaultBg()).catch(() => {
        throw new Error('No se pudo cargar el fondo.')
    })
    const pic = photo
        ? await loadImage(photo).catch(() => {
              throw new Error('Foto no válida.')
          })
        : null
    for (const im of [bg, pic]) {
        if (im && (!im.width || !im.height || im.width * im.height > 25000000)) throw new Error('Dimensiones de la imagen no válidas.')
    }

    const probe = createCanvas(8, 8).getContext('2d')
    const msgFs = fit(probe, REF.msg, 26)
    const menuFs = fit(probe, REF.menu, 26)
    const timeFs = fit(probe, REF.time, 19)
    const msgFont = `${msgFs}px ${STACK}`
    const menuFont = `${menuFs}px ${STACK}`
    const timeFont = `${timeFs}px ${STACK}`
    const EW = msgFs * 1.18

    const time = clock()
    probe.font = timeFont
    const timeW = probe.measureText(time).width

    probe.font = msgFont
    const spaceW = probe.measureText(' ').width
    const maxTextW = MAX_BUBBLE - PAD_L - PAD_R
    const lines = []
    for (const para of text.replace(/\r/g, '').split('\n')) lines.push(...wrap(probe, tokenize(probe, para, spaceW, EW), maxTextW))

    const last = lines[lines.length - 1]
    const inline = last.w + TIME_GAP + timeW <= maxTextW
    const contentW = Math.max(...lines.map(l => l.w), inline ? last.w + TIME_GAP + timeW : timeW)
    const bw = Math.ceil(PAD_L + contentW + PAD_R)
    const bh = PAD_T + lines.length * LH + PAD_B + (inline ? 0 : 22)

    const stackH = BAR_H + GAP_TOP + bh + GAP_BOTTOM + MENU_H
    const H = Math.max(BASE_H, Math.ceil(stackH + 220))
    const barY = Math.min(BAR_TOP, Math.round((H - stackH) * 0.671))
    const bubY = barY + BAR_H + GAP_TOP
    const menuY = bubY + bh + GAP_BOTTOM

    const wanted = new Set(BAR_EMOJI)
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

    const plateBase = createCanvas(W, H)
    drawCover(plateBase.getContext('2d'), cleanPlate(bg), W, H)
    const plate = blurCanvas(plateBase, W, H, BLUR_PLATE)

    const grays = GRAY_BUBBLES.map(def => {
        const c = createCanvas(W, H)
        drawCover(c.getContext('2d'), grayMask(def), W, H)
        return c
    })

    let wallpaper
    let dim = 0
    if (pic) {
        const picBase = createCanvas(W, H)
        drawCover(picBase.getContext('2d'), pic, W, H)
        wallpaper = blurCanvas(picBase, W, H, BLUR_PHOTO ? BLUR_RADIUS : 0)
        dim = photoDim(wallpaper)
    } else {
        wallpaper = createCanvas(W, H)
        const wx = wallpaper.getContext('2d')
        wx.fillStyle = `rgb(${WALL_LUM},${WALL_LUM},${WALL_LUM})`
        wx.fillRect(0, 0, W, H)
    }
    ctx.drawImage(composeWallpaper(wallpaper, plate, grays, W, H, dim), 0, 0, W, H)

    ctx.fillStyle = 'rgba(47,49,51,0.94)'
    roundRect(ctx, X0, barY, BAR_W, BAR_H, BAR_H / 2)
    ctx.fill()
    const EMS = 52
    BAR_EMOJI.forEach((g, i) => {
        const cx = 81 + i * 76.8
        ctx.save()
        if (i === 6) {
            ctx.beginPath()
            ctx.rect(0, 0, 553, H)
            ctx.clip()
        }
        drawEmoji(ctx, imgs.get(g), g, cx - EMS / 2, barY + BAR_H / 2 - EMS / 2, EMS)
        ctx.restore()
    })
    const pcx = 582
    const pcy = barY + BAR_H / 2
    ctx.fillStyle = '#4f5254'
    ctx.beginPath()
    ctx.arc(pcx, pcy, 29, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(235,235,245,0.82)'
    ctx.lineWidth = 2.8
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(pcx - 13, pcy)
    ctx.lineTo(pcx + 13, pcy)
    ctx.moveTo(pcx, pcy - 13)
    ctx.lineTo(pcx, pcy + 13)
    ctx.stroke()

    ctx.fillStyle = 'rgba(39,42,44,0.96)'
    roundRect(ctx, X0, bubY, bw, bh, 26)
    ctx.fill()
    let lastBase = 0
    lines.forEach((ln, i) => {
        const by = bubY + PAD_T + i * LH + LH / 2 + msgFs * 0.35
        lastBase = by
        let x = X0 + PAD_L
        ctx.font = msgFont
        ctx.fillStyle = '#ffffff'
        for (const t of ln.items) {
            if (t.k === 'w') ctx.fillText(t.s, x, by)
            else if (t.k === 'e') drawEmoji(ctx, imgs.get(t.s), t.s, x, by - EW * 0.8, EW)
            x += t.w
        }
    })
    ctx.font = timeFont
    ctx.fillStyle = 'rgba(235,235,245,0.55)'
    ctx.fillText(time, X0 + bw - PAD_R - timeW, lastBase + 6 + (inline ? 0 : 22))

    ctx.save()
    roundRect(ctx, X0, menuY, MENU_W, MENU_H, 30)
    ctx.clip()
    ctx.fillStyle = 'rgba(58,60,62,0.95)'
    ctx.fillRect(X0, menuY, MENU_W, MENU_H)
    ctx.fillStyle = 'rgba(28,29,30,0.95)'
    ctx.fillRect(X0, menuY + ROW * 5, MENU_W, BAND)
    ctx.fillStyle = 'rgba(255,255,255,0.09)'
    for (let i = 1; i < 5; i++) ctx.fillRect(X0, menuY + ROW * i - 0.75, MENU_W, 1.5)
    ctx.restore()

    MENU.forEach(([label, icon], i) => {
        const cy = i < 5 ? menuY + ROW * (i + 0.5) : menuY + ROW * 5 + BAND + (MENU_H - ROW * 5 - BAND) / 2
        const color = icon === 'trash' ? RED : '#ffffff'
        ctx.font = menuFont
        ctx.fillStyle = color
        ctx.fillText(label, X0 + 29, cy + menuFs * 0.36)
        drawIcon(ctx, icon, X0 + 405, cy, color)
    })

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

    const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null
    let raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    if (!raw && m.quoted && !source) raw = (m.quoted.body || '').trim()

    const p = `${usedPrefix || '.'}${command || 'iphonechat'}`
    const usage = `Uso: ${p} texto\nOpcional: envía o responde a una foto para el fondo.`

    if (!raw) return say(usage)
    if (raw.length > MAX_CHARS) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El texto admite hasta ${MAX_CHARS} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ text: raw, photo })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[IQC4]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "iphonechat",
    aliases: [],
    description: "Genera una burbuja de chat de iPhone con fondo personalizado.",
    category: "maker",
    execute: handler
};
