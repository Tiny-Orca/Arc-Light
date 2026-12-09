import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const BACKGROUND = 'https://u.pone.rs/fjoolmoy.jpg'
const LOGO_GLOBAL = 'https://u.pone.rs/spdproco.jpg'
const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf',
    'https://cdn.jsdelivr.net/npm/@fontsource/roboto/files/roboto-latin-400-normal.woff2',
    'https://cdn.jsdelivr.net/npm/@fontsource/roboto/files/roboto-latin-400-normal.woff'
]
const FAMILY = 'GlobalML'
const FONT = `'${FAMILY}','Roboto','Noto Sans','DejaVu Sans',Arial,sans-serif`

const REF_W = 736
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const CARD = [[158, 230.5], [572, 230.5], [572, 824], [366, 976], [158, 823]]
const CARD_BOX = [158, 230.5, 414, 746]
const ERASE = [[162, 1080, 200, 73], [383, 1080, 184, 73]]
const EMBLEM_BOX = [146, 244, 139, 96]
const GREEN = 'rgb(143,248,148)'
const GOLD = 'rgb(249,229,196)'
const NAME_COLOR = 'rgb(252,247,255)'
const MATCH_COLOR = 'rgb(241,254,255)'

const active = new Set()
const imgCache = new Map()

const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1))

async function fetchImg(url, required) {
    if (imgCache.has(url)) return imgCache.get(url) || null
    let img = false
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
        if (!res.ok) throw new Error('img')
        img = await loadImage(Buffer.from(await res.arrayBuffer()))
    } catch {}
    if (required && !img) throw new Error('No se pudo obtener el fondo.')
    if (img) imgCache.set(url, img)
    return img || null
}

let fontReady = null
function loadFont() {
    if (!fontReady) {
        fontReady = (async () => {
            for (const url of FONT_URLS) {
                try {
                    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
                    if (!res.ok) continue
                    if (GlobalFonts.register(Buffer.from(await res.arrayBuffer()), FAMILY)) return true
                } catch {}
            }
            return false
        })()
    }
    return fontReady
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

const keyed = new Map()
function keyBlack(img) {
    if (keyed.has(img)) return keyed.get(img)
    const c = createCanvas(img.width, img.height)
    const x = c.getContext('2d')
    x.drawImage(img, 0, 0)
    const d = x.getImageData(0, 0, img.width, img.height)
    let x0 = img.width
    let y0 = img.height
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < img.height; y++) {
        for (let px = 0; px < img.width; px++) {
            const i = (y * img.width + px) * 4
            const v = Math.max(d.data[i], d.data[i + 1], d.data[i + 2])
            d.data[i + 3] = v < 24 ? 0 : Math.min(255, v * 2.2)
            if (v >= 48) {
                if (px < x0) x0 = px
                if (px > x1) x1 = px
                if (y < y0) y0 = y
                if (y > y1) y1 = y
            }
        }
    }
    x.putImageData(d, 0, 0)
    const out = x1 < 0 ? null : { canvas: c, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] }
    keyed.set(img, out)
    return out
}

function drawFitted(ctx, img, [tx, ty, tw, th]) {
    const k = keyBlack(img)
    if (!k) return
    const [bx, by, bw, bh] = k.box
    const s = Math.min(tw / bw, th / bh)
    const dw = bw * s
    const dh = bh * s
    ctx.drawImage(k.canvas, bx, by, bw, bh, tx + (tw - dw) / 2, ty + (th - dh) / 2, dw, dh)
}

function inpaint(bctx, x, y, w, h, k) {
    const X = Math.round(x * k)
    const Y = Math.round(y * k)
    const Wd = Math.round(w * k)
    const Ht = Math.round(h * k)
    const rows = Math.max(2, Math.round(4 * k))
    const top = bctx.getImageData(X, Y - rows - 1, Wd, rows).data
    const bot = bctx.getImageData(X, Y + Ht + 1, Wd, rows).data
    const avg = src => {
        const line = new Float32Array(Wd * 3)
        for (let cx = 0; cx < Wd; cx++) {
            for (let r = 0; r < rows; r++) {
                const i = (r * Wd + cx) * 4
                for (let c = 0; c < 3; c++) line[cx * 3 + c] += src[i + c] / rows
            }
        }
        const rad = Math.max(2, Math.round(7 * k))
        const sm = new Float32Array(Wd * 3)
        for (let cx = 0; cx < Wd; cx++) {
            const from = Math.max(0, cx - rad)
            const to = Math.min(Wd - 1, cx + rad)
            for (let c = 0; c < 3; c++) {
                let t = 0
                for (let j = from; j <= to; j++) t += line[j * 3 + c]
                sm[cx * 3 + c] = t / (to - from + 1)
            }
        }
        return sm
    }
    const t = avg(top)
    const b = avg(bot)
    const out = bctx.createImageData(Wd, Ht)
    for (let ry = 0; ry < Ht; ry++) {
        const f = (ry + 0.5) / Ht
        for (let cx = 0; cx < Wd; cx++) {
            const o = (ry * Wd + cx) * 4
            for (let c = 0; c < 3; c++) out.data[o + c] = Math.round(t[cx * 3 + c] * (1 - f) + b[cx * 3 + c] * f)
            out.data[o + 3] = 255
        }
    }
    bctx.putImageData(out, X, Y)
}

function cardPath(ctx) {
    ctx.beginPath()
    CARD.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.closePath()
}

function fitSize(ctx, text, weight, size, maxW) {
    let s = size
    for (; s > 14; s--) {
        ctx.font = `${weight} ${s}px ${FONT}`
        if (ctx.measureText(text).width <= maxW) break
    }
    return s
}

function shadowText(ctx, text, x, y, color, blur) {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.3)'
    ctx.shadowBlur = blur
    ctx.shadowOffsetY = 1
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
    ctx.restore()
}

function drawStat(ctx, numX, matchX, points, matches) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const pt = `+${points}`
    const ps = fitSize(ctx, pt, 400, 38.5, 190)
    ctx.font = `400 ${ps}px ${FONT}`
    ctx.fillStyle = GREEN
    ctx.fillText(pt, numX, 1114)
    const mt = `${matches} Pertandingan`
    const ms = fitSize(ctx, mt, 400, 24, 200)
    ctx.font = `400 ${ms}px ${FONT}`
    ctx.fillStyle = MATCH_COLOR
    ctx.fillText(mt, matchX, 1145)
}

async function render({ photo, name, rank, left, right }) {
    const [hero, bg, logo] = await Promise.all([
        loadImage(photo),
        fetchImg(BACKGROUND, true),
        fetchImg(LOGO_GLOBAL),
        loadFont()
    ])
    if (!hero.width || !hero.height || hero.width * hero.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')

    const k = bg.width / REF_W
    const canvas = createCanvas(bg.width * SCALE, bg.height * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    const base = createCanvas(bg.width, bg.height)
    const bctx = base.getContext('2d')
    bctx.drawImage(bg, 0, 0)
    for (const [x, y, w, h] of ERASE) inpaint(bctx, x, y, w, h, k)
    ctx.drawImage(base, 0, 0, bg.width, bg.height)
    ctx.scale(k, k)

    ctx.save()
    cardPath(ctx)
    ctx.clip()
    coverRect(ctx, hero, ...CARD_BOX)
    const fade = ctx.createLinearGradient(0, 690, 0, 930)
    fade.addColorStop(0, 'rgba(8,16,40,0)')
    fade.addColorStop(1, 'rgba(8,16,40,0.6)')
    ctx.fillStyle = fade
    ctx.fillRect(CARD_BOX[0], 690, CARD_BOX[2], 290)
    ctx.restore()

    if (logo) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(158, 228, 200, 140)
        ctx.clip()
        drawFitted(ctx, logo, EMBLEM_BOX)
        ctx.restore()
    }

    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const ns = fitSize(ctx, name, 400, 35.5, 380)
    ctx.font = `400 ${ns}px ${FONT}`
    shadowText(ctx, name, 367.5, 810, NAME_COLOR, 3)

    const title = `Global No.${rank}`
    const ts = fitSize(ctx, title, 400, 36, 380)
    ctx.font = `400 ${ts}px ${FONT}`
    shadowText(ctx, title, 371.5, 856, GOLD, 3)

    drawStat(ctx, 257.5, 261, left.points, left.matches)
    drawStat(ctx, 474, 474, right.points, right.matches)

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
    const p = `${usedPrefix || '.'}${command || 'mlrank'}`
    const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null

    if (!source) {
        return say(`Envía o responde a una foto del héroe.\nUso: ${p} nombre|posición|puntos|partidas|puntos2|partidas2\nSolo el nombre es obligatorio; los demás campos son aleatorios si se omiten.`)
    }

    const parts = raw ? raw.split('|').map(s => s.trim()) : []
    const name = parts[0]
    if (!name) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El nombre es obligatorio.\nEjemplo: ${p} Nolan|1|1638|186|325|19`)
    }
    if (name.length > 24) {
        await react(bot, chat, m.raw?.key, '❌')
        return say('El nombre admite hasta 24 caracteres.')
    }

    const nums = []
    const defaults = [rand(1, 100), rand(200, 3000), rand(20, 400), rand(50, 900), rand(5, 120)]
    for (let i = 1; i <= 5; i++) {
        if (parts[i] === undefined || parts[i] === '') {
            nums.push(defaults[i - 1])
            continue
        }
        const n = Number(parts[i].replace(/^\+/, ''))
        const max = i === 1 ? 9999 : 99999
        const min = i === 1 ? 1 : 0
        if (!Number.isInteger(n) || n < min || n > max) {
            await react(bot, chat, m.raw?.key, '❌')
            return say(i === 1 ? 'La posición global debe ser un entero entre 1 y 9999.' : 'Los puntos y partidas deben ser enteros entre 0 y 99999.')
        }
        nums.push(n)
    }
    const [rank, p1, m1, p2, m2] = nums

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = await getPhoto(bot, source)
        const image = await render({
            photo,
            name,
            rank,
            left: { points: p1, matches: m1 },
            right: { points: p2, matches: m2 }
        })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[GLOBALML]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "mlrank",
    aliases: [],
    description: "Genera una clasificación de Mobile Legends.",
    category: "maker",
    execute: handler
};
