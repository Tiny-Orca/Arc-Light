import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas'

const W = 720
const H = 1280
const SCALE = 2
const MAX_BYTES = 10 * 1024 * 1024
const TTL = 3 * 60 * 1000

const pending = new Map()
const active = new Set()

function box(ctx, x, y, w, h, r, color) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fillStyle = color
    ctx.fill()
}

function circle(ctx, x, y, r, color) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
}

function line(ctx, points, color, width) {
    ctx.beginPath()
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.stroke()
}

function avatar(ctx, img, cx, cy, r) {
    const side = Math.min(img.width, img.height)
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.clip()
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, cx - r, cy - r, r * 2, r * 2)
    ctx.restore()
}

function controls(ctx) {
    const y = 989

    circle(ctx, 233, y, 22, '#3c4043')
    box(ctx, 229.5, y - 10, 7, 13, 3.5, '#e8eaed')
    ctx.beginPath()
    ctx.arc(233, y, 7, 0.1 * Math.PI, 0.9 * Math.PI)
    ctx.strokeStyle = '#e8eaed'
    ctx.lineWidth = 2
    ctx.stroke()
    line(ctx, [[233, y + 7], [233, y + 10]], '#e8eaed', 2)

    circle(ctx, 291, y, 22, '#ea4335')
    box(ctx, 282, y - 6, 12, 12, 2, '#ffffff')
    line(ctx, [[295, y - 2], [301, y - 6], [301, y + 6], [295, y + 2]], '#ffffff', 2)
    line(ctx, [[281, y - 10], [302, y + 11]], '#ffffff', 2)

    circle(ctx, 349, y, 22, '#3c4043')
    box(ctx, 339, y - 8, 20, 16, 2, '#e8eaed')
    line(ctx, [[349, y + 4], [349, y - 4]], '#3c4043', 2)
    line(ctx, [[345, y], [349, y - 4], [353, y]], '#3c4043', 2)

    circle(ctx, 407, y, 22, '#3c4043')
    for (const dy of [-7, 0, 7]) circle(ctx, 407, y + dy, 2, '#e8eaed')

    box(ctx, 443, y - 22, 62, 44, 22, '#ea4335')
    ctx.save()
    ctx.translate(474, y)
    ctx.fillStyle = '#ffffff'
    ctx.fill(new Path2D('M-12 2 Q-12 -2 -6 -4 Q0 -6 6 -4 Q12 -2 12 2 L12 4 Q12 5 10 5 L6 4 Q4 3 4 1 L-4 1 Q-4 3 -6 4 L-10 5 Q-12 5 -12 4 Z'))
    ctx.restore()

    ctx.beginPath()
    ctx.arc(686, y, 10, 0, Math.PI * 2)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.stroke()
    circle(ctx, 686, y - 4.5, 1.4, '#ffffff')
    line(ctx, [[686, y - 1], [686, y + 5]], '#ffffff', 2)
}

async function render(topBuffer, bottomBuffer) {
    const images = await Promise.all([loadImage(topBuffer), loadImage(bottomBuffer)])

    if (images.some(i => !i.width || !i.height || i.width * i.height > 25000000)) {
        throw new Error('Dimensiones de la imagen no válidas.')
    }

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.fillStyle = '#202124'
    ctx.fillRect(0, 0, W, H)

    box(ctx, 53, 239, 616, 344, 8, '#35363a')
    box(ctx, 53, 598, 616, 344, 8, '#37383b')
    avatar(ctx, images[0], 361, 411, 89)
    avatar(ctx, images[1], 361, 770, 89)

    ctx.beginPath()
    ctx.roundRect(54.5, 240.5, 613, 341, 7)
    ctx.strokeStyle = '#669df6'
    ctx.lineWidth = 3
    ctx.stroke()
    circle(ctx, 646, 261, 14, '#1a73e8')
    for (const dx of [-6, 0, 6]) circle(ctx, 646 + dx, 261, 2, '#ffffff')

    controls(ctx)

    return canvas.encode('png')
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

const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const handler = async (m, { bot: arcBot, prefix: arcPrefix = '.', command: arcCommand, text: arcText, args: arcArgs = [] }) => {
    const actualBody = String(m.body || '');
    const actualPrefix = arcPrefix || '.';
    const invoked = actualBody.startsWith(actualPrefix) ? actualBody.slice(actualPrefix.length).trimStart().split(/\s+/, 1)[0].toLowerCase() : '';
    const rawInput = actualBody.startsWith(actualPrefix) && invoked ? actualBody.slice(actualPrefix.length).trimStart().slice(invoked.length).trim() : (arcText ?? arcArgs.join(' '));
    const transport = {
        sendMessage: (chat, payload, options) => payload.react ? m.react(payload.react.text) : arcBot.send(chat, payload, options)
    };
    const { sock, usedPrefix, command } = { sock: transport, conn: transport, usedPrefix: actualPrefix, command: invoked || arcCommand, text: rawInput, args: arcArgs, reply: m.reply };
    const chat = m.chat || m.raw?.key?.remoteJid
    const source = isImage(m) ? m : isImage(m.quoted) ? m.quoted : null
    const say = text => sock.sendMessage(chat, { text }, { quoted: m.raw })

    if (!source) return say(`Envía una foto con el texto ${usedPrefix || '.'}${command || 'discordcall'}`)

    try {
        const top = await getPhoto(sock, source)
        const sent = await say('📷 Primera foto recibida. Responde con la segunda antes de 3 minutos.')
        const key = keyOf(m)
        const entry = { top, promptId: sent.key.id }

        clearTimeout(pending.get(key)?.timer)
        entry.timer = setTimeout(() => pending.delete(key), TTL)
        entry.timer.unref?.()
        pending.set(key, entry)
    } catch (error) {
        console.error('[FAKECALLDC2]', error)
        await say(`❌ Error: ${error.message}`)
    }
}

const before = async (m, { bot: arcBot } = {}) => {
    const sock = arcBot ? { sendMessage: (chat, payload, options) => arcBot.send(chat, payload, options) } : null
    const key = keyOf(m)
    const entry = pending.get(key)

    if (!sock || !entry || !isImage(m)) return false

    const quotedId = m.quoted?.id || m.quoted?.key?.id || m.msg?.contextInfo?.stanzaId

    if (quotedId !== entry.promptId || active.has(key)) return false

    const chat = m.chat || m.raw?.key?.remoteJid
    active.add(key)
    clearTimeout(entry.timer)
    pending.delete(key)

    try {
        const image = await render(entry.top, await getPhoto(sock, m))
        await sock.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
    } catch (error) {
        console.error('[FAKECALLDC2]', error)
        await sock.sendMessage(chat, { text: `❌ Error: ${error.message}. Vuelve a empezar con la primera foto.` }, { quoted: m.raw })
    } finally {
        active.delete(key)
    }

    return true
}

export default {
    name: "discordcall",
    aliases: [],
    description: "Genera una videollamada de Discord con dos fotos.",
    category: "maker",
    execute: handler,
    before
};
