import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

const background = 'https://u.pone.rs/jmzpqtvq.jpg'
const FONT_URL = 'https://github.com/google/fonts/raw/main/apache/arimo/static/Arimo-Bold.ttf'
const IMG_MAX_BYTES = 10 * 1024 * 1024
const IMG_TIMEOUT = 15 * 1000

const W = 735
const SCALE = 2
const MAX_CHARS = 200
const FONT = `'TeslaSans','Liberation Sans',Arial,'DejaVu Sans',sans-serif`

const AREA = { cx: 498, maxW: 450, top: 268, minTop: 40, bottomMargin: 140 }
const QUOTE_SIZE = 58
const QUOTE_MIN = 24
const LINE_H = 1.18
const AUTHOR = { text: '- Nikola Tesla', size: 38, gap: 64 }

let assetsPromise = null
let fontPromise = null

const react = async (bot, chat, key, text) => {
    try {
        await bot.sendMessage(chat, { react: { text, key } })
    } catch {}
}

const normalize = s => String(s ?? '')
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '')
    .replace(/(?:[^\p{L}\p{N}\s]+[ \t]*)?memetesla(?![\p{L}\p{N}])/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“”]+\s*/, '')
    .replace(/\s*["“”]+$/, '')

function loadFont() {
    if (!fontPromise) {
        fontPromise = downloadFile(FONT_URL, 3, false)
            .then(buffer => {
                GlobalFonts.register(buffer, 'TeslaSans')
            })
            .catch(error => {
                fontPromise = null
                console.error('[MEMETESLA] No se pudo cargar la fuente; se usa una alternativa:', error.message)
            })
    }
    return fontPromise
}

async function loadAssets() {
    await loadFont()
    if (!assetsPromise) {
        assetsPromise = downloadFile(background)
            .then(buffer => loadImage(buffer))
            .catch(error => {
                assetsPromise = null
                throw new Error(`No se pudo cargar la imagen base: ${error.message}`)
            })
    }
    return assetsPromise
}

function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number)
        return a === 0 || a === 10 || a === 127 || a >= 224
            || (a === 100 && b >= 64 && b <= 127)
            || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168)
            || (a === 198 && (b === 18 || b === 19))
    }
    const v = ip.toLowerCase()
    if (v.startsWith('::ffff:')) {
        const mapped = v.slice(7)
        return net.isIPv4(mapped) ? isPrivateIp(mapped) : true
    }
    return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v)
}

function safeLookup(hostname, options, callback) {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error)
        if (!addresses.length || addresses.some(item => isPrivateIp(item.address))) {
            return callback(new Error('URL no permitida.'))
        }
        if (options.all) return callback(null, addresses)
        callback(null, addresses[0].address, addresses[0].family)
    })
}

function downloadFile(rawUrl, redirects = 3, onlyImage = true) {
    return new Promise((resolve, reject) => {
        let url
        try {
            url = new URL(rawUrl)
        } catch {
            return reject(new Error('URL no válida.'))
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return reject(new Error('La URL debe comenzar con http:// o https://'))
        }

        const host = url.hostname.replace(/^\[|\]$/g, '')
        if (net.isIP(host) && isPrivateIp(host)) {
            return reject(new Error('URL no permitida.'))
        }

        let finished = false
        const finish = (fn, value) => {
            if (finished) return
            finished = true
            clearTimeout(timer)
            fn(value)
        }

        const lib = url.protocol === 'https:' ? https : http
        const req = lib.get(url, {
            lookup: safeLookup,
            headers: { 'user-agent': 'Mozilla/5.0', accept: onlyImage ? 'image/*,*/*;q=0.5' : '*/*' }
        }, res => {
            const { statusCode, headers } = res

            if (statusCode >= 300 && statusCode < 400 && headers.location) {
                res.resume()
                if (redirects <= 0) return finish(reject, new Error('Demasiadas redirecciones.'))
                let next
                try {
                    next = new URL(headers.location, url).href
                } catch {
                    return finish(reject, new Error('URL no válida.'))
                }
                finished = true
                clearTimeout(timer)
                return resolve(downloadFile(next, redirects - 1, onlyImage))
            }

            if (statusCode !== 200) {
                res.resume()
                return finish(reject, new Error(`Error de descarga (HTTP ${statusCode}).`))
            }

            const type = String(headers['content-type'] || '')
            if (onlyImage && type && !/^image\//i.test(type)) {
                res.resume()
                return finish(reject, new Error('La URL no corresponde a una imagen.'))
            }
            if (Number(headers['content-length'] || 0) > IMG_MAX_BYTES) {
                res.resume()
                return finish(reject, new Error('El archivo no debe superar 10 MB.'))
            }

            const chunks = []
            let size = 0
            res.on('data', chunk => {
                size += chunk.length
                if (size > IMG_MAX_BYTES) {
                    finish(reject, new Error('El archivo no debe superar 10 MB.'))
                    req.destroy()
                    return
                }
                chunks.push(chunk)
            })
            res.on('end', () => finish(resolve, Buffer.concat(chunks)))
            res.on('error', error => finish(reject, error))
        })

        const timer = setTimeout(() => {
            finish(reject, new Error('Tiempo de descarga agotado.'))
            req.destroy()
        }, IMG_TIMEOUT)

        req.on('error', error => finish(reject, error))
    })
}

function breakWord(ctx, word, maxW) {
    const parts = []
    let current = ''
    for (const ch of Array.from(word)) {
        if (current && ctx.measureText(current + ch).width > maxW) {
            parts.push(current)
            current = ch
        } else {
            current += ch
        }
    }
    if (current) parts.push(current)
    return parts
}

function wrap(ctx, text, maxW) {
    const lines = []
    let line = ''
    for (const word of text.split(' ')) {
        const pieces = ctx.measureText(word).width > maxW ? breakWord(ctx, word, maxW) : [word]
        for (const piece of pieces) {
            const test = line ? `${line} ${piece}` : piece
            if (line && ctx.measureText(test).width > maxW) {
                lines.push(line)
                line = piece
            } else {
                line = test
            }
        }
    }
    if (line) lines.push(line)
    return lines
}

function layout(ctx, quote, H) {
    const limit = H - AREA.bottomMargin
    const room = limit - AREA.minTop
    let size = QUOTE_SIZE
    let lines = []
    let height = 0
    for (; size >= QUOTE_MIN; size -= 2) {
        ctx.font = `bold ${size}px ${FONT}`
        lines = wrap(ctx, quote, AREA.maxW)
        height = lines.length * size * LINE_H + AUTHOR.gap + AUTHOR.size / 2
        if (height <= room) break
    }
    size = Math.max(size, QUOTE_MIN)
    const top = Math.max(AREA.minTop, Math.min(AREA.top, limit - height))
    return { size, lines, lineH: size * LINE_H, top }
}

async function render(text) {
    const base = await loadAssets()
    if (!base.width || !base.height || base.width * base.height > 25000000) {
        throw new Error('Dimensiones de la imagen base no válidas.')
    }

    const H = Math.round((W * base.height) / base.width)
    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.drawImage(base, 0, 0, W, H)

    const { size, lines, lineH, top } = layout(ctx, `"${text}"`, H)
    let y = top

    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    ctx.font = `bold ${size}px ${FONT}`
    for (const line of lines) {
        ctx.fillText(line, AREA.cx, y + lineH / 2)
        y += lineH
    }

    ctx.font = `bold ${AUTHOR.size}px ${FONT}`
    ctx.fillText(AUTHOR.text, AREA.cx - 12, y + AUTHOR.gap)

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
    const p = `${usedPrefix || '.'}${command || 'teslameme'}`

    let input = normalize(text ?? (Array.isArray(args) ? args.join(' ') : ''))
    if (!input) input = normalize(m.quoted?.body ?? m.quoted?.msg?.text ?? m.quoted?.msg?.caption ?? '')

    if (!input) {
        return say(`Uso: ${p} texto (o responde a un mensaje de texto).`)
    }

    input = Array.from(input).slice(0, MAX_CHARS).join('')

    try {
        await react(bot, chat, m.raw?.key, '⏳')
        const image = await render(input)
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[MEMETESLA]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    }
}

export default {
    name: "teslameme",
    aliases: [],
    description: "Genera un meme de Tesla.",
    category: "maker",
    execute: handler
};
