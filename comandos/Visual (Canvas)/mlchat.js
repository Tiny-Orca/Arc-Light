import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas'

const W = 736
const H = 1308
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_NAME = 24
const MAX_MSG = 6
const MAX_MSG_LEN = 120
const bendera = 'https://u.pone.rs/nmxofndp.png'
const FONT = `'Noto Sans','SF Pro Display','Helvetica Neue','Inter','DejaVu Sans',Arial,sans-serif`
const EMOJI_CDN = [
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/',
    'https://unpkg.com/emoji-datasource-apple@15.1.2/img/apple/64/'
]
const EMOJI_CACHE_MAX = 300
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|^[0-9#*]\uFE0F?\u20E3/u

const emojiCache = new (class extends Map { set(k, v) { super.set(k, v); while (this.size > 64) this.delete(this.keys().next().value); return this; } })()
const active = new Set()
const RANKS = {
    imo: { url: 'https://u.pone.rs/leokxljh.jpg', blend: true },
    glory: { url: 'https://u.pone.rs/zejtgnik.png', blend: false }
}
const BORDERS = {
    3: 'https://u.pone.rs/rfxsxnus.png'
}
const FRAME_SCALE = 1.12
const borderCache = new (class extends Map { set(k, v) { super.set(k, v); while (this.size > 32) this.delete(this.keys().next().value); return this; } })()
const rankCache = new (class extends Map { set(k, v) { super.set(k, v); while (this.size > 32) this.delete(this.keys().next().value); return this; } })()
let flagCache = null

async function loadBorder(id) {
    if (!BORDERS[id]) return null
    if (borderCache.has(id)) return borderCache.get(id) || null
    let img = false
    try {
        const res = await fetch(BORDERS[id], { signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error('border')
        const raw = await loadImage(Buffer.from(await res.arrayBuffer()))
        const c = createCanvas(raw.width, raw.height)
        const cx = c.getContext('2d')
        cx.drawImage(raw, 0, 0)
        const { data } = cx.getImageData(0, 0, raw.width, raw.height)
        let x0 = raw.width, y0 = raw.height, x1 = -1, y1 = -1
        for (let y = 0; y < raw.height; y++) {
            for (let x = 0; x < raw.width; x++) {
                if (data[(y * raw.width + x) * 4 + 3] > 24) {
                    if (x < x0) x0 = x
                    if (x > x1) x1 = x
                    if (y < y0) y0 = y
                    if (y > y1) y1 = y
                }
            }
        }
        if (x1 < x0 || y1 < y0) throw new Error('borde vacío')
        img = { img: raw, sx: x0, sy: y0, sw: x1 - x0 + 1, sh: y1 - y0 + 1 }
    } catch {}
    borderCache.set(id, img)
    return img || null
}

async function loadRank(name) {
    const r = RANKS[name]
    if (!r) return null
    if (rankCache.has(name)) return rankCache.get(name) || null
    let img = false
    try {
        const res = await fetch(r.url, { signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error('rank')
        img = await loadImage(Buffer.from(await res.arrayBuffer()))
    } catch {}
    rankCache.set(name, img)
    return img || null
}

const keyOf = m => `${m.chat || m.raw.key?.remoteJid}|${m.sender || m.raw.key?.participant || m.raw.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.send(chat, { react: { text, key } }) } catch {}
}

function tokenize(text, limit = Infinity) {
    const seg = new Intl.Segmenter('en', { granularity: 'grapheme' })
    const tokens = []
    let count = 0
    for (const { segment } of seg.segment(text)) {
        if (++count > limit) break
        if (EMOJI_RE.test(segment)) tokens.push({ type: 'emoji', value: segment })
        else {
            const last = tokens[tokens.length - 1]
            if (last?.type === 'text') last.value += segment
            else tokens.push({ type: 'text', value: segment })
        }
    }
    return tokens
}

async function loadEmoji(grapheme) {
    if (emojiCache.has(grapheme)) return emojiCache.get(grapheme)
    const cps = Array.from(grapheme).map(c => c.codePointAt(0).toString(16))
    const names = [...new Set([cps.join('-'), cps.filter(c => c !== 'fe0f').join('-')])]
    let img = null
    outer: for (const name of names) {
        for (const base of EMOJI_CDN) {
            try {
                const res = await fetch(`${base}${name}.png`, { signal: AbortSignal.timeout(8000) })
                if (!res.ok) continue
                img = await loadImage(Buffer.from(await res.arrayBuffer()))
                break outer
            } catch {}
        }
    }
    if (emojiCache.size >= EMOJI_CACHE_MAX) emojiCache.delete(emojiCache.keys().next().value)
    emojiCache.set(grapheme, img)
    return img
}

async function toWords(ctx, text, size) {
    const emojiW = size * 1.05 + size * 0.08
    const tokens = tokenize(text)
    const words = []
    let cur = { parts: [], w: 0 }
    const push = () => { if (cur.parts.length) words.push(cur); cur = { parts: [], w: 0 } }

    for (const t of tokens) {
        if (t.type === 'emoji') {
            const img = await loadEmoji(t.value)
            cur.parts.push({ type: 'emoji', img, w: emojiW })
            cur.w += emojiW
        } else {
            const chunks = t.value.match(/\S+\s*|\s+/g) || []
            for (const c of chunks) {
                const w = ctx.measureText(c).width
                cur.parts.push({ type: 'text', value: c, w })
                cur.w += w
                if (/\s$/.test(c)) push()
            }
        }
    }
    push()
    return words
}

function wrapWords(words, maxW) {
    const lines = []
    let line = { words: [], w: 0 }
    for (const wd of words) {
        if (line.w + wd.w > maxW && line.words.length) {
            lines.push(line)
            line = { words: [], w: 0 }
        }
        line.words.push(wd)
        line.w += wd.w
    }
    if (line.words.length) lines.push(line)
    return lines
}

function trimmedWidth(ctx, line) {
    const last = line.words[line.words.length - 1]
    const lp = last.parts[last.parts.length - 1]
    if (lp?.type === 'text') {
        const trail = lp.value.length - lp.value.trimEnd().length
        if (trail) return line.w - (lp.w - ctx.measureText(lp.value.trimEnd()).width)
    }
    return line.w
}

function drawLine(ctx, line, x, baseline, size) {
    const emojiSize = size * 1.05
    const gap = size * 0.08
    for (const wd of line.words) {
        for (const p of wd.parts) {
            if (p.type === 'text') ctx.fillText(p.value, x, baseline)
            else if (p.img) ctx.drawImage(p.img, x + gap / 2, baseline - emojiSize * 0.84, emojiSize, emojiSize)
            x += p.w
        }
    }
}

function isImage(msg) {
    if (!msg) return false
    const mime = msg.mimetype || msg.msg?.mimetype || ''
    return mime.startsWith('image/') || msg.type === 'imageMessage' || Boolean(msg.message?.imageMessage)
}

async function getPhoto(bot, msg) {
    if (Number(msg.msg?.fileLength || 0) > MAX_BYTES) throw new Error('La foto no puede superar los 10 MB.')
    let buffer
    if (typeof msg.download === 'function') buffer = await msg.download()
    else if (typeof bot.downloadMediaMessage === 'function') buffer = await bot.downloadMediaMessage(msg)
    else throw new Error('El bot no dispone de una función para descargar imágenes.')
    if (!buffer?.length) throw new Error('No se pudo descargar la foto.')
    if (buffer.length > MAX_BYTES) throw new Error('La foto no puede superar los 10 MB.')
    return Buffer.from(buffer)
}

function rr(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
}

function circle(ctx, x, y, r, color) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
}

async function loadFlag() {
    if (flagCache !== null) return flagCache || null
    try {
        const res = await fetch(bendera, { signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error('flag')
        flagCache = await loadImage(Buffer.from(await res.arrayBuffer()))
    } catch {
        flagCache = false
    }
    return flagCache || null
}

function drawFlag(ctx, img, cx, cy, r) {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = 6
    circle(ctx, cx, cy, r + 1, '#ffffff')
    ctx.restore()
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.clip()
    if (img) {
        const k = Math.max((r * 2) / img.width, (r * 2) / img.height)
        const dw = img.width * k
        const dh = img.height * k
        ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh)
    } else {
        ctx.fillStyle = '#fff'
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
        ctx.beginPath()
        ctx.arc(cx, cy, r * 0.42, Math.PI, 0)
        ctx.fillStyle = '#cd2e3a'
        ctx.fill()
        ctx.beginPath()
        ctx.arc(cx, cy, r * 0.42, 0, Math.PI)
        ctx.fillStyle = '#0047a0'
        ctx.fill()
    }
    ctx.restore()
}

function drawAvatar(ctx, img, x, y, s, frame) {
    ctx.save()
    rr(ctx, x, y, s, s, 10)
    ctx.clip()
    if (img) {
        const k = Math.max(s / img.width, s / img.height)
        const dw = img.width * k
        const dh = img.height * k
        ctx.drawImage(img, x + (s - dw) / 2, y + (s - dh) / 2, dw, dh)
    } else {
        const g = ctx.createLinearGradient(x, y, x + s, y + s)
        g.addColorStop(0, '#6b7fa6')
        g.addColorStop(1, '#2f3f63')
        ctx.fillStyle = g
        ctx.fillRect(x, y, s, s)
        circle(ctx, x + s / 2, y + s * 0.38, s * 0.19, 'rgba(255,255,255,0.75)')
        ctx.beginPath()
        ctx.ellipse(x + s / 2, y + s * 0.92, s * 0.34, s * 0.3, 0, Math.PI, 0)
        ctx.fillStyle = 'rgba(255,255,255,0.75)'
        ctx.fill()
    }
    ctx.restore()
    if (frame) {
        const target = s * FRAME_SCALE
        const k = target / Math.max(frame.sw, frame.sh)
        const dw = frame.sw * k
        const dh = frame.sh * k
        ctx.drawImage(frame.img, frame.sx, frame.sy, frame.sw, frame.sh, x + s / 2 - dw / 2, y + s / 2 - dh / 2, dw, dh)
        return
    }
    rr(ctx, x + 2, y + 2, s - 4, s - 4, 9)
    ctx.strokeStyle = '#b98a4e'
    ctx.lineWidth = 5
    ctx.stroke()
    rr(ctx, x, y, s, s, 10)
    ctx.strokeStyle = '#6e4a24'
    ctx.lineWidth = 2
    ctx.stroke()
}

function drawRankBadge(ctx, cx, cy, rankImg, blend) {
    if (rankImg) {
        const bw = 58
        const bh = 62
        const k = Math.min(bw / rankImg.width, bh / rankImg.height)
        const dw = rankImg.width * k
        const dh = rankImg.height * k
        ctx.save()
        if (blend) ctx.globalCompositeOperation = 'lighten'
        ctx.drawImage(rankImg, cx - dw / 2, cy + 2 - dh / 2, dw, dh)
        ctx.restore()
        return
    }
    ctx.save()
    ctx.translate(cx, cy)
    const g = ctx.createLinearGradient(0, -28, 0, 28)
    g.addColorStop(0, '#ffe38a')
    g.addColorStop(0.5, '#d9a13a')
    g.addColorStop(1, '#8a5a17')
    ctx.fillStyle = g
    ctx.fill(new Path2D('M-24 -22 L-14 -14 L-10 -26 L0 -18 L10 -26 L14 -14 L24 -22 L22 4 L12 18 L0 28 L-12 18 L-22 4 Z'))
    ctx.strokeStyle = '#6b430f'
    ctx.lineWidth = 2
    ctx.stroke(new Path2D('M-24 -22 L-14 -14 L-10 -26 L0 -18 L10 -26 L14 -14 L24 -22 L22 4 L12 18 L0 28 L-12 18 L-22 4 Z'))
    const g2 = ctx.createLinearGradient(0, -12, 0, 18)
    g2.addColorStop(0, '#5a3a10')
    g2.addColorStop(1, '#a87226')
    ctx.fillStyle = g2
    ctx.fill(new Path2D('M-10 -8 L0 -12 L10 -8 L8 8 L0 16 L-8 8 Z'))
    ctx.fillStyle = '#ffe38a'
    ctx.fill(new Path2D('M-4 -4 L0 -7 L4 -4 L3 4 L0 8 L-3 4 Z'))
    ctx.restore()
}

function background(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#1d2e4b')
    g.addColorStop(1, '#172740')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    const r = ctx.createRadialGradient(W * 0.45, H * 0.35, 40, W * 0.45, H * 0.35, H * 0.8)
    r.addColorStop(0, 'rgba(70,100,150,0.10)')
    r.addColorStop(1, 'rgba(0,0,0,0.18)')
    ctx.fillStyle = r
    ctx.fillRect(0, 0, W, H)
    for (let i = 0; i < 2500; i++) {
        ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.025})`
        ctx.fillRect(Math.random() * W, Math.random() * H, 1.2, 1.2)
    }
}

function drawTopBar(ctx) {
    ctx.fillStyle = '#131d33'
    ctx.fillRect(0, 0, W, 94)
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillRect(0, 94, W, 4)

    ctx.font = `700 40px ${FONT}`
    ctx.fillStyle = '#a9d2f2'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('Squad', 112, 57)

    const g = ctx.createLinearGradient(0, 0, 0, 94)
    g.addColorStop(0, '#2a4f86')
    g.addColorStop(1, '#2f6fb0')
    ctx.beginPath()
    ctx.moveTo(163, -2)
    ctx.lineTo(491, -2)
    ctx.lineTo(491, 84)
    ctx.quadraticCurveTo(491, 94, 481, 94)
    ctx.lineTo(173, 94)
    ctx.quadraticCurveTo(163, 94, 163, 84)
    ctx.closePath()
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = '#59a8e8'
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(310, 92)
    ctx.lineTo(327, 84)
    ctx.lineTo(344, 92)
    ctx.closePath()
    ctx.fillStyle = '#9fd3ff'
    ctx.fill()
    ctx.font = `700 38px ${FONT}`
    ctx.fillStyle = '#cfe6fb'
    ctx.textAlign = 'center'
    ctx.fillText('Teman', 327, 57)
}

function drawBanner(ctx) {
    const x = 58
    const y = 910
    const h = 220
    const g = ctx.createLinearGradient(0, y, 0, y + h)
    g.addColorStop(0, '#5a4440')
    g.addColorStop(1, '#202a55')
    ctx.fillStyle = g
    ctx.fillRect(x, y, W - x + 20, h)
    ctx.strokeStyle = '#d9b36c'
    ctx.lineWidth = 4
    ctx.strokeRect(x + 2, y + 2, W - x + 20, h - 4)

    ctx.font = `400 34px ${FONT}`
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('Setelah saling mengikuti, kamu bisa m', 127, 962)
    ctx.fillText('bertarung bersama. Ikuti se', 297, 1000)

    const bg = ctx.createLinearGradient(0, 1049, 0, 1113)
    bg.addColorStop(0, '#4aa0e6')
    bg.addColorStop(1, '#2c78c0')
    ctx.fillStyle = bg
    ctx.fillRect(283, 1049, 260, 64)
    ctx.strokeStyle = '#8cd0ff'
    ctx.lineWidth = 3
    ctx.strokeRect(284.5, 1050.5, 257, 61)
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.font = `400 35px ${FONT}`
    ctx.fillText('Sembunyikan', 413, 1093)

    const gg = ctx.createLinearGradient(0, 1049, 0, 1113)
    gg.addColorStop(0, '#e9cf8f')
    gg.addColorStop(1, '#b8924a')
    ctx.fillStyle = gg
    ctx.fillRect(627, 1049, 140, 64)
    ctx.strokeStyle = '#fff3cf'
    ctx.lineWidth = 3
    ctx.strokeRect(628.5, 1050.5, 140, 61)
    const hx = 666
    const hy = 1082
    ctx.beginPath()
    ctx.moveTo(hx, hy + 14)
    ctx.bezierCurveTo(hx - 26, hy - 4, hx - 12, hy - 24, hx, hy - 10)
    ctx.bezierCurveTo(hx + 12, hy - 24, hx + 26, hy - 4, hx, hy + 14)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 4
    ctx.stroke()
}

function drawBottomBar(ctx) {
    ctx.fillStyle = '#18294a'
    ctx.fillRect(0, 1165, W, H - 1165)
    ctx.fillStyle = '#3b6aa3'
    ctx.fillRect(0, 1163, W, 3)

    ctx.fillStyle = '#17233b'
    ctx.fillRect(-10, 1212, 188, 62)
    circle(ctx, 140, 1243, 19, '#2d4a7a')
    circle(ctx, 140, 1243, 15, '#7fb8e8')
    circle(ctx, 134, 1238, 2.6, '#1a2b49')
    circle(ctx, 146, 1238, 2.6, '#1a2b49')
    ctx.beginPath()
    ctx.arc(140, 1245, 8, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.strokeStyle = '#1a2b49'
    ctx.lineWidth = 2.5
    ctx.stroke()

    const g = ctx.createLinearGradient(0, 1205, 0, 1273)
    g.addColorStop(0, '#4aa0e6')
    g.addColorStop(1, '#2a74bc')
    ctx.fillStyle = g
    ctx.fillRect(241, 1205, 265, 68)
    ctx.strokeStyle = '#8cd0ff'
    ctx.lineWidth = 3
    ctx.strokeRect(242.5, 1206.5, 262, 65)
    ctx.font = `400 37px ${FONT}`
    ctx.fillStyle = '#d6ecff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('Kirim', 373, 1252)

    const gg = ctx.createRadialGradient(612, 1239, 6, 612, 1239, 40)
    gg.addColorStop(0, '#6a3fa6')
    gg.addColorStop(1, '#3b2370')
    circle(ctx, 612, 1239, 39, gg)
    ctx.beginPath()
    ctx.arc(612, 1239, 38, 0, Math.PI * 2)
    ctx.strokeStyle = '#8f6bd6'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = '#c58cf5'
    ctx.fillRect(595, 1232, 34, 26)
    ctx.fillStyle = '#d9a6ff'
    ctx.fillRect(592, 1224, 40, 12)
    ctx.fillStyle = '#7b3fb8'
    ctx.fillRect(610, 1224, 4, 34)
    ctx.beginPath()
    ctx.ellipse(603, 1219, 8, 5, -0.4, 0, Math.PI * 2)
    ctx.ellipse(621, 1219, 8, 5, 0.4, 0, Math.PI * 2)
    ctx.strokeStyle = '#d9a6ff'
    ctx.lineWidth = 3
    ctx.stroke()
}

async function render({ tag, name, messages, photo, rank, border }) {
    const frame = border ? await loadBorder(border) : null
    const rankImg = rank ? await loadRank(rank) : null
    const rankBlend = rank ? RANKS[rank].blend : false
    const avatar = photo ? await loadImage(photo) : null
    if (avatar && (!avatar.width || !avatar.height || avatar.width * avatar.height > 25000000)) {
        throw new Error('Dimensiones de imagen no válidas.')
    }
    const flag = await loadFlag()

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    background(ctx)

    const TEXT = 33
    const LINE = 52
    const MAX_TEXT_W = 420
    ctx.font = `400 ${TEXT}px ${FONT}`

    const blocks = []
    for (const msg of messages) {
        const words = await toWords(ctx, msg, TEXT)
        const lines = wrapWords(words, MAX_TEXT_W)
        const maxLine = Math.max(...lines.map(l => trimmedWidth(ctx, l)), 60)
        const bw = Math.ceil(maxLine) + 74
        const bh = 20 + lines.length * LINE
        blocks.push({ lines, bw, bh })
    }

    const START = 189
    const GAP = 56
    const total = blocks.reduce((s, b) => s + 63 + b.bh + GAP, 0)
    const AREA_BOTTOM = 880
    const shift = Math.max(0, START + total - GAP - AREA_BOTTOM)

    let y = START - shift
    for (const b of blocks) {
        const ay = y
        drawAvatar(ctx, avatar, 22, ay, 123, frame)
        drawFlag(ctx, flag, 36, ay + 17, 22)
        drawRankBadge(ctx, 204, ay + 25, rankImg, rankBlend)

        ctx.font = `400 34px ${FONT}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        let nx = 252
        const ny = ay + 32
        if (tag) {
            ctx.fillStyle = '#e8c15f'
            ctx.fillText(tag, nx, ny)
            nx += ctx.measureText(tag + ' ').width
        }
        ctx.fillStyle = '#a3b9d1'
        ctx.fillText(name, nx, ny)

        const bx = 168
        const by = ay + 63
        ctx.fillStyle = '#2d4067'
        rr(ctx, bx, by, b.bw, b.bh, 10)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(bx - 1, by + 10)
        ctx.lineTo(bx + 12, by)
        ctx.lineTo(bx + 12, by + 24)
        ctx.closePath()
        ctx.fill()

        ctx.font = `400 ${TEXT}px ${FONT}`
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'left'
        b.lines.forEach((ln, i) => drawLine(ctx, ln, bx + 37, by + 10 + 38 + i * LINE, TEXT))

        y += 63 + b.bh + GAP
    }

    drawTopBar(ctx)
    drawBanner(ctx)
    drawBottomBar(ctx)

    return canvas.encode('png')
}

export default {
  name: 'mlchat',
  aliases: [],
  description: 'Genera una imagen de chat de Mobile Legends.',
  async execute(m, { bot, args, prefix: usedPrefix, command, text: commandText, personality }) {
    const text = typeof m.body === 'string' && m.body.startsWith(usedPrefix)
      ? m.body.slice(usedPrefix.length).trimStart().replace(/^\S+\s*/, '')
      : commandText ?? args?.join(' ') ?? ''
    const chat = m.chat || m.raw.key?.remoteJid
    const say = t => bot.send(chat, { text: `> ${personality.emoji('🌳')} ${t}` }, { quoted: m.raw })
    const key = keyOf(m)

    if (active.has(key)) {
        await react(bot, chat, m.raw.key, '⏳')
        return say('Tu solicitud anterior sigue en proceso.')
    }

    const raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    const p = `${usedPrefix || '.'}${command || 'mlchat'}`

    if (!raw) {
        return say(`Indica el nombre del jugador y los mensajes de la conversación.\n\n*Formato:* *${p} etiqueta|nombre|mensaje1|mensaje2|...*\n*Ejemplo:* *${p} DC|Alex|Buena partida|Hasta luego*\n\nLa etiqueta puede quedar vacía: *${p} |nombre|mensaje*\nMáximo ${MAX_MSG} mensajes.\nRango opcional después del nombre: imo o glory.\n*Ejemplo:* *${p} ND|Alex|glory|mensaje1|mensaje2*\n*Opcional:* envía o responde a una foto para el avatar.`)
    }

    const segs = raw.split('|')
    const tagPart = segs[0] || ''
    const namePart = segs[1] || ''
    let rank = null
    let border = '3'
    let i = 2
    for (; i < segs.length; i++) {
        const o = segs[i].trim().toLowerCase()
        if (BORDERS[o]) border = o
        else if (RANKS[o]) rank = o
        else break
    }
    const rest = segs.slice(i)
    const tag = tagPart.trim().replace(/\s+/g, ' ').slice(0, 8)
    const name = Array.from(namePart.trim().replace(/\s+/g, ' ')).slice(0, MAX_NAME).join('')
    const messages = rest
        .flatMap(s => s.split('\n'))
        .map(s => s.trim().replace(/[ \t]+/g, ' '))
        .filter(Boolean)
        .map(s => Array.from(s).slice(0, MAX_MSG_LEN).join(''))
        .slice(0, MAX_MSG)

    if (!name) {
        await react(bot, chat, m.raw.key, '❌')
        return say(`El nombre no puede estar vacío.\n*Formato:* *${p} etiqueta|nombre|mensaje*`)
    }
    if (!messages.length) {
        await react(bot, chat, m.raw.key, '❌')
        return say(`El mensaje no puede estar vacío.\n*Formato:* *${p} etiqueta|nombre|mensaje1|mensaje2*`)
    }

    active.add(key)
    await react(bot, chat, m.raw.key, '⏳')

    try {
        const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ tag, name, messages, photo, rank, border })
        await bot.send(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw.key, '✅')
    } catch (error) {
        console.error('[CHATML]', error)
        await react(bot, chat, m.raw.key, '❌')
        await say(`Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
  }
}
