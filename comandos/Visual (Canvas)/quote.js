import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas'

const W = 736
const SCALE = 2
const MAX_TEXT = 3000
const MAX_LINES = 90

const FAMILY = 'QuoteSerif'
const STACK = `"${FAMILY}", "EB Garamond", Garamond, Georgia, "Times New Roman", serif`
const FONT_URLS = [
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/ebgaramond/EBGaramond%5Bwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/ebgaramond/EBGaramond%5Bwght%5D.ttf',
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf'
]
const EMOJI_BASES = [
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://unpkg.com/emoji-datasource-apple@15.0.1/img/apple/64/',
    'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@14.0.0/img/apple/64/'
]

const BOX_L = 71
const BOX_R = 674
const PAD_TOP = 63
const PAD_BOTTOM = 70
const LH = 55.67
const BAND_H = 47
const BASE_OFF = 33
const PARA_GAP = 28
const BAND_PAD_R = 2
const SAMPLE = ['kesempatan untuk datang.', 425]
const BOLD = 0.01

const BG = '#ffffff'
const INK = '#0a0a0a'
const BAND = { m: '#e9cdca', i: '#dbe7d7' }

const TAGS = {
    m: 'm', merah: 'm', r: 'm', red: 'm',
    i: 'i', ijo: 'i', hijau: 'i', g: 'i', green: 'i',
    h: 'h', hitam: 'h', b: 'h', black: 'h'
}

const active = new Set()
const keyOf = m => `${m.chat || m.raw?.key?.remoteJid}|${m.sender || m.raw?.key?.participant || m.raw?.key?.remoteJid}`

const react = async (bot, chat, key, text) => {
    try { await bot.sendMessage(chat, { react: { text, key } }) } catch {}
}

const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const isEmoji = g =>
    /^[#*0-9]️?⃣$/u.test(g) ||
    /\p{Regional_Indicator}/u.test(g) ||
    (/\p{Extended_Pictographic}/u.test(g) && g.codePointAt(0) > 0xff)

async function grab(url, ms = 12000) {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
}

let fontReady = null
function loadFonts() {
    if (!fontReady) {
        fontReady = (async () => {
            for (const url of FONT_URLS) {
                try {
                    const buf = await grab(url, 30000)
                    if (buf.length > 50000 && GlobalFonts.register(buf, FAMILY)) return true
                } catch {}
            }
            fontReady = null
            return false
        })()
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

function parseColors(raw) {
    const out = []
    const re = /\[(\/)?([a-z]*)\]/gi
    let color = 'h'
    let last = 0
    let m
    while ((m = re.exec(raw))) {
        const name = m[2].toLowerCase()
        const known = Object.hasOwn(TAGS, name)
        if (m[1] ? name && !known : !known) continue
        if (m.index > last) out.push({ s: raw.slice(last, m.index), c: color })
        color = m[1] ? 'h' : TAGS[name]
        last = m.index + m[0].length
    }
    if (last < raw.length) out.push({ s: raw.slice(last), c: color })
    return out
}

function fitSize(ctx) {
    ctx.font = `400 100px ${STACK}`
    const v = (100 * SAMPLE[1]) / ctx.measureText(SAMPLE[0]).width
    return Number.isFinite(v) ? Math.min(Math.max(v, 20), 80) : 40
}

function pieces(ctx, str, fs) {
    const out = []
    let buf = ''
    const flush = () => {
        if (buf) out.push({ k: 't', s: buf, w: ctx.measureText(buf).width })
        buf = ''
    }
    for (const { segment: g } of seg.segment(str)) {
        if (isEmoji(g)) {
            flush()
            out.push({ k: 'e', s: g, w: fs * 1.02 })
        } else buf += g
    }
    flush()
    return out
}

const widthOf = ps => ps.reduce((a, p) => a + p.w, 0)

function buildParagraphs(ctx, segs, fs, maxW) {
    ctx.font = `400 ${fs}px ${STACK}`
    const paras = []
    let cur = { groups: [], gapBefore: 0 }
    let group = null
    let space = true
    let pendingBreaks = 0

    const closeGroup = () => {
        if (group) cur.groups.push(group)
        group = null
    }
    const addToken = (str, c) => {
        const ps = pieces(ctx, str, fs)
        const tok = { ps, w: widthOf(ps), c }
        if (!group) group = { toks: [], w: 0 }
        group.toks.push(tok)
        group.w += tok.w
    }

    for (const { s, c } of segs) {
        const lines = s.split('\n')
        lines.forEach((line, li) => {
            if (li > 0) {
                closeGroup()
                pendingBreaks++
                space = true
            }
            for (const part of line.split(/(\s+)/)) {
                if (!part) continue
                if (/^\s+$/.test(part)) {
                    closeGroup()
                    space = true
                    continue
                }
                if (pendingBreaks) {

                    if (cur.groups.length) paras.push(cur)
                    cur = { groups: [], gapBefore: Math.max(0, pendingBreaks - 1) * PARA_GAP }
                    pendingBreaks = 0
                }
                if (space) closeGroup()
                space = false
                addToken(part, c)
            }
        })
    }
    closeGroup()
    if (cur.groups.length) paras.push(cur)

    for (const p of paras) {
        const fixed = []
        for (const g of p.groups) {
            if (g.w <= maxW) {
                fixed.push(g)
                continue
            }
            let ng = { toks: [], w: 0 }
            for (const t of g.toks) {
                let part = ''
                const flushPart = () => {
                    if (!part) return
                    const ps = pieces(ctx, part, fs)
                    ng.toks.push({ ps, w: widthOf(ps), c: t.c })
                    ng.w += widthOf(ps)
                    part = ''
                }
                for (const { segment: ch } of seg.segment(t.ps.map(x => x.s).join(''))) {
                    const test = pieces(ctx, part + ch, fs)
                    if (ng.w + widthOf(test) > maxW && (part || ng.toks.length)) {
                        flushPart()
                        fixed.push(ng)
                        ng = { toks: [], w: 0 }
                    }
                    part += ch
                }
                flushPart()
            }
            if (ng.toks.length) fixed.push(ng)
        }
        p.groups = fixed
    }
    return paras
}

function breakLines(paras, sp, maxW, justify) {
    const lines = []
    for (const p of paras) {
        const gs = p.groups
        const n = gs.length
        const cuts = []
        if (justify) {
            const best = new Array(n + 1).fill(Infinity)
            const from = new Array(n + 1).fill(0)
            best[0] = 0
            for (let j = 1; j <= n; j++) {
                let w = 0
                for (let i = j - 1; i >= 0; i--) {
                    w += gs[i].w + (i < j - 1 ? sp : 0)
                    if (w > maxW && i < j - 1) break
                    const slack = j === n ? 0 : maxW - w
                    const cost = best[i] + slack * slack
                    if (cost < best[j]) {
                        best[j] = cost
                        from[j] = i
                    }
                }
            }
            for (let j = n; j > 0; j = from[j]) cuts.unshift(j)
        } else {
            let w = 0
            let start = 0
            for (let i = 0; i < n; i++) {
                const need = (i > start ? sp : 0) + gs[i].w
                if (i > start && w + need > maxW) {
                    cuts.push(i)
                    start = i
                    w = 0
                }
                w += (i > start ? sp : 0) + gs[i].w
            }
            cuts.push(n)
        }
        let start = 0
        cuts.forEach((end, ci) => {
            const groups = gs.slice(start, end)
            const w = groups.reduce((a, g) => a + g.w, 0) + sp * (groups.length - 1)
            lines.push({ groups, w, last: ci === cuts.length - 1, extra: ci === 0 ? p.gapBefore : 0 })
            start = end
        })
    }
    return lines
}

function drawToken(ctx, tok, x, base, fs, imgs) {
    let px = x
    for (const p of tok.ps) {
        if (p.k === 't') {
            ctx.fillText(p.s, px, base)
            if (BOLD) ctx.strokeText(p.s, px, base)
        } else {
            const img = imgs.get(p.s)
            if (img) ctx.drawImage(img, px, base - fs * 0.82, p.w, p.w)
            else {
                ctx.save()
                ctx.font = `${fs * 0.85}px "Apple Color Emoji", "Noto Color Emoji", sans-serif`
                ctx.fillText(p.s, px, base)
                ctx.restore()
            }
        }
        px += p.w
    }
}

async function render({ text, justify }) {
    await loadFonts()

    const segs = parseColors(text.replace(/\r/g, '').replace(/[ \t]*\/\/[ \t]*/g, '\n'))
    if (!segs.some(s => s.s.trim())) throw new Error('El texto está vacío.')

    const probe = createCanvas(8, 8).getContext('2d')
    const fs = fitSize(probe)
    const maxW = BOX_R - BOX_L
    const paras = buildParagraphs(probe, segs, fs, maxW)
    probe.font = `400 ${fs}px ${STACK}`
    const sp = probe.measureText(' ').width
    const lines = breakLines(paras, sp, maxW, justify)
    if (!lines.length) throw new Error('El texto está vacío.')
    if (lines.length > MAX_LINES) throw new Error('El texto es demasiado largo.')

    let y = PAD_TOP
    lines.forEach((ln, i) => {
        if (i) y += LH
        y += ln.extra || 0
        ln.top = y
    })
    const H = Math.ceil(y + BAND_H + PAD_BOTTOM)

    const wanted = new Set()
    for (const ln of lines) for (const g of ln.groups) for (const t of g.toks) for (const p of t.ps) if (p.k === 'e') wanted.add(p.s)
    const imgs = new Map()
    await Promise.all([...wanted].map(async g => imgs.set(g, await loadEmoji(g))))

    const canvas = createCanvas(W * SCALE, H * SCALE)
    const ctx = canvas.getContext('2d')
    ctx.scale(SCALE, SCALE)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, W, H)
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    ctx.font = `400 ${fs}px ${STACK}`
    ctx.lineJoin = 'round'
    ctx.lineWidth = fs * BOLD
    const snap = v => Math.round(v * SCALE) / SCALE

    for (const ln of lines) {
        const stretch = justify && !ln.last && ln.groups.length > 1
        const gap = stretch ? (maxW - (ln.w - sp * (ln.groups.length - 1))) / (ln.groups.length - 1) : sp
        let x = BOX_L
        const toks = []
        ln.groups.forEach((g, gi) => {
            if (gi) x += gap
            for (const t of g.toks) {
                toks.push({ t, x })
                x += t.w
            }
        })

        const spans = []
        let open = null
        for (const { t, x: tx } of toks) {
            if (t.c === 'h') {
                open = null
                continue
            }
            if (open && open.c === t.c) open.x1 = tx + t.w
            else {
                open = { c: t.c, x0: tx, x1: tx + t.w }
                spans.push(open)
            }
        }
        for (const s of spans) {
            ctx.fillStyle = BAND[s.c]
            const x0 = snap(s.x0 <= BOX_L + 0.5 ? BOX_L : s.x0)
            const x1 = snap(s.x1 + BAND_PAD_R)
            ctx.fillRect(x0, snap(ln.top), x1 - x0, BAND_H)
        }
        ln.toks = toks
    }

    ctx.fillStyle = INK
    ctx.strokeStyle = INK
    for (const ln of lines) {
        const base = ln.top + BASE_OFF
        for (const { t, x } of ln.toks) drawToken(ctx, t, x, base, fs, imgs)
    }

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

    let raw = (text ?? (Array.isArray(args) ? args.join(' ') : m.body?.replace(/^\S+\s*/, '')) ?? '').trim()
    const flags = new Set([...raw.matchAll(/(?:^|\s)--(\w+)/g)].map(x => x[1].toLowerCase()))
    raw = raw.replace(/(?:^|\s)--\w+/g, ' ').trim()

    const p = `${usedPrefix || '.'}${command || 'quote'}`
    if (!raw) {
        return say(
            `Uso: ${p} [red]texto[/red] [green]texto[/green]\nResaltado rojo o verde; black o sin etiqueta para texto normal. Usa Enter o // para saltos de línea, --left para alinear a la izquierda.`
        )
    }
    if (raw.length > MAX_TEXT) {
        await react(bot, chat, m.raw?.key, '❌')
        return say(`El texto admite hasta ${MAX_TEXT} caracteres.`)
    }

    active.add(key)
    await react(bot, chat, m.raw?.key, '⏳')

    try {
        const image = await render({ text: raw, justify: !flags.has('kiri') && !flags.has('left') })
        await bot.sendMessage(chat, { image, mimetype: 'image/png' }, { quoted: m.raw })
        await react(bot, chat, m.raw?.key, '✅')
    } catch (error) {
        console.error('[QUOTE]', error)
        await react(bot, chat, m.raw?.key, '❌')
        await say(`❌ Error: ${error.message}`)
    } finally {
        active.delete(key)
    }
}

export default {
    name: "quote",
    aliases: [],
    description: "Genera una cita tipográfica con resaltado.",
    category: "maker",
    execute: handler
};
