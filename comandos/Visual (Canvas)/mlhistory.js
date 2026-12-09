import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const W = 736
const H = 1308
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const CW = 445
const CH = 1093
const CY = 152
const FONT = `'Noto Sans','SF Pro Display','Helvetica Neue','Inter','DejaVu Sans',Arial,sans-serif`
const SERIF = `'Noto Serif','DejaVu Serif',Georgia,'Times New Roman',serif`
const Bintang = 'https://u.pone.rs/fkhoirre.jpg'
const IMO = 'https://u.pone.rs/leokxljh.jpg'

const ASSET_URL = {
    head: 'https://u.pone.rs/ihnmzara.jpg',
    low: 'https://u.pone.rs/ndtqgvmi.jpg',
    rimL: 'https://u.pone.rs/nhkhlhod.jpg',
    rimR: 'https://u.pone.rs/fegbynna.jpg',
    sword: 'https://u.pone.rs/ayhbbyfc.jpg'
}
const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf'
]

const active = new Set()
const imgCache = new Map()

const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

async function fetchImg(url) {
    if (imgCache.has(url)) return imgCache.get(url) || null
    let img = false
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error('img')
        img = await loadImage(Buffer.from(await res.arrayBuffer()))
    } catch {}
    imgCache.set(url, img)
    return img || null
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

const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1))

function fmtTime(date) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(date)
    const g = t => parts.find(p => p.type === t).value
    return `${g('day')}/${g('month')} ${g('hour')}:${g('minute')}`
}

function starPath(ctx, cx, cy, outer, inner, points) {
    ctx.beginPath()
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 ? inner : outer
        const a = (Math.PI * i) / points - Math.PI / 2
        const x = cx + Math.cos(a) * r
        const y = cy + Math.sin(a) * r
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
    }
    ctx.closePath()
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

function containLighten(ctx, img, cx, cy, bw, bh) {
    const k = Math.min(bw / img.width, bh / img.height)
    const dw = img.width * k
    const dh = img.height * k
    ctx.save()
    ctx.globalCompositeOperation = 'lighten'
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh)
    ctx.restore()
}

const SKY = [
    [0, [54, 75, 129]],
    [104, [63, 85, 134]],
    [188, [69, 94, 134]],
    [305, [68, 100, 137]],
    [527, [78, 111, 147]],
    [762, [105, 131, 148]],
    [867, [114, 133, 147]],
    [1108, [87, 113, 135]],
    [1187, [98, 113, 125]],
    [1228, [68, 94, 111]],
    [1244, [70, 93, 108]]
]

const SKY_FOOT = [
    [1245, [[69, 106, 119], [70, 104, 117], [73, 99, 111], [73, 95, 108], [70, 92, 107], [70, 93, 107], [69, 91, 106], [65, 90, 105], [64, 87, 103]]],
    [1262, [[65, 102, 120], [68, 105, 121], [80, 109, 121], [78, 102, 116], [80, 99, 110], [76, 97, 110], [74, 95, 109], [66, 92, 108], [67, 92, 109]]],
    [1278, [[59, 97, 118], [60, 102, 119], [75, 109, 120], [76, 109, 120], [86, 103, 112], [84, 100, 108], [69, 92, 108], [70, 93, 109], [66, 91, 111]]],
    [1296, [[54, 97, 115], [55, 100, 116], [64, 107, 121], [66, 108, 122], [74, 105, 119], [86, 100, 108], [69, 92, 105], [69, 90, 105], [73, 95, 108]]]
]

const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`

function drawSky(ctx) {
    const end = CY + CH
    const g = ctx.createLinearGradient(0, 0, 0, end - 1)
    for (const [y, c] of SKY) g.addColorStop(y / (end - 1), rgb(c))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, end)

    for (let y = end; y < H; y++) {
        let i = 0
        while (i < SKY_FOOT.length - 2 && y + 0.5 > SKY_FOOT[i + 1][0]) i++
        const [y0, a] = SKY_FOOT[i]
        const [y1, b] = SKY_FOOT[i + 1]
        const t = Math.min(1, Math.max(0, (y + 0.5 - y0) / (y1 - y0)))
        const row = ctx.createLinearGradient(0, 0, W, 0)
        a.forEach((c, k) => {
            row.addColorStop(k / (a.length - 1), rgb(c.map((v, n) => Math.round(v + (b[k][n] - v) * t))))
        })
        ctx.fillStyle = row
        ctx.fillRect(0, y, W, 1)
    }
}

const HERO_Y = 139
const HERO_H = 661
const BASE = [31, 42, 62]
const NUM = `'MLNum',${FONT}`

function drawStarIcon(ctx, img, cx, cy, size) {
    if (img) {
        containLighten(ctx, img, cx, cy, size * 1.2, size * 1.2)
        return
    }
    starPath(ctx, cx, cy, size * 0.38, size * 0.16, 5)
    const g = ctx.createLinearGradient(cx, cy - size / 2, cx, cy + size / 2)
    g.addColorStop(0, '#ffc6f2')
    g.addColorStop(1, '#d66bd0')
    ctx.fillStyle = g
    ctx.fill()
}

function drawChevrons(ctx, x, cy) {
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'
    ctx.lineWidth = 2
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'butt'
    for (const dx of [0, 8]) {
        ctx.beginPath()
        ctx.moveTo(x + dx, cy - 7.5)
        ctx.lineTo(x + dx + 7, cy)
        ctx.lineTo(x + dx, cy + 7.5)
        ctx.stroke()
    }
    ctx.restore()
}

async function fetchBuf(url, ms = 15000) {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
}

function toCanvas(img) {
    const c = createCanvas(img.width, img.height)
    c.getContext('2d').drawImage(img, 0, 0)
    return c
}

function fixLow(img) {
    const c = toCanvas(img)
    const x = c.getContext('2d')
    const id = x.getImageData(0, 0, c.width, 16)
    if (id.data[3] < 255) return img
    for (let y = 0; y < 16; y++) {
        const a = Math.min(255, 7 + 16 * y)
        for (let i = 0; i < c.width; i++) id.data[(y * c.width + i) * 4 + 3] = a
    }
    x.putImageData(id, 0, 0)
    return c
}

function fixSword(img) {
    const c = toCanvas(img)
    const x = c.getContext('2d')
    const id = x.getImageData(0, 0, c.width, c.height)
    const d = id.data
    if (d[3] < 255) return img
    const at = (px, py) => (py * c.width + px) * 4
    const corners = [at(0, 0), at(c.width - 1, 0), at(0, c.height - 1), at(c.width - 1, c.height - 1)]
    const m = [0, 1, 2].map(k => corners.reduce((s, o) => s + d[o + k], 0) / 4)
    const [lo, hi] = (m[0] + m[1] + m[2]) / 3 > 128 ? [70, 130] : [0, 48]
    for (let i = 0; i < d.length; i += 4) {
        const diff = Math.max(Math.abs(d[i] - m[0]), Math.abs(d[i + 1] - m[1]), Math.abs(d[i + 2] - m[2]))
        d[i + 3] = Math.round(Math.min(1, Math.max(0, (diff - lo) / (hi - lo))) * 255)
    }
    x.putImageData(id, 0, 0)
    return c
}

let assetsReady = null
function loadAssets() {
    if (!assetsReady) {
        assetsReady = (async () => {
            const out = {}
            await Promise.all(
                Object.entries(ASSET_URL).map(async ([k, url]) => {
                    try {
                        out[k] = await loadImage(await fetchBuf(url))
                    } catch (e) {
                        throw new Error(`No se pudo cargar el recurso ${k} (${e.message})`)
                    }
                })
            )
            out.low = fixLow(out.low)
            out.sword = fixSword(out.sword)
            for (const url of FONT_URLS) {
                try {
                    const buf = await fetchBuf(url, 30000)
                    if (buf.length > 50000 && GlobalFonts.register(buf, 'MLNum')) break
                } catch {}
            }
            return out
        })().catch(e => {
            assetsReady = null
            throw e
        })
    }
    return assetsReady
}

function drawCard(ctx, x, d, a) {
    ctx.save()
    ctx.translate(x, CY)

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, CW, CH)
    ctx.clip()
    ctx.fillStyle = rgb(BASE)
    ctx.fillRect(0, 0, CW, CH)
    coverRect(ctx, a.hero, 0, HERO_Y, CW, HERO_H)
    const fade = ctx.createLinearGradient(0, 590, 0, 800)
    for (const [t, al] of [[0, 0], [0.286, 0.28], [0.524, 0.55], [0.762, 0.78], [0.952, 0.94], [1, 0.97]]) {
        fade.addColorStop(t, `rgba(${BASE[0]},${BASE[1]},${BASE[2]},${al})`)
    }
    ctx.fillStyle = fade
    ctx.fillRect(0, 590, CW, 210)
    ctx.restore()

    ctx.drawImage(a.rimL, -4, HERO_Y)
    ctx.drawImage(a.rimR, CW, HERO_Y)
    ctx.drawImage(a.head, -4, -4)
    ctx.drawImage(a.low, -4, 768)

    const pg = ctx.createLinearGradient(329, 0, CW, 0)
    pg.addColorStop(0, 'rgba(10,20,40,0.75)')
    pg.addColorStop(1, 'rgba(10,20,40,0.08)')
    ctx.fillStyle = pg
    ctx.fillRect(329, HERO_Y, CW - 329, 75)
    ctx.drawImage(a.sword, 299, 146)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.font = `400 39px ${NUM}`
    ctx.fillStyle = 'rgb(120,250,182)'
    ctx.fillText(`+${d.points}`, 350, 195)

    if (a.imo) {
        containLighten(ctx, a.imo, 40, 737, 74, 88)
        containLighten(ctx, a.imo, 280, 737, 74, 88)
    }
    drawStarIcon(ctx, a.star, 130, 732, 41)
    drawStarIcon(ctx, a.star, 372, 732, 41)
    ctx.font = `400 18.5px ${NUM}`
    ctx.fillStyle = 'rgb(247,239,210)'
    ctx.fillText(String(d.from), 154.5, 744)
    ctx.fillText(String(d.to), 394, 744)
    drawChevrons(ctx, 212.5, 739.5)

    ctx.font = `400 30px ${NUM}`
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.fillText(String(d.kill), 94, 912)
    ctx.fillText(String(d.death), 226.5, 912)
    ctx.fillText(String(d.assist), 358, 912)

    ctx.textAlign = 'center'
    ctx.font = `400 30px ${NUM}`
    ctx.fillStyle = 'rgba(255,255,255,0.38)'
    ctx.fillText(d.time, 223, 1073)

    ctx.restore()
}

async function render({ photo, stars, kda }) {
    const hero = await loadImage(photo)
    if (!hero.width || !hero.height || hero.width * hero.height > 25000000) throw new Error('Dimensiones de la imagen no válidas.')
    const [star, imo, tpl] = await Promise.all([fetchImg(Bintang), fetchImg(IMO), loadAssets()])
    const assets = { hero, star, imo, ...tpl }

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    drawSky(ctx)

    const now = new Date()
    const earlier = new Date(now.getTime() - rand(20, 45) * 60000)
    const points = rand(30, 120)

    const latest = {
        from: stars - 1,
        to: stars,
        kill: kda[0] ?? rand(8, 22),
        death: kda[1] ?? rand(0, 5),
        assist: kda[2] ?? rand(3, 12),
        points,
        time: fmtTime(now)
    }
    const previous = {
        from: stars - 2,
        to: stars - 1,
        kill: rand(8, 22),
        death: rand(0, 5),
        assist: rand(3, 12),
        points,
        time: fmtTime(earlier)
    }

    drawCard(ctx, -88, latest, assets)
    drawCard(ctx, 383, previous, assets)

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
    const p = `${usedPrefix || '.'}${command || 'mlhistory'}`
    const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null

    if (!source) {
        return say(`Envía o responde a una foto del héroe.\nUso: ${p} estrellas|bajas|muertes|asistencias\nEjemplo: ${p} 500|20|2|7 (solo las estrellas son obligatorias).`)
    }

    const parts = raw ? raw.split('|').map(s => s.trim()) : []
    let stars = rand(100, 900)
    if (parts[0]) {
        stars = Number(parts[0])
        if (!Number.isInteger(stars) || stars < 3 || stars > 9999) {
            await react(bot, chat, m.raw?.key, '❌')
            return say('Las estrellas deben ser un número entero entre 3 y 9999.')
        }
    }
    const kda = []
    for (let i = 1; i <= 3; i++) {
        if (parts[i] === undefined || parts[i] === '') {
            kda.push(undefined)
            continue
        }
        const n = Number(parts[i])
        if (!Number.isInteger(n) || n < 0 || n > 99) {
            await react(bot, chat, m.raw?.key, '❌')
            return say('Las bajas, muertes y asistencias deben ser enteros entre 0 y 99.')
        }
        kda.push(n)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const photo = await getPhoto(bot, source)
        const image = await render({ photo, stars, kda })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[HISTORYML]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "mlhistory",
    aliases: [],
    description: "Genera un historial de partidas de Mobile Legends.",
    category: "maker",
    execute: handler
};
