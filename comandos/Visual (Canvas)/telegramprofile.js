import { createCanvas, loadImage, GlobalFonts, Path2D } from '@napi-rs/canvas'

const VERSION = '1.4.0'

const DISPLAY = {
    verified: true,
    song: 'Let Down',
    artist: 'Radiohead',
    subscribers: '5 subscribers',
    status: 'last seen recently',
    businessHours: true
}

const W = 864
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const C = {
    bg: '#000000',
    card: '#191c1f',
    text: '#fafafa',
    muted: '#85878b',
    line: '#303337',
    green: '#4bb443'
}

const fontSources = [
    ['https://raw.githubusercontent.com/sinjii22/alya-assets/main/telegramprofile/Roboto-Regular.ttf', 'TGProfile UI'],
    ['https://raw.githubusercontent.com/sinjii22/alya-assets/main/telegramprofile/Roboto-Medium.ttf', 'TGProfile Medium'],
    ['https://raw.githubusercontent.com/sinjii22/alya-assets/main/telegramprofile/NotoSansArabic-Regular.ttf', 'TGProfile Arabic'],
    ['https://raw.githubusercontent.com/sinjii22/alya-assets/main/telegramprofile/DejaVuSans.ttf', 'TGProfile Symbols']
]

const registeredFonts = new Set()
let fontLoading = null

function validFont(buffer) {
    if (buffer.length < 12) return false

    return buffer.readUInt32BE(0) === 0x00010000 ||
        ['OTTO', 'ttcf', 'true'].includes(buffer.toString('ascii', 0, 4))
}

async function downloadFont(url, alias) {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(20000)
    })

    const file = url.split('/').pop()
    const limit = 5 * 1024 * 1024

    if (!response.ok) {
        await response.body?.cancel()
        throw new Error(`${file}: HTTP ${response.status}`)
    }

    if (Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel()
        throw new Error(`${file}: la fuente supera 5 MB`)
    }

    const chunks = []
    let bytes = 0

    for await (const chunk of response.body) {
        bytes += chunk.length

        if (bytes > limit) {
            throw new Error(`${file}: la fuente supera 5 MB`)
        }

        chunks.push(chunk)
    }

    const buffer = Buffer.concat(chunks)

    if (!validFont(buffer)) {
        throw new Error(`${file}: datos de fuente no válidos`)
    }

    if (!GlobalFonts.register(buffer, alias) && !GlobalFonts.has(alias)) {
        throw new Error(`${file}: no se pudo registrar la fuente`)
    }

    registeredFonts.add(alias)
}

async function ensureTelegramFonts() {
    if (!fontLoading) {
        fontLoading = (async () => {
            const results = await Promise.allSettled(
                fontSources.map(async ([url, alias]) => {
                    if (registeredFonts.has(alias)) return
                    await downloadFont(url, alias)
                })
            )

            const failed = results.find(result => result.status === 'rejected')

            if (failed) throw failed.reason
        })().catch(cause => {
            fontLoading = null

            const error = new Error(
                'No se pudieron cargar las fuentes de GitHub. Comprueba la conexión.',
                { cause }
            )

            error.telegramStage = 'fuente de GitHub'
            throw error
        })
    }

    return fontLoading
}

const segmenter = new Intl.Segmenter('id', {
    granularity: 'grapheme'
})

const graphemes = value =>
    [...segmenter.segment(value)].map(item => item.segment)

const active = new Set()

function font(ctx, size, medium = false) {
    const family = medium && registeredFonts.has('TGProfile Medium')
        ? 'TGProfile Medium'
        : 'TGProfile UI'

    ctx.font = `${size}px "${family}", "TGProfile Arabic", "TGProfile Symbols", Arial, sans-serif`
}

function label(ctx, value, x, y, size, color = C.text, align = 'left', medium = false) {
    font(ctx, size, medium)
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(value, x, y)
}

function roundedPath(ctx, x, y, w, h, radius) {
    const r = Math.max(0, Math.min(radius, w / 2, h / 2))

    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.arcTo(x + w, y, x + w, y + r, r)
    ctx.lineTo(x + w, y + h - r)
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
    ctx.lineTo(x + r, y + h)
    ctx.arcTo(x, y + h, x, y + h - r, r)
    ctx.lineTo(x, y + r)
    ctx.arcTo(x, y, x + r, y, r)
    ctx.closePath()
}

function rounded(ctx, x, y, w, h, radius, color) {
    roundedPath(ctx, x, y, w, h, radius)
    ctx.fillStyle = color
    ctx.fill()
}

function line(ctx, x1, y1, x2, y2, color = C.line, width = 1.6) {
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke()
}

function ellipsis(ctx, text, width) {
    if (ctx.measureText(text).width <= width) return text

    const chars = graphemes(text)

    while (
        chars.length &&
        ctx.measureText(chars.join('') + '…').width > width
    ) {
        chars.pop()
    }

    return chars.join('') + '…'
}

function wrap(ctx, text, width) {
    const lines = []

    for (const paragraph of text.split('\n')) {
        let row = ''

        for (const word of paragraph.split(/\s+/u).filter(Boolean)) {
            const combined = row ? `${row} ${word}` : word

            if (ctx.measureText(combined).width <= width) {
                row = combined
                continue
            }

            if (row) lines.push(row)

            row = ''

            for (const char of graphemes(word)) {
                if (row && ctx.measureText(row + char).width > width) {
                    lines.push(row)
                    row = ''
                }

                row += char
            }
        }

        lines.push(row)
    }

    return lines
}

function initials(value) {
    return value
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map(item => graphemes(item)[0] || '')
        .join('')
        .toUpperCase()
}

function avatar(ctx, img, cx, cy, r, fallback) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.clip()

    if (img) {
        const side = Math.min(img.width, img.height)

        ctx.drawImage(
            img,
            (img.width - side) / 2,
            (img.height - side) / 2,
            side,
            side,
            cx - r,
            cy - r,
            r * 2,
            r * 2
        )
    } else {
        const gradient = ctx.createLinearGradient(
            cx - r,
            cy - r,
            cx + r,
            cy + r
        )

        gradient.addColorStop(0, '#439bd6')
        gradient.addColorStop(1, '#285ea5')

        ctx.fillStyle = gradient
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2)

        label(
            ctx,
            initials(fallback),
            cx,
            cy + r * 0.27,
            r * 0.75,
            '#ffffff',
            'center',
            true
        )
    }

    ctx.restore()
}

function icon(ctx, type, x, y, size, color = C.text) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size / 48, size / 48)

    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 4.3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    if (type === 'call') {
        ctx.fill(new Path2D(
            'M12 3 C9 1 3 6 3 12 C3 27 21 45 36 45 C42 45 47 39 45 36 L36 30 Q33 28 31 31 L28 35 Q18 30 13 20 L17 17 Q20 15 18 12 Z'
        ))
    } else if (type === 'mute') {
        ctx.fill(new Path2D(
            'M7 36 Q7 32 11 29 L12 19 Q12 8 20 6 L20 4 Q24 -1 28 4 L28 6 Q36 8 36 19 L37 29 Q41 32 41 36 Q41 38 38 38 L10 38 Q7 38 7 36 Z M18 42 Q24 51 30 42 Z'
        ))
    } else if (type === 'search') {
        ctx.beginPath()
        ctx.arc(21, 20, 16, 0, Math.PI * 2)
        ctx.stroke()
        line(ctx, 33, 32, 45, 44, color, 4.3)
    } else if (type === 'more') {
        for (const cx of [7, 24, 41]) {
            ctx.beginPath()
            ctx.arc(cx, 24, 4.8, 0, Math.PI * 2)
            ctx.fill()
        }
    } else if (type === 'music') {
        ctx.fill(new Path2D(
            'M17 8 L42 3 L42 34 C42 44 27 46 27 37 C27 32 33 29 37 30 L37 12 L22 15 L22 39 C22 48 7 49 7 41 C7 36 13 33 17 34 Z'
        ))
    } else if (type === 'chevron') {
        ctx.beginPath()
        ctx.moveTo(18, 8)
        ctx.lineTo(33, 24)
        ctx.lineTo(18, 40)
        ctx.stroke()
    } else if (type === 'down') {
        ctx.beginPath()
        ctx.moveTo(7, 16)
        ctx.lineTo(24, 32)
        ctx.lineTo(41, 16)
        ctx.stroke()
    }

    ctx.restore()
}

function verified(ctx, x, y, r = 18) {
    ctx.beginPath()

    for (let i = 0; i < 24; i++) {
        const angle = -Math.PI / 2 + i * Math.PI / 12
        const rad = i % 2 ? r * 0.83 : r
        const px = x + Math.cos(angle) * rad
        const py = y + Math.sin(angle) * rad

        if (i) ctx.lineTo(px, py)
        else ctx.moveTo(px, py)
    }

    ctx.closePath()
    ctx.fillStyle = '#ffffff'
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(x - 7, y)
    ctx.lineTo(x - 2, y + 5)
    ctx.lineTo(x + 8, y - 6)
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = 3.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
}

function qrIcon(ctx, x, y) {
    ctx.save()
    ctx.strokeStyle = '#f1f1f1'
    ctx.lineWidth = 3

    for (const [dx, dy] of [[0, 0], [23, 0], [0, 23]]) {
        roundedPath(ctx, x + dx, y + dy, 16, 16, 4)
        ctx.stroke()
    }

    for (const [dx, dy] of [
        [24, 24],
        [34, 24],
        [24, 34],
        [35, 35]
    ]) {
        rounded(ctx, x + dx, y + dy, 4, 4, 1, '#f1f1f1')
    }

    ctx.restore()
}

function parseTelegramProfile(text) {
    const parts = String(text || '').split('|')

    if (parts.length < 5) {
        throw new Error(
            'Introduce cinco campos: nombre|canal|usuario|cumpleaños|biografía.'
        )
    }

    let [name, channel, username, birthday, ...bioParts] = parts

    const clean = value => value
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim()

    name = clean(name).replace(/\s+/gu, ' ')
    channel = clean(channel).replace(/\s+/gu, ' ')
    username = clean(username).replace(/^@+/, '')
    birthday = clean(birthday).replace(/\s+/gu, ' ')

    const bio = clean(
        bioParts.join('|').replace(/\\n/g, '\n')
    )

    if (![name, channel, username, birthday, bio].every(Boolean)) {
        throw new Error(
            'Los cinco campos son obligatorios.'
        )
    }

    if (!/^[a-zA-Z0-9_]{1,32}$/.test(username)) {
        throw new Error(
            'El usuario admite hasta 32 letras, números o guiones bajos.'
        )
    }

    for (const [value, max, field] of [
        [name, 96, 'Nombre'],
        [channel, 96, 'Canal'],
        [birthday, 48, 'Cumpleaños'],
        [bio, 700, 'Bio']
    ]) {
        if ([...value].length > max) {
            throw new Error(`${field}: máximo ${max} caracteres.`)
        }
    }

    if (bio.split('\n').length > 16) {
        throw new Error('La biografía admite hasta 16 líneas.')
    }

    return {
        name,
        channel,
        username: `@${username}`,
        birthday,
        bio
    }
}

async function decodePhoto(buffer, required = false) {
    try {
        if (
            !Buffer.isBuffer(buffer) ||
            !buffer.length ||
            buffer.length > MAX_PHOTO_BYTES
        ) {
            throw new Error('Tamaño de imagen no válido.')
        }

        const img = await loadImage(buffer)

        if (
            !img.width ||
            !img.height ||
            img.width * img.height > 25000000
        ) {
            throw new Error('Dimensiones de la imagen no válidas.')
        }

        return img
    } catch {
        if (required) {
            throw new Error(
                'Imagen ilegible. Responde a un JPG, PNG o WebP de hasta 10 MB.'
            )
        }

        return null
    }
}

async function renderTelegramProfile(data, profileBuffer, channelBuffer = null) {
    const [profileImage, channelImage] = await Promise.all([
        decodePhoto(profileBuffer, true),
        decodePhoto(channelBuffer)
    ])

    await ensureTelegramFonts()

    const measure = createCanvas(1, 1).getContext('2d')
    font(measure, 36)

    const bioLines = wrap(measure, data.bio, 730)
    const bioEnd = 1270 + (bioLines.length - 1) * 44
    const bioDivider = bioEnd + 42

    const detailsBottom = DISPLAY.businessHours
        ? bioDivider + 155
        : bioEnd + 48

    const h = Math.max(1450, detailsBottom + 36)
    const canvas = createCanvas(W, h)
    const ctx = canvas.getContext('2d')

    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, W, h)

    rounded(ctx, 33, 28, 86, 86, 43, '#17191b')

    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(83, 51)
    ctx.lineTo(64, 71)
    ctx.lineTo(83, 91)
    ctx.strokeStyle = C.text
    ctx.lineWidth = 5.5
    ctx.stroke()
    ctx.restore()

    avatar(ctx, profileImage, 432, 130, 98, data.name)

    let nameSize = 54
    font(ctx, nameSize, true)

    const availableName = DISPLAY.verified ? 700 : 752

    while (
        nameSize > 32 &&
        ctx.measureText(data.name).width > availableName
    ) {
        font(ctx, --nameSize, true)
    }

    const shownName = ellipsis(ctx, data.name, availableName)
    const nameWidth = ctx.measureText(shownName).width
    const total = nameWidth + (DISPLAY.verified ? 48 : 0)
    const nameX = (W - total) / 2

    label(ctx, shownName, nameX, 305, nameSize, C.text, 'left', true)

    if (DISPLAY.verified) {
        verified(ctx, nameX + nameWidth + 30, 305 - nameSize * 0.36)
    }

    font(ctx, 34)

    const statusWidth = ctx.measureText(DISPLAY.status).width
    const statusX = (W - statusWidth - 43) / 2

    ctx.save()
    ctx.translate(statusX, 327)
    ctx.fillStyle = '#ffffff'
    ctx.fill(new Path2D(
        'M0 3 Q13 -2 26 3 L26 13 Q26 25 13 32 Q0 25 0 13 Z'
    ))
    label(ctx, '1', 13, 23, 23, '#111111', 'center', true)
    ctx.restore()

    label(
        ctx,
        DISPLAY.status,
        statusX + 43,
        352,
        34,
        C.muted
    )

    for (const [index, type] of ['call', 'mute', 'search', 'more'].entries()) {
        const x = 33 + index * 204

        rounded(ctx, x, 404, 186, 120, 34, C.card)
        icon(ctx, type, x + 70, 426, 46)
        label(ctx, type, x + 93, 500, 26, C.text, 'center')
    }

    font(ctx, 28)

    const songWidth = ctx.measureText(DISPLAY.song).width
    const artist = ` - ${DISPLAY.artist}`
    const artistWidth = ctx.measureText(artist).width
    const musicX = (W - songWidth - artistWidth - 66) / 2

    icon(ctx, 'music', musicX, 550, 30)
    label(ctx, DISPLAY.song, musicX + 40, 575, 28)
    label(
        ctx,
        artist,
        musicX + 40 + songWidth,
        575,
        28,
        C.muted
    )

    icon(
        ctx,
        'chevron',
        musicX + 47 + songWidth + artistWidth,
        552,
        24,
        C.muted
    )

    label(ctx, 'CHANNEL', 67, 633, 28, C.muted)
    label(ctx, DISPLAY.subscribers, 797, 633, 28, C.muted, 'right')

    rounded(ctx, 33, 654, 798, 176, 60, C.card)
    avatar(ctx, channelImage, 130, 742, 64, data.channel)

    const date = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        timeZone: 'Asia/Jakarta'
    }).format(new Date())

    label(ctx, date, 793, 714, 29, C.muted, 'right')

    font(ctx, 34, true)

    label(
        ctx,
        ellipsis(ctx, data.channel, 475),
        213,
        714,
        34,
        C.text,
        'left',
        true
    )

    icon(ctx, 'call', 215, 735, 39, '#686d71')

    rounded(ctx, 33, 879, 798, detailsBottom - 879, 60, C.card)

    label(ctx, 'username', 67, 937, 30, '#e0e1e3')

    let usernameSize = 36
    font(ctx, usernameSize)

    while (
        usernameSize > 18 &&
        ctx.measureText(data.username).width > 667
    ) {
        font(ctx, --usernameSize)
    }

    label(ctx, data.username, 67, 983, usernameSize)
    qrIcon(ctx, 757, 933)

    line(ctx, 67, 1025, 797, 1025)

    label(ctx, 'birthday', 67, 1084, 30, '#e0e1e3')

    font(ctx, 36)

    label(
        ctx,
        ellipsis(ctx, data.birthday, 730),
        67,
        1128,
        36
    )

    line(ctx, 67, 1171, 797, 1171)
    label(ctx, 'bio', 67, 1228, 30, '#e0e1e3')

    bioLines.forEach((row, i) => {
        const y = 1270 + i * 44

        label(ctx, row, 67, y, 36)

        if (!/[\u0590-\u08ff]/u.test(row)) {
            for (const match of row.matchAll(/@[a-zA-Z0-9_]+/g)) {
                const x = 67 + ctx.measureText(
                    row.slice(0, match.index)
                ).width

                line(
                    ctx,
                    x,
                    y + 4,
                    x + ctx.measureText(match[0]).width,
                    y + 4,
                    C.text,
                    1.5
                )
            }
        }
    })

    if (DISPLAY.businessHours) {
        line(ctx, 67, bioDivider, 797, bioDivider)

        label(
            ctx,
            'business hours',
            67,
            bioDivider + 58,
            30,
            '#e0e1e3'
        )

        label(
            ctx,
            'Open',
            67,
            bioDivider + 103,
            33,
            C.green
        )

        label(
            ctx,
            'open 24 hours',
            759,
            bioDivider + 103,
            30,
            C.muted,
            'right'
        )

        icon(
            ctx,
            'down',
            776,
            bioDivider + 82,
            25,
            C.muted
        )
    }

    try {
        const output = typeof canvas.toBuffer === 'function'
            ? await canvas.toBuffer('image/png')
            : await canvas.encode('png')

        const buffer = Buffer.isBuffer(output)
            ? output
            : Buffer.from(output)

        const signature = Buffer.from([
            137, 80, 78, 71, 13, 10, 26, 10
        ])

        if (
            buffer.length < 8 ||
            !buffer.subarray(0, 8).equals(signature)
        ) {
            throw new Error('El resultado no es un PNG válido.')
        }

        return buffer
    } catch (cause) {
        const error = cause instanceof Error
            ? cause
            : new Error(String(cause))

        error.telegramStage = 'exportación PNG'
        throw error
    }
}

function help(prefix, command) {
    return (
        `Uso: ${prefix}${command} nombre|canal|usuario|cumpleaños|biografía\n` +
        `Responde a una foto de perfil. La foto del canal utiliza tu foto de WhatsApp. Usa \\n para saltos de línea en la biografía.`
    )
}

function errorDetail(error) {
    return String(
        error?.message || error?.code || error || 'Error desconocido'
    )
        .replace(/https?:\/\/[^\s]+/gi, '[URL]')
        .split(/\r?\n/)[0]
        .slice(0, 280)
}

function errorReport(stage, error) {
    const actualStage = error?.telegramStage || stage
    const details = errorDetail(error)

    return (
        `❌ *ERROR AL GENERAR EL PERFIL DE TELEGRAM*\n\n` +
        `Etapa: ${actualStage}\n` +
        `${details}\n\n` +
        `Plugin ${VERSION} | Node ${process.version}`
    )
}

async function channelPhoto(sock, m) {
    try {
        let sender = m.sender ||
            m.raw?.key?.participant ||
            m.raw?.key?.remoteJid

        if (
            !sender ||
            sender.endsWith('@g.us') ||
            typeof sock.profilePictureUrl !== 'function'
        ) {
            return null
        }

        let url

        try {
            url = await sock.profilePictureUrl(sender, 'image')
        } catch {
            if (!sender.endsWith('@lid')) return null

            const alternate =
                m.raw?.key?.participantAlt ||
                m.raw?.key?.remoteJidAlt

            if (!alternate || !alternate.endsWith('@s.whatsapp.net')) {
                return null
            }

            url = await sock.profilePictureUrl(alternate, 'image')
        }

        if (!url || !/^https:\/\//i.test(url)) return null

        const response = await fetch(url, {
            signal: AbortSignal.timeout(8000)
        })

        if (!response.ok) {
            await response.body?.cancel()
            return null
        }

        if (
            Number(response.headers.get('content-length')) >
            3 * 1024 * 1024
        ) {
            await response.body?.cancel()
            return null
        }

        const chunks = []
        let bytes = 0

        for await (const chunk of response.body) {
            bytes += chunk.length

            if (bytes > 3 * 1024 * 1024) {
                throw new Error('La foto de perfil es demasiado grande.')
            }

            chunks.push(chunk)
        }

        return Buffer.concat(chunks)
    } catch {
        return null
    }
}

async function quotedPhoto(sock, quoted) {
    let mime = quoted.mimetype || quoted.msg?.mimetype || ''
    let content = quoted.message

    for (let i = 0; content && i < 5; i++) {
        const media = content.imageMessage || content.documentMessage

        if (media) {
            mime ||= media.mimetype ||
                (content.imageMessage ? 'image/jpeg' : '')
            break
        }

        content =
            content.ephemeralMessage?.message ||
            content.viewOnceMessage?.message ||
            content.viewOnceMessageV2?.message ||
            content.documentWithCaptionMessage?.message
    }

    if (
        !mime.startsWith('image/') &&
        quoted.type !== 'imageMessage'
    ) {
        throw new Error('Responde a una imagen, no a video, texto ni audio.')
    }

    const declaredSize = Number(
        quoted.msg?.fileLength || 0
    )

    if (declaredSize > MAX_PHOTO_BYTES) {
        throw new Error('La foto no debe superar 10 MB.')
    }

    let buffer

    if (typeof quoted.download === 'function') {
        buffer = await quoted.download()
    } else if (typeof sock.downloadMediaMessage === 'function') {
        buffer = await sock.downloadMediaMessage(quoted)
    } else {
        throw new Error(
            'La descarga de imágenes no está disponible.'
        )
    }

    if (buffer instanceof Uint8Array && !Buffer.isBuffer(buffer)) {
        buffer = Buffer.from(buffer)
    }

    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new Error(
            'No se pudo descargar la foto. Envíala nuevamente y responde a ella.'
        )
    }

    if (buffer.length > MAX_PHOTO_BYTES) {
        throw new Error('La foto no debe superar 10 MB.')
    }

    return buffer
}

const handler = async (m, { bot: arcBot, prefix: arcPrefix = '.', command: arcCommand, text: arcText, args: arcArgs = [] }) => {
    const actualBody = String(m.body || '');
    const actualPrefix = arcPrefix || '.';
    const invoked = actualBody.startsWith(actualPrefix) ? actualBody.slice(actualPrefix.length).trimStart().split(/\s+/, 1)[0].toLowerCase() : '';
    const rawInput = actualBody.startsWith(actualPrefix) && invoked ? actualBody.slice(actualPrefix.length).trimStart().slice(invoked.length).trim() : (arcText ?? arcArgs.join(' '));
    const socket = arcBot.sock;
    const transport = {
        sendMessage: (chat, payload, options) => payload.react ? m.react(payload.react.text) : arcBot.send(chat, payload, options),
        profilePictureUrl: (...values) => socket.profilePictureUrl(...values)
    };
    const { sock, text, usedPrefix, command } = { sock: transport, conn: transport, usedPrefix: actualPrefix, command: invoked || arcCommand, text: rawInput, args: arcArgs, reply: m.reply };
    const prefix = usedPrefix || '.'
    const cmd = command || 'telegramprofile'
    const input = (text || m.args?.join(' ') || '').trim()
    const chat = m.chat || m.raw?.key?.remoteJid

    const reply = async message => {
        if (typeof m.reply === 'function') {
            return m.reply(message)
        }

        return sock.sendMessage(
            chat,
            { text: message },
            { quoted: m.raw }
        )
    }

    const react = async emoji => {
        if (!m.raw?.key) return

        await sock.sendMessage(chat, {
            react: {
                text: emoji,
                key: m.raw?.key
            }
        }).catch(() => {})
    }

    if (!input || !m.quoted) {
        return reply(help(prefix, cmd))
    }

    let data

    try {
        data = parseTelegramProfile(input)
    } catch (error) {
        return reply(
            `❌ ${error.message}\n\n${help(prefix, cmd)}`
        )
    }

    if (!sock || typeof sock.sendMessage !== 'function') {
        return reply('❌ La conexión del bot no está disponible.')
    }

    const sender = m.sender ||
        m.raw?.key?.participant ||
        chat

    if (active.has(sender)) {
        return reply('⏳ Tu perfil aún se está procesando.')
    }

    if (active.size >= 3) {
        return reply('⏳ El renderizador está ocupado. Inténtalo en breve.')
    }

    active.add(sender)

    await react('⏳')

    let stage = 'descargar foto'

    try {
        const profileBuffer = await quotedPhoto(sock, m.quoted)

        stage = 'foto del canal'

        const channelBuffer = await channelPhoto(sock, m)

        stage = 'renderizar imagen'

        const result = await renderTelegramProfile(
            data,
            profileBuffer,
            channelBuffer
        )

        stage = 'enviar imagen'

        await sock.sendMessage(chat, {
            image: result,
            mimetype: 'image/png',
            fileName: 'telegramprofile.png'
        }, {
            quoted: m.raw
        })

        await react('✅')
    } catch (error) {
        await react('❌')

        const message = errorReport(stage, error)

        console.error('[TELEGRAMPROFILE]', message, error)

        await reply(message)
    } finally {
        active.delete(sender)
    }
}

export default {
    name: "telegramprofile",
    aliases: [],
    description: "Genera una maqueta de perfil de Telegram.",
    category: "canvas",
    execute: handler
};
