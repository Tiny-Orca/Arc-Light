import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas'

const W = 736
const H = 1308
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const MAX_NAME = 24
const FONT = `'SF Pro Display','SF Pro Text','Helvetica Neue','Inter','DejaVu Sans',Arial,sans-serif`
const EMOJI_CDN = [
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/',
    'https://unpkg.com/emoji-datasource-apple@15.1.2/img/apple/64/'
]
const EMOJI_CACHE_MAX = 300
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|^[0-9#*]\uFE0F?\u20E3/u

const emojiCache = new Map()
const active = new Set()

const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try {
        await bot.sendMessage(chat, { react: { text, key } })
    } catch {}
}

function tokenize(text) {
    const seg = new Intl.Segmenter('en', { granularity: 'grapheme' })
    const tokens = []
    let count = 0

    for (const { segment } of seg.segment(text)) {
        if (++count > MAX_NAME) break
        if (EMOJI_RE.test(segment)) {
            tokens.push({ type: 'emoji', value: segment })
        } else {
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

async function drawRichText(ctx, tokens, cx, baseline, size, color) {
    ctx.font = `700 ${size}px ${FONT}`
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    const emojiSize = size * 1.05
    const gap = size * 0.08
    const parts = []
    let total = 0

    for (const t of tokens) {
        if (t.type === 'text') {
            const w = ctx.measureText(t.value).width
            parts.push({ ...t, w })
            total += w
        } else {
            const img = await loadEmoji(t.value)
            const w = emojiSize + gap
            parts.push({ ...t, img, w })
            total += w
        }
    }

    let x = cx - total / 2
    ctx.fillStyle = color

    for (const p of parts) {
        if (p.type === 'text') ctx.fillText(p.value, x, baseline)
        else if (p.img) ctx.drawImage(p.img, x + gap / 2, baseline - emojiSize * 0.84, emojiSize, emojiSize)
        x += p.w
    }
}

function parseDuration(raw) {
    const s = String(raw || '').trim().toLowerCase()
    let sec

    if (!s) return '00:12'

    if (/^\d+(:\d{1,2}){1,2}$/.test(s)) {
        const p = s.split(':').map(Number)
        sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]
    } else if (/^\d+$/.test(s)) {
        sec = Number(s)
    } else {
        const m = s.match(/^(?:(\d+)\s*(?:h|j|jam))?\s*(?:(\d+)\s*(?:m|menit))?\s*(?:(\d+)\s*(?:s|d|detik))?$/)
        if (!m || (!m[1] && !m[2] && !m[3])) return null
        sec = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
    }

    if (!Number.isFinite(sec) || sec < 0 || sec >= 100 * 3600) return null

    const h = Math.floor(sec / 3600)
    const mi = Math.floor((sec % 3600) / 60)
    const se = sec % 60
    const pad = n => String(n).padStart(2, '0')

    return h > 0 ? `${pad(h)}:${pad(mi)}:${pad(se)}` : `${pad(mi)}:${pad(se)}`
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

function circle(ctx, x, y, r, color) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
}

function stroke(ctx, points, color, width) {
    ctx.beginPath()
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
}

function cover(ctx, img, w, h) {
    const k = Math.max(w / img.width, h / img.height)
    const dw = img.width * k
    const dh = img.height * k
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
}

function background(ctx, img) {
    if (img) {
        const a = createCanvas(90, Math.round((90 * H) / W))
        const b = createCanvas(22, Math.round((22 * H) / W))
        const actx = a.getContext('2d')
        const bctx = b.getContext('2d')
        actx.imageSmoothingQuality = bctx.imageSmoothingQuality = ctx.imageSmoothingQuality = 'high'
        cover(actx, img, a.width, a.height)
        bctx.drawImage(a, 0, 0, b.width, b.height)
        actx.drawImage(b, 0, 0, a.width, a.height)
        ctx.imageSmoothingEnabled = true
        ctx.drawImage(a, 0, 0, W, H)
        ctx.fillStyle = 'rgba(28, 26, 26, 0.58)'
        ctx.fillRect(0, 0, W, H)
        return
    }

    const g = ctx.createLinearGradient(0, 0, W, H)
    g.addColorStop(0, '#3a3736')
    g.addColorStop(0.6, '#2f2e2f')
    g.addColorStop(1, '#4a3733')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
}

function iconSpeaker(ctx, cx, cy) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.fillStyle = '#000'
    ctx.fill(new Path2D('M-30 -11 L-18 -11 L-1 -26 L-1 26 L-18 11 L-30 11 Z'))
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 4.5
    ctx.lineCap = 'round'
    for (const r of [13, 24, 35]) {
        ctx.beginPath()
        ctx.arc(-1, 0, r, -0.62, 0.62)
        ctx.stroke()
    }
    ctx.restore()
}

function iconFaceTime(ctx, cx, cy, color, hole) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(-28, -20, 38, 40, 8)
    ctx.fill()
    ctx.fill(new Path2D('M14 -6 L29 -17 Q32 -19 32 -15 L32 15 Q32 19 29 17 L14 6 Z'))
    ctx.fillStyle = hole
    ctx.font = `700 28px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('?', -9, 2)
    ctx.restore()
}

function iconMute(ctx, cx, cy, bg) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.roundRect(-10, -30, 20, 36, 10)
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(0, -2, 18, 0.12 * Math.PI, 0.88 * Math.PI)
    ctx.stroke()
    stroke(ctx, [[0, 16], [0, 28]], '#fff', 4)
    stroke(ctx, [[-11, 28], [11, 28]], '#fff', 4)
    stroke(ctx, [[-24, -30], [24, 30]], bg, 11)
    stroke(ctx, [[-24, -30], [24, 30]], '#fff', 4)
    ctx.restore()
}

function iconAddCall(ctx, cx, cy, bg) {
    ctx.save()
    ctx.translate(cx, cy)
    circle(ctx, 8, -9, 11, '#fff')
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.moveTo(-14, 26)
    ctx.quadraticCurveTo(-14, 6, 8, 6)
    ctx.quadraticCurveTo(30, 6, 30, 26)
    ctx.closePath()
    ctx.fill()
    circle(ctx, -16, 16, 14, bg)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 3.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(-16, 16, 11.5, 0, Math.PI * 2)
    ctx.stroke()
    stroke(ctx, [[-16, 10], [-16, 22]], '#fff', 3.5)
    stroke(ctx, [[-22, 16], [-10, 16]], '#fff', 3.5)
    ctx.restore()
}

function iconEnd(ctx, cx, cy) {
    ctx.save()
    ctx.translate(cx, cy + 4)
    ctx.scale(3.1, 3.1)
    ctx.fillStyle = '#fff'
    ctx.fill(new Path2D('M-12 2 Q-12 -2 -6 -4 Q0 -6 6 -4 Q12 -2 12 2 L12 4 Q12 5 10 5 L6 4 Q4 3 4 1 L-4 1 Q-4 3 -6 4 L-10 5 Q-12 5 -12 4 Z'))
    ctx.restore()
}

function iconKeypad(ctx, cx, cy) {
    for (const dy of [-1, 0, 1]) {
        for (const dx of [-1, 0, 1]) circle(ctx, cx + dx * 19, cy + dy * 19, 6, '#fff')
    }
}

function label(ctx, text, cx, y) {
    ctx.font = `400 25px ${FONT}`
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(text, cx, y)
}

async function render({ name, duration, photo }) {
    let bg = null

    if (photo) {
        bg = await loadImage(photo)
        if (!bg.width || !bg.height || bg.width * bg.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')
    }

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)

    background(ctx, bg)

    ctx.font = `600 37px ${FONT}`
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(duration, W / 2, 88)

    const len = Array.from(name).length
    const size = len > 18 ? 40 : len > 12 ? 48 : 54
    await drawRichText(ctx, tokenize(name), W / 2, 155, size, '#ffffff')

    ctx.beginPath()
    ctx.roundRect(10, 243, 12, 230, 6)
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.fill()
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(10, 243, 12, 230, 6)
    ctx.clip()
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.fillRect(10, 285, 12, 188)
    ctx.restore()

    ctx.beginPath()
    ctx.arc(684, 2, 18, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.font = `600 20px ${FONT}`
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.textAlign = 'center'
    ctx.fillText('i', 684, 2)

    const X = [148, 368, 588]
    const Y1 = 1003
    const Y2 = 1236
    const dim = 'rgba(255,255,255,0.2)'
    const dimBg = '#5e5958'

    circle(ctx, X[0], Y1, 73, '#ffffff')
    iconSpeaker(ctx, X[0] - 4, Y1)
    label(ctx, 'Speaker', X[0], 1109)

    circle(ctx, X[1], Y1, 73, 'rgba(255,255,255,0.14)')
    iconFaceTime(ctx, X[1] - 2, Y1, 'rgba(255,255,255,0.28)', '#4a4747')
    label(ctx, 'FaceTime', X[1], 1109)

    circle(ctx, X[2], Y1, 73, dim)
    iconMute(ctx, X[2], Y1, dimBg)
    label(ctx, 'Mute', X[2], 1109)

    circle(ctx, X[0], Y2, 73, dim)
    iconAddCall(ctx, X[0], Y2, dimBg)

    circle(ctx, X[1], Y2, 73, '#ff5248')
    iconEnd(ctx, X[1], Y2)

    circle(ctx, X[2], Y2, 73, dim)
    iconKeypad(ctx, X[2], Y2)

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
    const p = `${usedPrefix || '.'}${command || 'iphonecall'}`

    if (!raw) {
        return say(`Uso: ${p} nombre|duración\nEjemplo: ${p} Alex|02:56:39\nDuración: HH:MM:SS, MM:SS, segundos o 1h2m3s. Foto opcional para el fondo desenfocado.`)
    }

    const [namePart, ...rest] = raw.split('|')
    const name = namePart.trim().replace(/\s+/g, ' ')
    const duration = parseDuration(rest.join('|'))

    if (!name) {
        await react(bot, chat, m.raw?.key, '❌')
        return say('El nombre es obligatorio.')
    }

    if (!duration) {
        await react(bot, chat, m.raw?.key, '❌')
        return say('Duración no válida. Usa 02:56:39, 5:30 o 90.')
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null
        const photo = source ? await getPhoto(bot, source) : null
        const image = await render({ name, duration, photo })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[CALLIPHONE]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "iphonecall",
    aliases: [],
    description: "Genera una pantalla de llamada de iPhone.",
    category: "maker",
    execute: handler
};
