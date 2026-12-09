import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import axios from 'axios';
import FormData from 'form-data';

const LIMITS = {
  defaultDuration: 10,
  minDuration: 3,
  maxDuration: 20,
  maxSongs: 4,
  maxQuery: 80,
  photoBytes: 10 * 1024 * 1024,
  running: 1,
  waiting: 5,
};

const shared = { fontReady: null, ffmpegBin: null };

class PosterError extends Error {}

function createEngine() {
    const STATIC_W = 1080
    const STATIC_H = 1920
    const VIDEO_W = 720
    const VIDEO_H = 1280
    const VIDEO_FPS = 24

    const REF_W = 736
    const REF_H = 1308

    const TW = 600
    const TH = 1100
    const RADIUS = 84
    const BG_SHADER = 1
    const TRANS = 0.22
    const BEVEL = 28
    const BASE_THICK = 21
    const GRAIN = 5.4

    const REG = 'PosterReg'
    const BOLD = 'PosterBold'
    const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/inter@5.0.8/files/'
    const REG_URLS = [`${FONT_BASE}inter-latin-400-normal.woff`, `${FONT_BASE}inter-latin-400-normal.woff2`]
    const BOLD_URLS = [`${FONT_BASE}inter-latin-700-normal.woff`, `${FONT_BASE}inter-latin-700-normal.woff2`]
    const STACK = f => `"${f}", "Helvetica Neue", Arial, sans-serif`

    const SLOTS = [
        [[118, 178], [354, 316], [282, 609], [85, 631]],
        [[352, 354], [562, 238], [630, 668], [445, 668]],
        [[86, 697], [322, 706], [300, 1082], [142, 1109]],
        [[405, 808], [626, 786], [583, 1193], [418, 1130]]
    ]

    const SLOTS_CLEAR = [
        SLOTS[0],
        SLOTS[1],
        SLOTS[2].map(([x, y]) => [x - 62, y]),
        SLOTS[3].map(([x, y]) => [x + 92, y])
    ]

    const SLOTS_CUT = [
        SLOTS[0],
        SLOTS[1],
        SLOTS[2].map(([x, y]) => [x - 28, y]),
        SLOTS[3].map(([x, y]) => [x + 28, y])
    ]

    const ORDER = { 1: [0], 2: [0, 3], 3: [0, 1, 2], 4: [0, 1, 2, 3] }
    const LABELS = ['iPhone', null, 'Pro3', null]

    let W = STATIC_W
    let H = STATIC_H
    let FOCAL = W * 1.05
    let THICK = BASE_THICK
    let SC = 1

    const setDims = (w, h) => {
        W = w
        H = h
        SC = W / STATIC_W
        FOCAL = W * 1.05
        THICK = Math.max(10, Math.round(BASE_THICK * SC))
    }

    const white = a => `rgba(255,255,255,${a})`
    const rgba = (c, a = 1) => `rgba(${Math.round(clamp(c[0], 0, 255))},${Math.round(clamp(c[1], 0, 255))},${Math.round(clamp(c[2], 0, 255))},${a})`
    const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b
    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
    const mix = (a, b, t) => a + (b - a) * t
    const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
    const scaleRgb = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)]
    const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    const norm3 = v => {
        const l = Math.hypot(v[0], v[1], v[2]) || 1
        return [v[0] / l, v[1] / l, v[2] / l]
    }
    const easeOutQuint = t => 1 - Math.pow(1 - clamp(t), 5)
    const easeInOutSine = t => 0.5 - 0.5 * Math.cos(clamp(t) * Math.PI)

    function rgbToHsl(r, g, b) {
        r /= 255
        g /= 255
        b /= 255
        const max = Math.max(r, g, b)
        const min = Math.min(r, g, b)
        const l = (max + min) * 0.5
        const d = max - min
        if (d < 1e-5) return [0, 0, l]
        const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
        let h = 0
        if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
        else if (max === g) h = (b - r) / d + 2
        else h = (r - g) / d + 4
        return [h * 60, s, l]
    }

    function hslToRgb(h, s, l) {
        h = (((h % 360) + 360) % 360) / 360
        if (s <= 1e-5) {
            const v = clamp(l * 255, 0, 255)
            return [v, v, v]
        }
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s
        const p = 2 * l - q
        const f = t => {
            if (t < 0) t += 1
            if (t > 1) t -= 1
            if (t < 1 / 6) return p + (q - p) * 6 * t
            if (t < 1 / 2) return q
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
            return p
        }
        return [clamp(f(h + 1 / 3) * 255, 0, 255), clamp(f(h) * 255, 0, 255), clamp(f(h - 1 / 3) * 255, 0, 255)]
    }

    function hash(x, y) {
        let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)
        h = Math.imul(h ^ (h >>> 13), 1274126177)
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296
    }

    async function resolveFfmpeg() {
        if (shared.ffmpegBin) return shared.ffmpegBin
        if (process.env.FFMPEG_PATH) return (shared.ffmpegBin = process.env.FFMPEG_PATH)
        try {
            const mod = await import('ffmpeg-static')
            if (mod?.default) return (shared.ffmpegBin = mod.default)
        } catch {}
        return (shared.ffmpegBin = 'ffmpeg')
    }

    async function grab(url, ms = 12000, init = {}) {
        const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return Buffer.from(await res.arrayBuffer())
    }

    async function loadFamily(urls, name) {
        for (const url of urls) {
            try {
                const buf = await grab(url, 30000)
                if (buf.length > 10000 && GlobalFonts.register(buf, name)) return true
            } catch {}
        }
        throw new PosterError('No se pudieron cargar las fuentes del póster.')
    }

    function loadFonts() {
        if (!shared.fontReady) {
            shared.fontReady = Promise.all([loadFamily(REG_URLS, REG), loadFamily(BOLD_URLS, BOLD)]).catch(e => {
                shared.fontReady = null
                throw e
            })
        }
        return shared.fontReady
    }

    function splitQuery(q) {
        const m = q.split(/\s+[-–—]\s+/)
        return m.length > 1 ? { title: m[0].trim(), artist: m.slice(1).join(' - ').trim() } : { title: q.trim(), artist: '' }
    }

    async function lookup(query) {
        const manual = splitQuery(query)
        const term = encodeURIComponent(query.replace(/\s+[-–—]\s+/g, ' '))
        for (const country of ['&country=ID', '']) {
            try {
                const data = JSON.parse((await grab(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=1${country}`, 12000)).toString())
                const hit = data.results?.[0]
                if (!hit) continue
                let art = null
                for (const size of ['600x600bb', '100x100bb']) {
                    try {
                        art = await loadImage(await grab(hit.artworkUrl100.replace('100x100bb', size), 12000))
                        break
                    } catch {}
                }
                return {
                    title: hit.trackName,
                    artist: hit.artistName,
                    album: hit.collectionName,
                    art,
                    ms: hit.trackTimeMillis || 0,
                    previewUrl: hit.previewUrl || null
                }
            } catch {}
        }
        return { title: manual.title, artist: manual.artist || 'Artista desconocido', album: '', art: null, ms: 0, previewUrl: null }
    }

    function fmt(sec) {
        const s = Math.max(0, Math.floor(sec))
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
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

    function drawCover(ctx, img, x, y, w, h) {
        const k = Math.max(w / img.width, h / img.height)
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y, w, h)
        ctx.clip()
        ctx.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k)
        ctx.restore()
    }

    function boxBlur(data, w, h, radius, passes = 3) {
        const r = Math.max(0, Math.round(radius))
        if (!r || w <= 1 || h <= 1) return
        const win = r * 2 + 1
        const inv = 1 / win
        const tmp = new Uint8ClampedArray(data.length)

        for (let p = 0; p < passes; p++) {
            for (let y = 0; y < h; y++) {
                const row = y * w
                const first = row * 4
                let s0 = data[first] * (r + 1)
                let s1 = data[first + 1] * (r + 1)
                let s2 = data[first + 2] * (r + 1)
                let s3 = data[first + 3] * (r + 1)
                for (let k = 1; k <= r; k++) {
                    const idx = (row + Math.min(w - 1, k)) * 4
                    s0 += data[idx]
                    s1 += data[idx + 1]
                    s2 += data[idx + 2]
                    s3 += data[idx + 3]
                }
                for (let x = 0; x < w; x++) {
                    const out = (row + x) * 4
                    tmp[out] = s0 * inv
                    tmp[out + 1] = s1 * inv
                    tmp[out + 2] = s2 * inv
                    tmp[out + 3] = s3 * inv
                    const leave = (row + Math.max(0, x - r)) * 4
                    const enter = (row + Math.min(w - 1, x + r + 1)) * 4
                    s0 += data[enter] - data[leave]
                    s1 += data[enter + 1] - data[leave + 1]
                    s2 += data[enter + 2] - data[leave + 2]
                    s3 += data[enter + 3] - data[leave + 3]
                }
            }
            for (let x = 0; x < w; x++) {
                const first = x * 4
                let s0 = tmp[first] * (r + 1)
                let s1 = tmp[first + 1] * (r + 1)
                let s2 = tmp[first + 2] * (r + 1)
                let s3 = tmp[first + 3] * (r + 1)
                for (let k = 1; k <= r; k++) {
                    const idx = (Math.min(h - 1, k) * w + x) * 4
                    s0 += tmp[idx]
                    s1 += tmp[idx + 1]
                    s2 += tmp[idx + 2]
                    s3 += tmp[idx + 3]
                }
                for (let y = 0; y < h; y++) {
                    const out = (y * w + x) * 4
                    data[out] = s0 * inv
                    data[out + 1] = s1 * inv
                    data[out + 2] = s2 * inv
                    data[out + 3] = s3 * inv
                    const leave = (Math.max(0, y - r) * w + x) * 4
                    const enter = (Math.min(h - 1, y + r + 1) * w + x) * 4
                    s0 += tmp[enter] - tmp[leave]
                    s1 += tmp[enter + 1] - tmp[leave + 1]
                    s2 += tmp[enter + 2] - tmp[leave + 2]
                    s3 += tmp[enter + 3] - tmp[leave + 3]
                }
            }
        }
    }

    function boxBlur1(data, w, h, radius, passes = 2) {
        const r = Math.max(0, Math.round(radius))
        if (!r || w <= 1 || h <= 1) return
        const win = r * 2 + 1
        const inv = 1 / win
        const tmp = new Float32Array(data.length)
        for (let p = 0; p < passes; p++) {
            for (let y = 0; y < h; y++) {
                const row = y * w
                let sum = data[row] * (r + 1)
                for (let k = 1; k <= r; k++) sum += data[row + Math.min(w - 1, k)]
                for (let x = 0; x < w; x++) {
                    tmp[row + x] = sum * inv
                    sum += data[row + Math.min(w - 1, x + r + 1)] - data[row + Math.max(0, x - r)]
                }
            }
            for (let x = 0; x < w; x++) {
                let sum = tmp[x] * (r + 1)
                for (let k = 1; k <= r; k++) sum += tmp[Math.min(h - 1, k) * w + x]
                for (let y = 0; y < h; y++) {
                    data[y * w + x] = sum * inv
                    sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]
                }
            }
        }
    }

    function analyzeArtwork(art) {
        if (!art) {
            return {
                avg: [56, 66, 98],
                dominant: [78, 94, 152],
                accent: [128, 158, 245],
                secondary: [132, 92, 174],
                deep: [16, 20, 34],
                bright: [195, 210, 246],
                avgLum: 74,
                avgSat: 0.34,
                vividSat: 0.48,
                mono: 0,
                warmth: -0.18,
                darkness: 0.45,
                brightness: 0,
                vibrancy: 0.35
            }
        }

        const sz = 36
        const c = createCanvas(sz, sz)
        const x = c.getContext('2d')
        x.imageSmoothingQuality = 'high'
        x.drawImage(art, 0, 0, sz, sz)
        const d = x.getImageData(0, 0, sz, sz).data

        const count = sz * sz
        const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
        const px = []
        const sats = new Float32Array(count)
        let sr = 0, sg = 0, sb = 0, sLum = 0, sSat = 0, sWarm = 0
        let accW = 0, accR = 0, accG = 0, accB = 0

        for (let i = 0; i < count; i++) {
            const r = d[i * 4]
            const g = d[i * 4 + 1]
            const b = d[i * 4 + 2]
            const y = lum(r, g, b)
            const [h, s, l] = rgbToHsl(r, g, b)
            sr += r
            sg += g
            sb += b
            sLum += y
            sSat += s
            sWarm += (r - b) / 255
            sats[i] = s
            px.push({ r, g, b, y, h, s, l })

            const midWeight = 1 - Math.abs(l - 0.5) * 1.15
            const binW = (0.18 + Math.pow(s, 1.35) * 1.4) * Math.max(0.12, midWeight)
            const bi = Math.min(11, Math.floor((h % 360) / 30))
            bins[bi].w += binW
            bins[bi].r += r * binW
            bins[bi].g += g * binW
            bins[bi].b += b * binW

            const aw = Math.pow(s, 1.85) * (0.28 + 0.72 * Math.sin(clamp(l, 0.08, 0.92) * Math.PI))
            if (aw > 0.03) {
                accW += aw
                accR += r * aw
                accG += g * aw
                accB += b * aw
            }
        }

        const avg = [sr / count, sg / count, sb / count]
        const avgLum = sLum / count
        const avgSat = sSat / count
        const sortedSats = Float32Array.from(sats).sort()
        const vividSat = sortedSats[Math.floor(count * 0.86)]
        const mono = clamp(1 - (vividSat - 0.08) / 0.14)
        const warmth = clamp((sWarm / count) * 2.2, -1, 1)

        const byLum = [...px].sort((a, b) => a.y - b.y)
        const meanPx = list => {
            const n = Math.max(1, list.length)
            let r = 0, g = 0, b = 0
            for (const p of list) { r += p.r; g += p.g; b += p.b }
            return [r / n, g / n, b / n]
        }
        let deep = meanPx(byLum.slice(0, Math.max(8, Math.round(count * 0.18))))
        const deepL = lum(...deep)
        if (deepL > 72) deep = scaleRgb(deep, 68 / Math.max(1, deepL))
        else if (deepL < 12) deep = mixRgb(deep, avg, 0.22)

        let bright = meanPx(byLum.slice(-Math.max(8, Math.round(count * 0.14))))
        if (lum(...bright) < 90) bright = mixRgb(bright, [215, 220, 232], 0.45)

        const ranked = bins
            .map((b, i) => ({ i, w: b.w, rgb: b.w > 1e-4 ? [b.r / b.w, b.g / b.w, b.b / b.w] : avg }))
            .sort((a, b) => b.w - a.w)

        let dominant = ranked[0].w > 0 ? ranked[0].rgb : avg
        const secHit = ranked.find(b => {
            const diff = Math.abs(b.i - ranked[0].i)
            const dist = Math.min(diff, 12 - diff)
            return dist >= 2 && b.w > ranked[0].w * 0.22
        })
        let secondary
        if (secHit) secondary = secHit.rgb
        else {
            const [dh, ds, dl] = rgbToHsl(...dominant)
            secondary = hslToRgb(dh + 32, clamp(ds * 0.9, 0.12, 0.85), clamp(dl * 0.78 + 0.12, 0.18, 0.75))
        }

        let accent = accW > 0.25 ? [accR / accW, accG / accW, accB / accW] : mixRgb(dominant, bright, 0.35)
        if (mono > 0.65) {
            const mL = clamp(avgLum, 60, 210)
            dominant = [mL * 0.78, mL * 0.8, mL * 0.85]
            secondary = [mL * 0.56, mL * 0.58, mL * 0.64]
            accent = [clamp(mL * 1.15 + 32, 135, 236), clamp(mL * 1.17 + 34, 138, 238), clamp(mL * 1.2 + 38, 142, 244)]
        } else {
            const [ah, as, al] = rgbToHsl(...accent)
            accent = hslToRgb(ah, clamp(Math.max(as, 0.42), 0, 0.95), clamp(al, 0.44, 0.74))
        }

        return {
            avg,
            dominant,
            accent,
            secondary,
            deep,
            bright,
            avgLum,
            avgSat,
            vividSat,
            mono,
            warmth,
            darkness: clamp((108 - avgLum) / 76),
            brightness: clamp((avgLum - 152) / 76),
            vibrancy: clamp((vividSat - 0.28) / 0.55)
        }
    }

    function blurredArt(art, w, h, palette = null) {
        const c = createCanvas(w, h)
        const x = c.getContext('2d')
        x.imageSmoothingQuality = 'high'
        if (art) x.drawImage(art, 0, 0, w, h)
        else {
            const p = palette || analyzeArtwork(null)
            const g = x.createLinearGradient(0, 0, w, h)
            g.addColorStop(0, rgba(p.dominant, 1))
            g.addColorStop(0.55, rgba(p.secondary, 1))
            g.addColorStop(1, rgba(p.deep, 1))
            x.fillStyle = g
            x.fillRect(0, 0, w, h)
        }
        const img = x.getImageData(0, 0, w, h)
        const d = img.data
        boxBlur(d, w, h, Math.max(4, Math.round(w / 5)), 3)

        const satBoost = palette ? mix(mix(1.38, 1.16, palette.vibrancy), 1.0, palette.mono) : 1.32
        const brightCap = palette ? mix(66, 98, palette.brightness) : 68
        for (let i = 0; i < d.length; i += 4) {
            const l = lum(d[i], d[i + 1], d[i + 2])
            const k = l > brightCap ? (brightCap + (l - brightCap) * 0.42) / Math.max(1, l) : 1
            for (let n = 0; n < 3; n++) {
                const v = clamp(l + (d[i + n] - l) * satBoost, 0, 255) * k
                d[i + n] = clamp(v, 0, 255)
            }
            d[i + 3] = 255
        }
        x.putImageData(img, 0, 0)
        return c
    }

    function fit(ctx, text, maxW) {
        if (ctx.measureText(text).width <= maxW) return text
        let s = text
        while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
        return `${s.trimEnd()}…`
    }

    function boldText(ctx, text, x, y) {
        ctx.fillText(text, x, y)
        ctx.lineWidth = 1.6
        ctx.strokeStyle = ctx.fillStyle
        ctx.strokeText(text, x, y)
    }

    function triangle(ctx, cx, cy, w, h, dir) {
        ctx.beginPath()
        ctx.moveTo(cx + (dir * w) / 2, cy)
        ctx.lineTo(cx - (dir * w) / 2, cy - h / 2)
        ctx.lineTo(cx - (dir * w) / 2, cy + h / 2)
        ctx.closePath()
        ctx.lineJoin = 'round'
        ctx.lineWidth = 6
        ctx.stroke()
        ctx.fill()
    }

    function speaker(ctx, x, y, waves) {
        ctx.save()
        ctx.translate(x, y)
        ctx.beginPath()
        ctx.moveTo(-12, -6)
        ctx.lineTo(-5, -6)
        ctx.lineTo(4, -14)
        ctx.lineTo(4, 14)
        ctx.lineTo(-5, 6)
        ctx.lineTo(-12, 6)
        ctx.closePath()
        ctx.fill()
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        for (let i = 1; i <= waves; i++) {
            ctx.beginPath()
            ctx.arc(2, 0, 7 + i * 6, -0.9, 0.9)
            ctx.stroke()
        }
        ctx.restore()
    }

    function noteGlyph(ctx, cx, cy, s) {
        ctx.beginPath()
        ctx.ellipse(cx - s * 0.32, cy + s * 0.42, s * 0.26, s * 0.2, -0.4, 0, Math.PI * 2)
        ctx.ellipse(cx + s * 0.38, cy + s * 0.3, s * 0.26, s * 0.2, -0.4, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillRect(cx - s * 0.12, cy - s * 0.5, s * 0.07, s * 0.95)
        ctx.fillRect(cx + s * 0.58, cy - s * 0.62, s * 0.07, s * 0.95)
        ctx.beginPath()
        ctx.moveTo(cx - s * 0.12, cy - s * 0.5)
        ctx.lineTo(cx + s * 0.65, cy - s * 0.62)
        ctx.lineTo(cx + s * 0.65, cy - s * 0.38)
        ctx.lineTo(cx - s * 0.12, cy - s * 0.26)
        ctx.closePath()
        ctx.fill()
    }

    function pill(ctx, x, y, w, h, color, r = h / 2) {
        ctx.fillStyle = color
        roundRect(ctx, x, y, w, h, r)
        ctx.fill()
    }

    function dot(ctx, x, y, r) {
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
    }

    function star(ctx, cx, cy) {
        ctx.beginPath()
        for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + (i * Math.PI) / 5
            const r = i % 2 ? 6.5 : 15
            ctx.lineTo(cx + Math.cos(a) * r, cy + 1 + Math.sin(a) * r)
        }
        ctx.closePath()
        ctx.stroke()
    }

    function bottomIcons(ctx, y) {
        ctx.strokeStyle = white(0.7)
        ctx.fillStyle = white(0.7)
        ctx.lineWidth = 3.5
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'

        roundRect(ctx, 136, y - 21, 44, 34, 10)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(146, y + 13)
        ctx.lineTo(146, y + 23)
        ctx.lineTo(158, y + 13)
        ctx.stroke()
        for (const qx of [151, 165]) {
            dot(ctx, qx, y - 8, 4)
            ctx.beginPath()
            ctx.moveTo(qx + 3, y - 8)
            ctx.quadraticCurveTo(qx + 3.5, y, qx - 2, y + 3)
            ctx.stroke()
        }

        for (const r of [11, 21]) {
            ctx.beginPath()
            ctx.arc(TW / 2, y - 2, r, Math.PI * 0.72, Math.PI * 2.28)
            ctx.stroke()
        }
        ctx.beginPath()
        ctx.moveTo(TW / 2, y + 2)
        ctx.lineTo(TW / 2 + 13, y + 20)
        ctx.lineTo(TW / 2 - 13, y + 20)
        ctx.closePath()
        ctx.fill()

        for (const dy of [-15, 0, 15]) {
            dot(ctx, 423, y + dy, 3.4)
            ctx.beginPath()
            ctx.moveTo(436, y + dy)
            ctx.lineTo(465, y + dy)
            ctx.stroke()
        }
    }

    function getCardTrans(scene, isMusicBg) {
        const base = isMusicBg ? TRANS + 0.03 : mix(TRANS - 0.03, TRANS + 0.03, scene.exposure)
        return clamp(base, 0.16, 0.27)
    }

    function trackTiming(track, idx) {
        const total = track.ms ? Math.max(40, Math.round(track.ms / 1000)) : 150 + ((track.title.length * 17) % 120)
        const p = 0.2 + ((track.title.length * 7 + idx * 13) % 45) / 100
        return { total, baseP: p, baseElapsed: Math.floor(total * p) }
    }

    function cardTexture(track, idx, cardTrans, isAnimated = false) {
        const pal = track.palette
        const baseCanvas = createCanvas(TW, TH)
        const b = baseCanvas.getContext('2d')
        b.imageSmoothingEnabled = true
        b.imageSmoothingQuality = 'high'
        b.drawImage(blurredArt(track.art, 48, 88, pal), 0, 0, TW, TH)

        const backGlow = b.createRadialGradient(TW * 0.5, 310, 40, TW * 0.5, 330, 430)
        const glowStrength = mix(0.24, 0.14, pal.brightness) * mix(0.75, 1.15, pal.vibrancy)
        backGlow.addColorStop(0, rgba(pal.accent, glowStrength))
        backGlow.addColorStop(0.6, rgba(pal.dominant, glowStrength * 0.45))
        backGlow.addColorStop(1, 'rgba(0,0,0,0)')
        b.fillStyle = backGlow
        b.fillRect(0, 0, TW, TH)

        const darkTint = scaleRgb(pal.deep, 0.52)
        const g = b.createLinearGradient(0, 0, 0, TH)
        g.addColorStop(0, rgba(pal.bright, mix(0.05, 0.11, pal.darkness)))
        g.addColorStop(0.45, rgba(darkTint, mix(0.14, 0.28, pal.brightness)))
        g.addColorStop(1, rgba(darkTint, mix(0.42, 0.62, pal.brightness)))
        b.fillStyle = g
        b.fillRect(0, 0, TW, TH)

        const rimGrad = b.createLinearGradient(0, 0, TW, TH)
        rimGrad.addColorStop(0, white(0.32))
        rimGrad.addColorStop(0.45, rgba(pal.bright, 0.18))
        rimGrad.addColorStop(1, white(0.08))
        b.strokeStyle = rimGrad
        b.lineWidth = 3.5
        roundRect(b, 2, 2, TW - 4, TH - 4, RADIUS - 1.5)
        b.stroke()

        const uiCanvas = createCanvas(TW, TH)
        const x = uiCanvas.getContext('2d')
        x.imageSmoothingEnabled = true
        x.imageSmoothingQuality = 'high'

        pill(x, TW / 2 - 40, 22, 80, 9, white(0.48))

        const left = 44
        const right = TW - 44
        const ay = 52
        const size = right - left

        x.save()
        x.shadowColor = rgba(scaleRgb(pal.deep, 0.35), 0.62)
        x.shadowBlur = 46
        x.shadowOffsetY = 20
        pill(x, left, ay, size, size, '#2a2a30', 28)
        x.restore()

        x.save()
        roundRect(x, left, ay, size, size, 28)
        x.clip()
        if (track.art) drawCover(x, track.art, left, ay, size, size)
        else {
            const ng = x.createLinearGradient(left, ay, left + size, ay + size)
            ng.addColorStop(0, rgba(pal.dominant, 1))
            ng.addColorStop(1, rgba(pal.deep, 1))
            x.fillStyle = ng
            x.fillRect(left, ay, size, size)
            x.fillStyle = white(0.72)
            noteGlyph(x, left + size / 2, ay + size / 2, 150)
        }
        x.restore()

        x.save()
        x.strokeStyle = white(0.2)
        x.lineWidth = 2
        roundRect(x, left + 1, ay + 1, size - 2, size - 2, 27)
        x.stroke()
        x.restore()

        x.textAlign = 'left'
        x.textBaseline = 'alphabetic'
        x.fillStyle = '#ffffff'
        x.font = `42px ${STACK(BOLD)}`
        boldText(x, fit(x, track.title, 372), left, 634)
        x.font = `35px ${STACK(REG)}`
        x.fillStyle = white(0.72)
        x.fillText(fit(x, track.artist, 372), left, 680)

        const iy = 647
        x.fillStyle = white(0.18)
        dot(x, right - 93, iy, 28)
        dot(x, right - 27, iy, 28)
        x.strokeStyle = '#ffffff'
        x.lineWidth = 3
        x.lineJoin = 'round'
        star(x, right - 93, iy)
        x.fillStyle = '#ffffff'
        for (const d of [-11, 0, 11]) dot(x, right - 27 + d, iy, 3.6)

        const { total, baseP, baseElapsed } = track.timing
        const py = 716
        pill(x, left, py, size, 12, white(0.26))
        if (!isAnimated) {
            pill(x, left, py, size * baseP, 12, white(0.88))
            x.font = `23px ${STACK(REG)}`
            x.fillStyle = white(0.66)
            x.fillText(fmt(baseElapsed), left, py + 46)
            x.textAlign = 'right'
            x.fillText(`-${fmt(total - baseElapsed)}`, right, py + 46)
        }

        pill(x, TW / 2 - 62, py + 24, 124, 30, white(0.15), 8)
        x.fillStyle = white(0.74)
        x.font = `21px ${STACK(REG)}`
        x.textAlign = 'center'
        x.fillText('Lossless', TW / 2, py + 46)

        const cy = 836
        x.fillStyle = '#ffffff'
        x.strokeStyle = '#ffffff'
        triangle(x, TW / 2 - 150 - 16, cy, 33, 40, -1)
        triangle(x, TW / 2 - 150 + 16, cy, 33, 40, -1)
        pill(x, TW / 2 - 27, cy - 32, 19, 64, '#ffffff', 5)
        pill(x, TW / 2 + 8, cy - 32, 19, 64, '#ffffff', 5)
        triangle(x, TW / 2 + 150 - 16, cy, 33, 40, 1)
        triangle(x, TW / 2 + 150 + 16, cy, 33, 40, 1)

        const vy = 924
        x.fillStyle = white(0.68)
        x.strokeStyle = white(0.68)
        speaker(x, left + 12, vy, 0)
        pill(x, left + 46, vy - 6, size - 100, 12, white(0.28))
        pill(x, left + 46, vy - 6, (size - 100) * 0.58, 12, white(0.84))
        x.fillStyle = white(0.68)
        x.strokeStyle = white(0.68)
        speaker(x, right - 24, vy, 2)

        const by = 1006
        bottomIcons(x, by)
        if (LABELS[idx]) {
            x.fillStyle = white(0.68)
            x.font = `22px ${STACK(REG)}`
            x.textAlign = 'center'
            x.fillText(LABELS[idx], TW / 2, by + 54)
        }

        const out = createCanvas(TW, TH)
        const o = out.getContext('2d')
        o.globalAlpha = 1 - cardTrans
        o.drawImage(baseCanvas, 0, 0)
        o.globalAlpha = 1
        o.drawImage(uiCanvas, 0, 0)
        return o.getImageData(0, 0, TW, TH)
    }

    function quadBounds(quad) {
        let cx = 0
        let cy = 0
        for (const [x, y] of quad) {
            cx += x
            cy += y
        }
        cx /= quad.length
        cy /= quad.length
        let r = 0
        for (const [x, y] of quad) r = Math.max(r, Math.hypot(x - cx, y - cy))
        return { cx, cy, r }
    }

    function renderMusicBackground(ctx, tracks, quads) {
        const hero = tracks.find(t => t.art) || tracks[0]
        const hp = hero.palette

        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(blurredArt(hero.art, 72, 128, hp), 0, 0, W, H)

        const baseGrad = ctx.createLinearGradient(0, 0, W * 0.35, H)
        const topWash = mixRgb(hp.dominant, hp.bright, 0.25)
        const botWash = scaleRgb(hp.deep, mix(0.68, 0.85, hp.brightness))
        baseGrad.addColorStop(0, rgba(topWash, mix(0.28, 0.16, hp.brightness)))
        baseGrad.addColorStop(0.52, rgba(hp.deep, mix(0.22, 0.34, hp.brightness)))
        baseGrad.addColorStop(1, rgba(botWash, mix(0.62, 0.72, hp.brightness)))
        ctx.fillStyle = baseGrad
        ctx.fillRect(0, 0, W, H)

        ctx.save()
        ctx.globalCompositeOperation = 'screen'
        const stageOrbs = [
            { x: W * 0.18, y: H * 0.14, r: W * 0.85, col: hp.accent, a: mix(0.32, 0.2, hp.brightness) },
            { x: W * 0.86, y: H * 0.28, r: W * 0.78, col: (tracks[1] || hero).palette.accent, a: 0.25 },
            { x: W * 0.22, y: H * 0.74, r: W * 0.76, col: (tracks[2] || hero).palette.secondary, a: 0.24 },
            { x: W * 0.82, y: H * 0.82, r: W * 0.72, col: (tracks[3] || tracks[1] || hero).palette.dominant, a: 0.22 }
        ]
        for (const o of stageOrbs) {
            const rg = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.r)
            rg.addColorStop(0, rgba(o.col, o.a))
            rg.addColorStop(0.5, rgba(o.col, o.a * 0.38))
            rg.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = rg
            ctx.fillRect(0, 0, W, H)
        }

        quads.forEach((q, i) => {
            const pal = tracks[i].palette
            const { cx, cy, r } = quadBounds(q)
            const auraR = r * 1.65
            const a = mix(0.26, 0.16, hp.brightness) * mix(0.75, 1.1, pal.vibrancy)
            const rg = ctx.createRadialGradient(cx, cy, r * 0.12, cx, cy, auraR)
            rg.addColorStop(0, rgba(pal.accent, a))
            rg.addColorStop(0.52, rgba(pal.dominant, a * 0.4))
            rg.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = rg
            ctx.fillRect(0, 0, W, H)
        })

        for (let i = 0; i < 7; i++) {
            const pal = tracks[i % tracks.length].palette
            const bx = (0.1 + hash(i * 19 + 3, 71) * 0.8) * W
            const by = (0.06 + hash(i * 31 + 11, 29) * 0.78) * H
            const br = (0.14 + hash(i * 47 + 5, 13) * 0.24) * W
            const col = i % 2 === 0 ? pal.bright : pal.accent
            const ba = mix(0.11, 0.06, hp.brightness)
            const rg = ctx.createRadialGradient(bx, by, br * 0.15, bx, by, br)
            rg.addColorStop(0, rgba(col, ba))
            rg.addColorStop(0.72, rgba(col, ba * 0.35))
            rg.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = rg
            ctx.fillRect(0, 0, W, H)
        }
        ctx.restore()

        const floor = ctx.createLinearGradient(0, H * 0.62, 0, H)
        floor.addColorStop(0, 'rgba(0,0,0,0)')
        floor.addColorStop(1, rgba(scaleRgb(hp.deep, 0.45), 0.55))
        ctx.fillStyle = floor
        ctx.fillRect(0, 0, W, H)
    }

    function readScene(canvas, isPhoto = true) {
        const w = 72
        const h = 128
        const small = createCanvas(w, h)
        const x = small.getContext('2d')
        x.imageSmoothingQuality = 'high'
        x.drawImage(canvas, 0, 0, w, h)
        const raw = x.getImageData(0, 0, w, h).data

        const count = w * h
        const lums = new Float32Array(count)
        const sats = new Float32Array(count)
        const px = []
        let sumLum = 0, sumSat = 0, sumWarm = 0
        let darkCount = 0, brightCount = 0
        let skyLumSum = 0, skyCount = 0, groundLumSum = 0, groundCount = 0
        let accW = 0, accR = 0, accG = 0, accB = 0

        for (let i = 0; i < count; i++) {
            const r = raw[i * 4]
            const g = raw[i * 4 + 1]
            const b = raw[i * 4 + 2]
            const y = lum(r, g, b)
            const [, s, l] = rgbToHsl(r, g, b)
            const py = Math.floor(i / w) / (h - 1)
            const pxn = (i % w) / (w - 1)

            lums[i] = y
            sats[i] = s
            sumLum += y
            sumSat += s
            sumWarm += (r - b) / 255
            if (y < 55) darkCount++
            if (y > 205) brightCount++
            if (py < 0.3) { skyLumSum += y; skyCount++ }
            if (py > 0.58) { groundLumSum += y; groundCount++ }

            const aw = Math.pow(s, 1.8) * (0.25 + 0.75 * Math.sin(clamp(l, 0.08, 0.92) * Math.PI))
            if (aw > 0.04) {
                accW += aw
                accR += r * aw
                accG += g * aw
                accB += b * aw
            }
            px.push({ x: pxn, y: py, c: [r, g, b], l: y })
        }

        const sortedLum = Float32Array.from(lums).sort()
        const sortedSat = Float32Array.from(sats).sort()
        const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
        const p10 = pct(sortedLum, 0.1)
        const p50 = pct(sortedLum, 0.5)
        const p88 = pct(sortedLum, 0.88)
        const p90 = pct(sortedLum, 0.9)
        const p85Sat = pct(sortedSat, 0.85)
        const avgLum = sumLum / count
        const avgSat = sumSat / count
        const contrast = p90 - p10
        const darkRatio = darkCount / count
        const brightRatio = brightCount / count
        const skyLum = skyLumSum / Math.max(1, skyCount)
        const groundLum = groundLumSum / Math.max(1, groundCount)

        const mean = list => {
            const n = Math.max(1, list.length)
            return [0, 1, 2].map(k => list.reduce((t, p) => t + p.c[k], 0) / n)
        }
        const sortedPx = [...px].sort((a, b) => a.l - b.l)
        const light = mean(sortedPx.slice(-Math.max(12, Math.round(count * 0.1))))
        const dark = mean(sortedPx.slice(0, Math.max(12, Math.round(count * 0.18))))
        const mid = mean(sortedPx.slice(Math.round(count * 0.4), Math.round(count * 0.65)))
        const accent = accW > 0.5 ? [accR / accW, accG / accW, accB / accW] : light

        const hiThresh = Math.max(p88, avgLum + 20)
        let wx = 0, wy = 0, wSum = 0
        for (const p of px) {
            if (p.l <= hiThresh) continue
            const k = Math.pow((p.l - hiThresh) / Math.max(12, 255 - hiThresh), 1.5)
            wx += p.x * k
            wy += p.y * k
            wSum += k
        }
        const lightX = wSum > 0.05 ? clamp(wx / wSum, 0.06, 0.94) : 0.5
        const lightY = wSum > 0.05 ? clamp(wy / wSum, 0.04, 0.88) : 0.14

        let spread = 0
        if (wSum > 0.05) {
            for (const p of px) {
                if (p.l <= hiThresh) continue
                const k = Math.pow((p.l - hiThresh) / Math.max(12, 255 - hiThresh), 1.5)
                spread += Math.hypot(p.x - lightX, p.y - lightY) * k
            }
            spread /= wSum
        } else spread = 0.45

        const lightFocus = clamp((0.42 - spread) / 0.28)
        let vx = (lightX - 0.5) * 2.4
        let vy = (lightY - 0.5) * 2.4 - (isPhoto ? 0.24 : 0.35)
        if (Math.hypot(vx, vy) < 0.25) { vx = 0.18; vy = -0.85 }
        const vlen = Math.hypot(vx, vy) || 1

        const highlightWarmth = clamp((light[0] - light[2]) / 255, -1, 1)
        const overallWarmth = clamp((sumWarm / count) * 2.4, -1, 1)
        const mono = clamp(1 - (p85Sat - 0.08) / 0.14)
        const night = clamp((98 - p50) / 56) * clamp((darkRatio - 0.18) / 0.46)
        const highKey = clamp((p50 - 152) / 56)
        const outdoorSky = isPhoto
            ? clamp((skyLum - groundLum - 10) / 72) * clamp((skyLum - 118) / 84) * (1 - night * 0.72)
            : 0
        const golden = clamp((highlightWarmth * 0.7 + overallWarmth * 0.3 - 0.05) / 0.26) * (1 - mono)
        const cool = clamp((-highlightWarmth * 0.7 - overallWarmth * 0.3 - 0.04) / 0.24) * (1 - mono)
        const neon = clamp((p85Sat - 0.52) / 0.34) * clamp(night * 0.82 + (1 - outdoorSky) * 0.38) * (1 - mono)
        const flat = clamp((118 - contrast) / 68)
        const exposure = clamp(p50 / 158, 0.22, 1.2)

        const envBuf = new Uint8ClampedArray(raw)
        const sharpBuf = new Uint8ClampedArray(raw)
        boxBlur(envBuf, w, h, 7, 3)
        boxBlur(sharpBuf, w, h, 2, 2)

        return {
            isPhoto,
            envMap: { map: envBuf, w, h },
            sharpEnv: { map: sharpBuf, w, h },
            light, dark, mid, accent,
            lx: vx / vlen, ly: vy / vlen,
            lightX, lightY, lightFocus,
            avgLum, p10, p50, p90, contrast, avgSat, p85Sat,
            darkRatio, brightRatio, skyLum, groundLum,
            highlightWarmth, overallWarmth,
            mono, night, highKey, outdoorSky, golden, cool, neon, flat, exposure
        }
    }

    function refreshSceneEnv(scene, shadedCanvas) {
        const w = 72
        const h = 128
        const small = createCanvas(w, h)
        const x = small.getContext('2d')
        x.imageSmoothingQuality = 'high'
        x.drawImage(shadedCanvas, 0, 0, w, h)
        const raw = x.getImageData(0, 0, w, h).data
        const envBuf = new Uint8ClampedArray(raw)
        const sharpBuf = new Uint8ClampedArray(raw)
        boxBlur(envBuf, w, h, 7, 3)
        boxBlur(sharpBuf, w, h, 2, 2)
        scene.envMap = { map: envBuf, w, h }
        scene.sharpEnv = { map: sharpBuf, w, h }
    }

    function sampleMapInto(o, x, y, out) {
        const fx = clamp(x / (W - 1)) * (o.w - 1)
        const fy = clamp(y / (H - 1)) * (o.h - 1)
        const ix = Math.min(o.w - 2, fx | 0)
        const iy = Math.min(o.h - 2, fy | 0)
        const tx = fx - ix
        const ty = fy - iy
        const w00 = (1 - tx) * (1 - ty)
        const w10 = tx * (1 - ty)
        const w01 = (1 - tx) * ty
        const w11 = tx * ty
        const a = (iy * o.w + ix) * 4
        const b = a + o.w * 4
        const m = o.map
        out[0] = m[a] * w00 + m[a + 4] * w10 + m[b] * w01 + m[b + 4] * w11
        out[1] = m[a + 1] * w00 + m[a + 5] * w10 + m[b + 1] * w01 + m[b + 5] * w11
        out[2] = m[a + 2] * w00 + m[a + 6] * w10 + m[b + 2] * w01 + m[b + 6] * w11
    }

    function sampleMapCh(o, x, y, ch) {
        const fx = clamp(x / (W - 1)) * (o.w - 1)
        const fy = clamp(y / (H - 1)) * (o.h - 1)
        const ix = Math.min(o.w - 2, fx | 0)
        const iy = Math.min(o.h - 2, fy | 0)
        const tx = fx - ix
        const ty = fy - iy
        const a = (iy * o.w + ix) * 4 + ch
        const b = a + o.w * 4
        const m = o.map
        return (m[a] * (1 - tx) + m[a + 4] * tx) * (1 - ty) + (m[b] * (1 - tx) + m[b + 4] * tx) * ty
    }

    function blurMap(canvas, w, h, radius) {
        const s = createCanvas(w, h)
        const c = s.getContext('2d')
        c.imageSmoothingQuality = 'high'
        c.drawImage(canvas, 0, 0, w, h)
        const map = c.getImageData(0, 0, w, h).data
        boxBlur(map, w, h, radius, 3)
        return { map, w, h }
    }

    function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
        const sx = x0 - x1 + x2 - x3
        const sy = y0 - y1 + y2 - y3
        if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) return [x1 - x0, x2 - x1, x0, y1 - y0, y2 - y1, y0, 0, 0, 1]
        const dx1 = x1 - x2
        const dx2 = x3 - x2
        const dy1 = y1 - y2
        const dy2 = y3 - y2
        const det = dx1 * dy2 - dx2 * dy1
        const g = (sx * dy2 - dx2 * sy) / det
        const h = (dx1 * sy - sx * dy1) / det
        return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1]
    }

    function invert3([a, b, c, d, e, f, g, h, i]) {
        const A = e * i - f * h
        const B = c * h - b * i
        const C = b * f - c * e
        const det = a * A + d * B + g * C
        return [A / det, B / det, C / det, (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det, (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]
    }

    function projectUV(m, u, v) {
        const w = m[6] * u + m[7] * v + 1
        return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]
    }

    function localAffine(m, cx, cy) {
        const u0 = cx / TW
        const v0 = cy / TH
        const [x0, y0] = projectUV(m, u0, v0)
        const [x1, y1] = projectUV(m, (cx + 40) / TW, v0)
        const [x2, y2] = projectUV(m, u0, (cy + 20) / TH)
        return [(x1 - x0) / 40, (y1 - y0) / 40, (x2 - x0) / 20, (y2 - y0) / 20, x0, y0]
    }

    function pose(quad) {
        const fallback = { n: [0, 0, -1], t: [1, 0, 0], b: [0, 1, 0] }
        try {
            const m = squareToQuad(quad)
            const toCam = (a, b, c) => [(a - (W / 2) * c) / FOCAL, (b - (H / 2) * c) / FOCAL, c]
            const t = norm3(toCam(m[0], m[3], m[6]))
            const raw = norm3(toCam(m[1], m[4], m[7]))
            const k = dot3(t, raw)
            const b = norm3([raw[0] - t[0] * k, raw[1] - t[1] * k, raw[2] - t[2] * k])
            let n = norm3(cross3(t, b))
            if (n[2] > 0) n = [-n[0], -n[1], -n[2]]
            n = norm3([n[0] * 0.42, n[1] * 0.42, n[2] * 0.42 - 0.58])
            if (![...n, ...t, ...b].every(Number.isFinite)) return fallback
            return { n, t, b }
        } catch {
            return fallback
        }
    }

    function material(quad, P, scene, backdrop, palette, cardTrans, isMusicBg) {
        const L = norm3([scene.lx * 0.92, scene.ly * 0.92, -0.52])
        const L2 = norm3([-scene.lx * 0.68, -scene.ly * 0.45 - 0.35, -0.65])
        const lightRgb = scene.light.map(v => v / 255)
        const lightPow = clamp(lum(...scene.light) / 255, 0.38, 1)

        const rawEdgeCol = mixRgb(palette.accent, palette.bright, 0.28)
        const edgeGray = lum(...rawEdgeCol)
        const edgeCol = mixRgb(rawEdgeCol, [edgeGray, edgeGray, edgeGray], scene.mono * 0.72)

        const envMult = isMusicBg ? 0.96 : mix(0.72, 1.24, clamp(scene.exposure * 0.85 + scene.outdoorSky * 0.25))
        const edgeGlowPow = isMusicBg
            ? mix(0.42, 0.62, palette.vibrancy)
            : mix(0.18, 0.56, scene.night * 0.75 + scene.neon * 0.35) * (1 - scene.outdoorSky * 0.35)
        const bdLift = isMusicBg ? 8 : mix(3.5, 16, clamp(scene.exposure))
        const bdScale = isMusicBg ? 0.94 : mix(0.84, 0.96, clamp(scene.exposure))
        const dispScale = (1 - scene.mono * 0.55) * (isMusicBg ? 1.15 : 0.92) * SC
        const refScale = 34 * SC
        const oledBoost = isMusicBg ? 0.06 : scene.night * 0.12
        const tintStrength = isMusicBg ? 0.42 : mix(0.38, 0.56, 1 - scene.mono * 0.5)

        const envBuf = [0, 0, 0]
        const sharpBuf = [0, 0, 0]
        const ambBuf = [0, 0, 0]
        const bdBuf = [0, 0, 0]
        const out = [0, 0, 0]

        const pnx = P.n[0], pny = P.n[1], pnz = P.n[2]
        const ptx = P.t[0], pty = P.t[1], ptz = P.t[2]
        const pbx = P.b[0], pby = P.b[1], pbz = P.b[2]

        return (rgb, alpha, u, v, x, y) => {
            const px = u * TW - TW / 2
            const py = v * TH - TH / 2
            const qx = Math.abs(px) - (TW / 2 - RADIUS)
            const qy = Math.abs(py) - (TH / 2 - RADIUS)
            let ox = qx > 0 ? qx : 0
            let oy = qy > 0 ? qy : 0
            const edge = RADIUS - Math.hypot(ox, oy) - Math.min(qx > qy ? qx : qy, 0)
            if (!ox && !oy) {
                if (qx > qy) ox = 1
                else oy = 1
            }
            const ol = Math.hypot(ox, oy) || 1
            ox = ((px < 0 ? -1 : 1) * ox) / ol
            oy = ((py < 0 ? -1 : 1) * oy) / ol

            const t = clamp(1 - edge / BEVEL)
            const s = t * Math.sqrt(t)
            const cs = Math.sqrt(Math.max(0.0001, 1 - s * s))
            const lipD = (t - 0.54) / 0.23
            const innerLip = Math.exp(-(lipD * lipD))

            const bowX = (u - 0.5) * 0.14
            const bowY = (v - 0.5) * 0.14
            let fx = pnx + ptx * bowX + pbx * bowY
            let fy = pny + pty * bowX + pby * bowY
            let fz = pnz + ptz * bowX + pbz * bowY
            const fl = Math.hypot(fx, fy, fz) || 1
            fx /= fl; fy /= fl; fz /= fl

            const sx = ptx * ox + pbx * oy
            const sy = pty * ox + pby * oy
            const sz = ptz * ox + pbz * oy

            let nx = fx * cs + sx * s
            let ny = fy * cs + sy * s
            let nz = fz * cs + sz * s
            const nl = Math.hypot(nx, ny, nz) || 1
            nx /= nl; ny /= nl; nz /= nl

            let vx = -(x - W / 2) / FOCAL
            let vy = -(y - H / 2) / FOCAL
            let vz = -1
            const vl = Math.hypot(vx, vy, vz) || 1
            vx /= vl; vy /= vl; vz /= vl

            const ndv = clamp(nx * vx + ny * vy + nz * vz, 0.02, 1)
            const fres = 0.06 + 0.94 * Math.pow(1 - ndv, 4.6)

            let hx = L[0] + vx, hy = L[1] + vy, hz = L[2] + vz
            const hl = Math.hypot(hx, hy, hz) || 1
            const ndh = clamp((nx * hx + ny * hy + nz * hz) / hl)
            const spec = Math.min(1.15, Math.pow(ndh, 110) * 1.65 + Math.pow(ndh, 16) * 0.12)

            let h2x = L2[0] + vx, h2y = L2[1] + vy, h2z = L2[2] + vz
            const h2l = Math.hypot(h2x, h2y, h2z) || 1
            const ndh2 = clamp((nx * h2x + ny * h2y + nz * h2z) / h2l)
            const fillSpec = Math.pow(ndh2, 26) * 0.24

            const dotNI = -(nx * vx + ny * vy + nz * vz)
            const rx = -vx - 2 * dotNI * nx
            const ry = -vy - 2 * dotNI * ny

            const envX = W * (0.5 + (x / W - 0.5) * 0.46 + rx * 0.82)
            const envY = H * (0.5 + (y / H - 0.5) * 0.46 + ry * 0.82)
            sampleMapInto(scene.envMap, envX, envY, envBuf)
            if (s > 0.06) {
                sampleMapInto(scene.sharpEnv, envX, envY, sharpBuf)
                const sm = clamp(s * 0.85, 0, 0.8)
                envBuf[0] = mix(envBuf[0], sharpBuf[0], sm)
                envBuf[1] = mix(envBuf[1], sharpBuf[1], sm)
                envBuf[2] = mix(envBuf[2], sharpBuf[2], sm)
            }
            sampleMapInto(scene.envMap, x, y, ambBuf)
            const ambLum = Math.max(1, lum(ambBuf[0], ambBuf[1], ambBuf[2]))

            const refX = x - sx * s * refScale
            const refY = y - sy * s * refScale
            if (s > 0.05) {
                const disp = s * (3.2 + fres * 4.4) * dispScale
                bdBuf[0] = sampleMapCh(backdrop, refX - sx * disp, refY - sy * disp, 0)
                bdBuf[1] = sampleMapCh(backdrop, refX, refY, 1)
                bdBuf[2] = sampleMapCh(backdrop, refX + sx * disp, refY + sy * disp, 2)
            } else {
                sampleMapInto(backdrop, refX, refY, bdBuf)
            }

            const g = clamp((1 - alpha) / cardTrans)
            const gloss = 0.36 + 0.64 * g
            const microFrost = g > 0.2 ? (hash(x, y) - 0.5) * 3.8 * g : 0
            const side = (u - 0.5) * scene.lx + (v - 0.5) * scene.ly
            const reflAlign = rx * scene.lx + ry * scene.ly
            const band = Math.exp(-(((side * 0.72 + reflAlign * 0.28 - 0.14) / 0.13) ** 2))
            const facing = sx * scene.lx + sy * scene.ly
            const seam = 1 - clamp(edge / 2.6)
            const frost = clamp(cardTrans * g * (1.05 + s * 1.7), 0, 0.58)
            const sky = Math.pow(clamp(1.12 - u * 0.62 - v * 0.74), 2.2) * (0.35 + 0.65 * g) * (1 - s)
            const rimLine = Math.exp(-(((edge - 1.7) / 1.15) ** 2)) * (0.3 + 0.7 * clamp(0.5 + facing * 0.9))
            const caustic = Math.exp(-(((u * 0.85 + (1 - v) * 0.55 - 1.18) / 0.07) ** 2)) * (1 - s) * g
            const rimGlow = (innerLip * 0.65 + s * s * 0.55) * edgeGlowPow * (0.45 + 0.55 * g)

            for (let n = 0; n < 3; n++) {
                const tint = clamp(ambBuf[n] / ambLum, 0.68, 1.42)
                let c = rgb[n] * (1 + (tint - 1) * tintStrength)
                c = c * 0.89 + scene.dark[n] * (isMusicBg ? 0.07 : 0.09) + ambBuf[n] * 0.06
                c = mix(c, rgb[n] * (1 + oledBoost), (1 - g) * 0.42)
                if (side < 0) c *= 1 + side * (isMusicBg ? 0.28 : 0.36)
                c = mix(c, bdBuf[n] * bdScale + bdLift + microFrost, frost)

                const add =
                    envBuf[n] * fres * 1.18 * envMult * gloss +
                    (spec * 185 * lightPow + band * 24 * lightPow) * gloss * lightRgb[n] +
                    fillSpec * 55 * (scene.accent[n] / 255) * (0.4 + 0.6 * s) +
                    (s * s * Math.max(0, facing) * 52 + innerLip * Math.max(0, facing + 0.3) * 28) * lightPow * lightRgb[n] +
                    edgeCol[n] * rimGlow +
                    (sky * 15 * lightRgb[n] + rimLine * 46 * (0.55 + 0.45 * lightRgb[n]) + caustic * 18 * (palette.bright[n] / 255)) * lightPow * gloss

                c += 108 * (1 - Math.exp(-add / 108))
                c *= 1 - s * Math.max(0, -facing) * 0.14
                c *= 1 - seam * 0.06
                out[n] = clamp(c, 0, 255)
            }
            return out
        }
    }

    function warp(dst, tex, quad, shade) {
        const inv = invert3(squareToQuad(quad))
        const xs = quad.map(p => p[0])
        const ys = quad.map(p => p[1])
        const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 2)
        const x1 = Math.min(W - 1, Math.ceil(Math.max(...xs)) + 2)
        const y0 = Math.max(0, Math.floor(Math.min(...ys)) - 2)
        const y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)) + 2)
        const td = tex.data
        const dd = dst.data
        const offs = [0.25, 0.75]
        const innerX = TW / 2 - RADIUS
        const innerY = TH / 2 - RADIUS
        const rgbSample = [0, 0, 0]

        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                let ar = 0, ag = 0, ab = 0, aa = 0, hits = 0
                for (const oy of offs) {
                    for (const ox of offs) {
                        const X = x + ox
                        const Y = y + oy
                        const w = inv[6] * X + inv[7] * Y + inv[8]
                        const u = (inv[0] * X + inv[1] * Y + inv[2]) / w
                        const v = (inv[3] * X + inv[4] * Y + inv[5]) / w
                        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue
                        const qx = Math.abs(u * TW - TW / 2) - innerX
                        const qy = Math.abs(v * TH - TH / 2) - innerY
                        if (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) > RADIUS) continue
                        hits++
                        const fx = u * TW - 0.5
                        const fy = v * TH - 0.5
                        const ix = Math.max(0, Math.min(TW - 2, Math.floor(fx)))
                        const iy = Math.max(0, Math.min(TH - 2, Math.floor(fy)))
                        const tx = Math.max(0, Math.min(1, fx - ix))
                        const ty = Math.max(0, Math.min(1, fy - iy))
                        const p00 = (iy * TW + ix) * 4
                        const p10 = p00 + 4
                        const p01 = p00 + TW * 4
                        const p11 = p01 + 4
                        const w00 = (1 - tx) * (1 - ty)
                        const w10 = tx * (1 - ty)
                        const w01 = (1 - tx) * ty
                        const w11 = tx * ty
                        ar += td[p00] * w00 + td[p10] * w10 + td[p01] * w01 + td[p11] * w11
                        ag += td[p00 + 1] * w00 + td[p10 + 1] * w10 + td[p01 + 1] * w01 + td[p11 + 1] * w11
                        ab += td[p00 + 2] * w00 + td[p10 + 2] * w10 + td[p01 + 2] * w01 + td[p11 + 2] * w11
                        aa += td[p00 + 3] * w00 + td[p10 + 3] * w10 + td[p01 + 3] * w01 + td[p11 + 3] * w11
                    }
                }
                if (!hits) continue
                const o = (y * W + x) * 4
                const A = hits / 4
                const k = inv[6] * (x + 0.5) + inv[7] * (y + 0.5) + inv[8]
                const u = clamp((inv[0] * (x + 0.5) + inv[1] * (y + 0.5) + inv[2]) / k)
                const v = clamp((inv[3] * (x + 0.5) + inv[4] * (y + 0.5) + inv[5]) / k)
                rgbSample[0] = ar / hits
                rgbSample[1] = ag / hits
                rgbSample[2] = ab / hits
                const lit = shade(rgbSample, aa / hits / 255, u, v, x, y)
                dd[o] = dd[o] * (1 - A) + lit[0] * A
                dd[o + 1] = dd[o + 1] * (1 - A) + lit[1] * A
                dd[o + 2] = dd[o + 2] * (1 - A) + lit[2] * A
            }
        }
    }

    function warpToSprite(spriteImg, bx, by, bw, bh, tex, quad, shade) {
        const inv = invert3(squareToQuad(quad))
        const xs = quad.map(p => p[0])
        const ys = quad.map(p => p[1])
        const x0 = Math.max(bx, Math.floor(Math.min(...xs)) - 2)
        const x1 = Math.min(bx + bw - 1, Math.ceil(Math.max(...xs)) + 2)
        const y0 = Math.max(by, Math.floor(Math.min(...ys)) - 2)
        const y1 = Math.min(by + bh - 1, Math.ceil(Math.max(...ys)) + 2)
        const td = tex.data
        const dd = spriteImg.data
        const offs = [0.25, 0.75]
        const innerX = TW / 2 - RADIUS
        const innerY = TH / 2 - RADIUS
        const rgbSample = [0, 0, 0]

        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                let ar = 0, ag = 0, ab = 0, aa = 0, hits = 0
                for (const oy of offs) {
                    for (const ox of offs) {
                        const X = x + ox
                        const Y = y + oy
                        const w = inv[6] * X + inv[7] * Y + inv[8]
                        const u = (inv[0] * X + inv[1] * Y + inv[2]) / w
                        const v = (inv[3] * X + inv[4] * Y + inv[5]) / w
                        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue
                        const qx = Math.abs(u * TW - TW / 2) - innerX
                        const qy = Math.abs(v * TH - TH / 2) - innerY
                        if (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) > RADIUS) continue
                        hits++
                        const fx = u * TW - 0.5
                        const fy = v * TH - 0.5
                        const ix = Math.max(0, Math.min(TW - 2, Math.floor(fx)))
                        const iy = Math.max(0, Math.min(TH - 2, Math.floor(fy)))
                        const tx = Math.max(0, Math.min(1, fx - ix))
                        const ty = Math.max(0, Math.min(1, fy - iy))
                        const p00 = (iy * TW + ix) * 4
                        const p10 = p00 + 4
                        const p01 = p00 + TW * 4
                        const p11 = p01 + 4
                        const w00 = (1 - tx) * (1 - ty)
                        const w10 = tx * (1 - ty)
                        const w01 = (1 - tx) * ty
                        const w11 = tx * ty
                        ar += td[p00] * w00 + td[p10] * w10 + td[p01] * w01 + td[p11] * w11
                        ag += td[p00 + 1] * w00 + td[p10 + 1] * w10 + td[p01 + 1] * w01 + td[p11 + 1] * w11
                        ab += td[p00 + 2] * w00 + td[p10 + 2] * w10 + td[p01 + 2] * w01 + td[p11 + 2] * w11
                        aa += td[p00 + 3] * w00 + td[p10 + 3] * w10 + td[p01 + 3] * w01 + td[p11 + 3] * w11
                    }
                }
                if (!hits) continue
                const o = ((y - by) * bw + (x - bx)) * 4
                const A = hits / 4
                const k = inv[6] * (x + 0.5) + inv[7] * (y + 0.5) + inv[8]
                const u = clamp((inv[0] * (x + 0.5) + inv[1] * (y + 0.5) + inv[2]) / k)
                const v = clamp((inv[3] * (x + 0.5) + inv[4] * (y + 0.5) + inv[5]) / k)
                rgbSample[0] = ar / hits
                rgbSample[1] = ag / hits
                rgbSample[2] = ab / hits
                const lit = shade(rgbSample, aa / hits / 255, u, v, x, y)
                const dstA = dd[o + 3] / 255
                const outA = A + dstA * (1 - A)
                if (outA > 1e-4) {
                    dd[o] = clamp((lit[0] * A + dd[o] * dstA * (1 - A)) / outA, 0, 255)
                    dd[o + 1] = clamp((lit[1] * A + dd[o + 1] * dstA * (1 - A)) / outA, 0, 255)
                    dd[o + 2] = clamp((lit[2] * A + dd[o + 2] * dstA * (1 - A)) / outA, 0, 255)
                    dd[o + 3] = Math.round(clamp(outA * 255, 0, 255))
                }
            }
        }
    }

    function hasAlpha(img) {
        const c = createCanvas(64, 64).getContext('2d')
        c.drawImage(img, 0, 0, 64, 64)
        const d = c.getImageData(0, 0, 64, 64).data
        let n = 0
        for (let i = 3; i < d.length; i += 4) if (d[i] < 245) n++
        return n > 64 * 64 * 0.02
    }

    async function removeBg(buffer) {
        const form = new FormData()
        form.append('image', buffer, { filename: 'image.jpg' })
        form.append('format', 'png')
        form.append('model', 'v1')

        const res = await axios.post('https://api2.pixelcut.app/image/matte/v1', form, {
            headers: {
                ...form.getHeaders(),
                'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
                'Accept': 'application/json, text/plain, */*',
                'sec-ch-ua': '"Chromium";v="139", "Not;A=Brand";v="99"',
                'x-locale': 'en',
                'x-client-version': 'web:pixa.com:4a5b0af2',
                'sec-ch-ua-mobile': '?1',
                'sec-ch-ua-platform': '"Android"',
                'origin': 'https://www.pixa.com',
                'referer': 'https://www.pixa.com/'
            },
            responseType: 'arraybuffer',
            timeout: 25000
        })
        return Buffer.from(res.data)
    }

    async function cutOut(photo) {
        try {
            return await loadImage(await removeBg(photo))
        } catch {
            return null
        }
    }

    function outline(quad) {
        const m = squareToQuad(quad)
        const corners = [[RADIUS, RADIUS, 180], [TW - RADIUS, RADIUS, 270], [TW - RADIUS, TH - RADIUS, 0], [RADIUS, TH - RADIUS, 90]]
        return corners.flatMap(([cx, cy, start]) =>
            Array.from({ length: 9 }, (_, i) => {
                const a = ((start + i * 11.25) * Math.PI) / 180
                const u = (cx + Math.cos(a) * RADIUS) / TW
                const v = (cy + Math.sin(a) * RADIUS) / TH
                const w = m[6] * u + m[7] * v + 1
                return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]
            })
        )
    }

    function trace(ctx, points, dx = 0, dy = 0) {
        points.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)))
        ctx.closePath()
    }

    function drawCardSpill(ctx, quads, tracks, scene, isMusicBg, energyBoost = 0) {
        const baseStrength = isMusicBg
            ? 0.24
            : mix(0.06, 0.28, clamp(scene.night * 0.85 + scene.neon * 0.35)) * (1 - scene.outdoorSky * 0.45)
        const str = baseStrength * (1 + energyBoost * 0.55)
        if (str <= 0.02) return

        ctx.save()
        ctx.globalCompositeOperation = 'screen'
        quads.forEach((q, i) => {
            const pal = tracks[i].palette
            const { cx, cy, r } = quadBounds(q)
            let col = mixRgb(pal.accent, pal.dominant, 0.32)
            if (scene.mono > 0.6) {
                const l = lum(...col)
                col = mixRgb(col, [l, l, l], scene.mono * 0.78)
            }
            const a = str * mix(0.78, 1.15, pal.vibrancy)
            const rg = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * (1.55 + energyBoost * 0.14))
            rg.addColorStop(0, rgba(col, a))
            rg.addColorStop(0.48, rgba(col, a * 0.38))
            rg.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = rg
            ctx.fillRect(0, 0, W, H)
        })
        ctx.restore()
    }

    function shadowPath(ctx, quad, scene, palette, isMusicBg, backdrop) {
        const OFF = 6000
        const here = [0, 0, 0]
        const bb = quadBounds(quad)
        sampleMapInto(backdrop, bb.cx, bb.cy, here)
        const soft = mixRgb(scaleRgb(here, 0.52), scaleRgb(palette.deep, 0.7), isMusicBg ? 0.5 : 0.32)
        const shadowCol = mixRgb(soft, scene.dark, 0.18)
        const [r, g, b] = shadowCol.map(Math.round)

        const dirScale = (isMusicBg ? 0.82 : mix(0.75, 1.18, clamp(scene.outdoorSky * 0.7 + scene.lightFocus * 0.4))) * SC
        const blurScale = (isMusicBg ? 1.15 : mix(1.18, 0.84, clamp(scene.outdoorSky * 0.65 + scene.lightFocus * 0.35))) * SC
        const alphaScale = isMusicBg ? 1.05 : mix(0.82, 1.08, clamp(scene.exposure * 0.85))
        const pts = outline(quad)

        ctx.save()
        for (const [alpha, blur, distance] of [[0.3, 120, 58], [0.24, 38, 22], [0.22, 10, 5]]) {
            ctx.shadowColor = `rgba(${r},${g},${b},${clamp(alpha * alphaScale, 0.1, 0.5)})`
            ctx.shadowBlur = blur * blurScale
            ctx.shadowOffsetX = OFF - scene.lx * distance * dirScale
            ctx.shadowOffsetY = -scene.ly * distance * dirScale
            ctx.fillStyle = '#000'
            ctx.beginPath()
            trace(ctx, pts, -OFF)
            ctx.fill()
        }
        ctx.restore()
    }

    function avgColor(tex) {
        const d = tex.data
        let r = 0, g = 0, b = 0, n = 0
        for (let i = 0; i < d.length; i += 64) {
            r += d[i]; g += d[i + 1]; b += d[i + 2]; n++
        }
        return [r / n, g / n, b / n]
    }

    function wall(ctx, quad, P, scene, palette, isMusicBg, backdrop) {
        const pts = outline(quad)
        const cx = pts.reduce((t, p) => t + p[0], 0) / pts.length
        const cy = pts.reduce((t, p) => t + p[1], 0) / pts.length
        const nz = -P.n[2]
        let dx = -(P.n[0] + ((cx - W / 2) / FOCAL) * nz) * THICK
        let dy = -(P.n[1] + ((cy - H / 2) / FOCAL) * nz) * THICK
        const len = Math.hypot(dx, dy)
        const minLen = 3.5 * SC
        const maxLen = 15 * SC
        if (len < 1e-3) {
            dx = -scene.lx * 3 * SC
            dy = -scene.ly * 3 * SC
        } else if (len < minLen) {
            dx *= minLen / len
            dy *= minLen / len
        } else if (len > maxLen) {
            dx *= maxLen / len
            dy *= maxLen / len
        }

        let area = 0
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i]
            const b = pts[(i + 1) % pts.length]
            area += a[0] * b[1] - b[0] * a[1]
        }
        const sgn = area > 0 ? 1 : -1

        const here = [0, 0, 0]
        sampleMapInto(backdrop, cx, cy, here)
        let glassCol = mixRgb(palette.dominant, palette.accent, isMusicBg ? 0.48 : 0.34)
        if (scene.mono > 0.6) {
            const gl = lum(...glassCol)
            glassCol = mixRgb(glassCol, [gl, gl, gl], scene.mono * 0.72)
        }
        const lift = c => mixRgb(c, [255, 255, 255], 0.22)
        const base = lift(glassCol).map((v, n) => v * 0.5 + scene.light[n] * 0.2 + here[n] * 0.3)
        const edgeGlow = isMusicBg ? 0.32 : mix(0.14, 0.34, scene.night * 0.7 + scene.neon * 0.3)

        ctx.save()
        ctx.lineJoin = 'round'
        ctx.lineWidth = 1.15
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i]
            const b = pts[(i + 1) % pts.length]
            const ex = b[0] - a[0]
            const ey = b[1] - a[1]
            const el = Math.hypot(ex, ey) || 1
            const ox = (sgn * ey) / el
            const oy = (-sgn * ex) / el
            if (ox * dx + oy * dy <= 0) continue

            const faceLight = clamp(0.5 + 0.5 * (ox * scene.lx + oy * scene.ly))
            const lit = 0.62 + 0.5 * faceLight
            const mx = (a[0] + b[0]) / 2
            const my = (a[1] + b[1]) / 2
            const grad = ctx.createLinearGradient(mx, my, mx + dx, my + dy)
            const c1 = base.map((v, n) => Math.round(clamp(v * lit * 1.12 + palette.accent[n] * edgeGlow * 0.4 + 14, 0, 255)))
            const c2 = base.map((v, n) => Math.round(clamp(v * lit * 0.82 + here[n] * 0.3, 0, 255)))
            grad.addColorStop(0, `rgba(${c1},0.96)`)
            grad.addColorStop(0.55, `rgba(${c2},0.78)`)
            grad.addColorStop(1, `rgba(${c2},0.34)`)
            ctx.fillStyle = grad
            ctx.strokeStyle = grad
            ctx.beginPath()
            ctx.moveTo(a[0], a[1])
            ctx.lineTo(b[0], b[1])
            ctx.lineTo(b[0] + dx, b[1] + dy)
            ctx.lineTo(a[0] + dx, a[1] + dy)
            ctx.closePath()
            ctx.fill()
            ctx.stroke()

            const hl = mixRgb(scene.light, palette.bright, 0.3)
            ctx.strokeStyle = rgba(hl, 0.22 + faceLight * 0.55)
            ctx.lineWidth = 1.3
            ctx.beginPath()
            ctx.moveTo(a[0] + dx, a[1] + dy)
            ctx.lineTo(b[0] + dx, b[1] + dy)
            ctx.stroke()

            if (faceLight > 0.5) {
                ctx.strokeStyle = rgba(mixRgb(scene.light, [255, 255, 255], 0.4), (faceLight - 0.46) * 0.95)
                ctx.lineWidth = 1.7
                ctx.beginPath()
                ctx.moveTo(a[0], a[1])
                ctx.lineTo(b[0], b[1])
                ctx.stroke()
            }
            ctx.lineWidth = 1.15
        }
        ctx.restore()
    }

    function buildPersonShadowMask(layer, scene) {
        const w = 180
        const h = 320
        const mask = createCanvas(w, h)
        const m = mask.getContext('2d')
        m.drawImage(layer, 0, 0, w, h)
        const img = m.getImageData(0, 0, w, h)
        const d = img.data
        boxBlur(d, w, h, 4, 3)
        const opacity = mix(0.28, 0.42, clamp(scene.exposure))
        for (let i = 0; i < d.length; i += 4) {
            for (let n = 0; n < 3; n++) d[i + n] = scene.dark[n] * 0.5
            d[i + 3] *= opacity
        }
        m.putImageData(img, 0, 0)
        return mask
    }

    function personShadow(ctx, layer, quads, scene) {
        const mask = buildPersonShadowMask(layer, scene)
        ctx.save()
        ctx.beginPath()
        quads.forEach(q => trace(ctx, outline(q)))
        ctx.clip()
        ctx.globalAlpha = 0.78
        ctx.drawImage(mask, -scene.lx * 38 * SC, -scene.ly * 38 * SC, W, H)
        ctx.globalAlpha = 0.52
        ctx.drawImage(mask, -scene.lx * 12 * SC, -scene.ly * 12 * SC, W, H)
        ctx.restore()
    }

    function glowOf(quads, colors) {
        const w = 135
        const h = 240
        const c = createCanvas(w, h)
        const x = c.getContext('2d')
        quads.forEach((q, i) => {
            x.fillStyle = rgba(colors[i], 1)
            x.beginPath()
            outline(q).forEach(([px, py], j) => {
                const X = (px * w) / W
                const Y = (py * h) / H
                if (j) x.lineTo(X, Y)
                else x.moveTo(X, Y)
            })
            x.closePath()
            x.fill()
        })
        const img = x.getImageData(0, 0, w, h)
        boxBlur(img.data, w, h, 7, 3)
        x.putImageData(img, 0, 0)
        return c
    }

    function harmonizeSubject(pen, layer, scene, heroPalette) {
        const img = pen.getImageData(0, 0, W, H)
        const d = img.data
        const amb = [0, 0, 0]
        const darkFloor = scaleRgb(mixRgb(scene.dark, heroPalette.deep, 0.5), 0.22)

        for (let y = 0; y < H; y++) {
            const groundFade = y > H * 0.76 ? clamp((y - H * 0.76) / (H * 0.24)) : 0
            const groundMul = 1 - groundFade * groundFade * 0.32
            for (let x = 0; x < W; x++) {
                const o = (y * W + x) * 4
                if (d[o + 3] < 4) continue
                sampleMapInto(scene.envMap, x, y, amb)
                const l = lum(d[o], d[o + 1], d[o + 2])
                const t = l / 255
                const ambMix = (1 - t * 0.65) * 0.22
                for (let n = 0; n < 3; n++) {
                    let c = d[o + n]
                    c = mix(c, c * 0.62 + amb[n] * 0.42, ambMix)
                    c = Math.max(c, darkFloor[n] * (1 - t))
                    c *= groundMul
                    d[o + n] = clamp(c, 0, 255)
                }
            }
        }
        pen.putImageData(img, 0, 0)
    }

    function rimLight(pen, layer, glow, scene, isMusicBg, splitReactive = false) {
        const w = 270
        const h = 480
        const small = createCanvas(w, h)
        const s = small.getContext('2d')
        s.drawImage(layer, 0, 0, w, h)
        const sd = s.getImageData(0, 0, w, h).data

        const alphaTight = new Float32Array(w * h)
        const alphaWide = new Float32Array(w * h)
        for (let i = 0; i < w * h; i++) {
            const a = sd[i * 4 + 3] / 255
            alphaTight[i] = a
            alphaWide[i] = a
        }
        boxBlur1(alphaTight, w, h, 3, 2)
        boxBlur1(alphaWide, w, h, 8, 2)

        const g = createCanvas(w, h)
        const gx = g.getContext('2d')
        gx.drawImage(glow, 0, 0, w, h)
        const gd = gx.getImageData(0, 0, w, h).data

        const rimMap = new Float32Array(w * h * 3)
        const cardRimPow = isMusicBg
            ? 0.92
            : mix(0.54, 0.96, clamp(scene.night * 0.8 + scene.neon * 0.35)) * (1 - scene.highKey * 0.25)
        const keyRimPow = isMusicBg ? 0.22 : mix(0.16, 0.36, clamp(scene.outdoorSky * 0.7 + scene.lightFocus * 0.45))

        for (let y = 0; y < h; y++) {
            const ym = Math.max(0, y - 1)
            const yp = Math.min(h - 1, y + 1)
            for (let x = 0; x < w; x++) {
                const idx = y * w + x
                const a = sd[idx * 4 + 3] / 255
                if (a < 0.02) continue

                const edgeTight = clamp((a - alphaTight[idx]) * 3.1)
                const edgeWide = clamp((a - alphaWide[idx]) * 1.75)

                const xm = Math.max(0, x - 1)
                const xp = Math.min(w - 1, x + 1)
                const gxA = alphaTight[y * w + xm] - alphaTight[y * w + xp]
                const gyA = alphaTight[ym * w + x] - alphaTight[yp * w + x]
                const gl = Math.hypot(gxA, gyA) || 1
                const keyFace = clamp((gxA / gl) * scene.lx + (gyA / gl) * scene.ly)

                const gi = idx * 4
                const ga = gd[gi + 3] / 255
                const invGa = ga > 0.02 ? 1 / ga : 0
                const cardStrength = (edgeTight * 0.78 + edgeWide * 0.36) * clamp(ga * 1.9) * cardRimPow
                const keyStrength = edgeTight * keyFace * keyRimPow

                const ro = idx * 3
                for (let n = 0; n < 3; n++) {
                    const cardC = clamp(gd[gi + n] * invGa * 1.18, 0, 255)
                    const keyC = scene.light[n]
                    rimMap[ro + n] = clamp(cardC * cardStrength + keyC * keyStrength, 0, 255)
                }
            }
        }

        const full = pen.getImageData(0, 0, W, H)
        const fd = full.data
        const pulseCanvas = splitReactive ? createCanvas(W, H) : null
        const pulseCtx = pulseCanvas ? pulseCanvas.getContext('2d') : null
        const pulseImg = pulseCtx ? pulseCtx.createImageData(W, H) : null
        const pd = pulseImg ? pulseImg.data : null
        const baseScale = splitReactive ? 0.56 : 1.0

        for (let y = 0; y < H; y++) {
            const fy = (y / (H - 1)) * (h - 1)
            const iy = Math.min(h - 2, fy | 0)
            const ty = fy - iy
            for (let x = 0; x < W; x++) {
                const o = (y * W + x) * 4
                const pa = fd[o + 3]
                if (pa < 4) continue
                const fx = (x / (W - 1)) * (w - 1)
                const ix = Math.min(w - 2, fx | 0)
                const tx = fx - ix
                const w00 = (1 - tx) * (1 - ty)
                const w10 = tx * (1 - ty)
                const w01 = (1 - tx) * ty
                const w11 = tx * ty
                const a = (iy * w + ix) * 3
                const b = a + w * 3
                const mask = pa / 255

                let maxRim = 0
                for (let n = 0; n < 3; n++) {
                    const rim = (rimMap[a + n] * w00 + rimMap[a + 3 + n] * w10 + rimMap[b + n] * w01 + rimMap[b + 3 + n] * w11) * mask
                    if (rim > maxRim) maxRim = rim
                    if (rim < 0.5) continue
                    const baseRim = rim * baseScale
                    const c = fd[o + n]
                    const screenC = 255 - ((255 - c) * (255 - baseRim)) / 255
                    fd[o + n] = clamp(screenC + baseRim * 0.14, 0, 255)
                    if (pd) pd[o + n] = clamp(rim * 1.15, 0, 255)
                }
                if (pd && maxRim > 1) pd[o + 3] = Math.round(clamp(maxRim * 1.5, 0, 255) * mask)
            }
        }
        pen.putImageData(full, 0, 0)
        if (pulseCtx && pulseImg) pulseCtx.putImageData(pulseImg, 0, 0)
        return pulseCanvas
    }

    function photoBackgroundShader(canvas, scene) {
        const w = 135
        const h = 240
        const small = createCanvas(w, h)
        const s = small.getContext('2d')
        s.imageSmoothingQuality = 'high'
        s.drawImage(canvas, 0, 0, w, h)
        const src = s.getImageData(0, 0, w, h).data

        const count = w * h
        const mask = new Float32Array(count)
        const bloomTight = new Uint8ClampedArray(count * 4)
        const bloomWide = new Uint8ClampedArray(count * 4)

        const baseThresh = mix(178, 128, scene.night * 0.75 + scene.neon * 0.35)
        const threshold = clamp(Math.max(baseThresh, scene.p90 * 0.92), 118, 232)
        const invRange = 1 / Math.max(20, 255 - threshold)

        for (let i = 0; i < count; i++) {
            const y = lum(src[i * 4], src[i * 4 + 1], src[i * 4 + 2])
            const m = clamp((y - threshold) * invRange)
            const mPow = m * Math.sqrt(m)
            mask[i] = mPow
            const o = i * 4
            bloomTight[o] = src[o] * mPow
            bloomTight[o + 1] = src[o + 1] * mPow
            bloomTight[o + 2] = src[o + 2] * mPow
            bloomTight[o + 3] = 255
            bloomWide[o] = bloomTight[o]
            bloomWide[o + 1] = bloomTight[o + 1]
            bloomWide[o + 2] = bloomTight[o + 2]
            bloomWide[o + 3] = 255
        }
        boxBlur(bloomTight, w, h, 3, 2)
        boxBlur(bloomWide, w, h, 9, 3)

        const sunNormX = scene.lightX
        const sunNormY = scene.outdoorSky > 0.3
            ? mix(scene.lightY, Math.min(scene.lightY, 0.08), scene.outdoorSky * 0.7)
            : scene.lightY
        const sunX = sunNormX * w
        const sunY = sunNormY * h

        const rayStrength = clamp(scene.outdoorSky * 0.72 + scene.lightFocus * (1 - scene.night * 0.55) * 0.32, 0, 0.85)
        const rays = new Float32Array(count)
        if (rayStrength > 0.04) {
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    let sum = 0, weight = 0, k = 1
                    for (let i = 0; i < 24; i++) {
                        const f = i / 27
                        const px = Math.round(x + (sunX - x) * f)
                        const py = Math.round(y + (sunY - y) * f)
                        if (px >= 0 && px < w && py >= 0 && py < h) sum += mask[py * w + px] * k
                        weight += k
                        k *= 0.92
                    }
                    const angle = Math.atan2(y - sunY, x - sunX)
                    const beam = Math.max(0, Math.sin(angle * 15 + 1.4) * 0.58 + Math.sin(angle * 33) * 0.42) ** 2
                    const fall = clamp(1 - Math.hypot(x - sunX, y - sunY) / (h * 0.92))
                    rays[y * w + x] = clamp((sum / weight) * 1.45 + beam * 0.42 * scene.outdoorSky) * fall
                }
            }
            boxBlur1(rays, w, h, 2, 2)
        }

        const monoScale = 1 - scene.mono
        let lightTint = mixRgb([255, 255, 255], scene.light, 0.65)
        if (scene.golden > 0.2) lightTint = mixRgb(lightTint, [255, 214, 152], scene.golden * 0.55)
        else if (scene.cool > 0.2) lightTint = mixRgb(lightTint, [175, 212, 255], scene.cool * 0.48)
        else if (scene.neon > 0.25) lightTint = mixRgb(lightTint, scene.accent, scene.neon * 0.42)
        const lightTintL = lum(...lightTint)
        lightTint = mixRgb(lightTint, [lightTintL, lightTintL, lightTintL], scene.mono)

        const darkL = Math.max(1, lum(...scene.dark))
        const hiL = Math.max(1, lum(...scene.light))
        const shadowTint = [0, 1, 2].map(n => clamp((scene.dark[n] / darkL - 1) * 18, -10, 12) * monoScale * (1 - scene.night * 0.25))
        const highTint = [0, 1, 2].map(n => clamp((scene.light[n] / hiL - 1) * 20, -12, 16) * monoScale)

        let haloRgb = [16, 7, 3]
        if (scene.mono > 0.65) haloRgb = [9, 9, 9]
        else if (scene.neon > 0.35) haloRgb = scaleRgb(scene.accent, 0.085)
        else if (scene.cool > scene.golden) haloRgb = [5, 10, 18]
        else haloRgb = mixRgb([14, 9, 6], [22, 8, 3], scene.golden)

        const curvePower = mix(0.14, 0.34, scene.flat) * (1 - scene.night * 0.32)
        const curve = Array.from({ length: 256 }, (_, v) => {
            let t = v / 255
            const sCurve = t * t * (3 - 2 * t)
            t = t + (sCurve - t) * curvePower
            if (scene.highKey > 0.2) t = t - Math.max(0, t - 0.78) * scene.highKey * 0.14
            return clamp(t * 255, 0, 255)
        })

        const vibranceAmt = mix(0.2, 0.05, clamp(scene.p85Sat / 0.85)) * monoScale
        const bloomTightPow = mix(0.28, 0.44, scene.night * 0.6 + scene.neon * 0.45 + scene.highKey * 0.25)
        const bloomWidePow = mix(0.32, 0.56, scene.night * 0.55 + scene.neon * 0.5 + scene.golden * 0.2)
        const haloGlowPow = mix(0.14, 0.44, scene.outdoorSky * 0.65 + scene.lightFocus * 0.5) * (1 - scene.night * 0.45)
        const vigPow = mix(0.46, 0.26, scene.night * 0.75)

        const glowX = sunNormX * W
        const glowY = sunNormY * H
        const invGlowRad = 1 / (H * 0.62)

        return context => {
            const img = context.getImageData(0, 0, W, H)
            const d = img.data
            for (let y = 0; y < H; y++) {
                const fy = (y / (H - 1)) * (h - 1)
                const iy = Math.min(h - 2, fy | 0)
                const ty = fy - iy
                const dy = y / (H * 0.5) - 1
                const rowA = iy * w
                const rowB = rowA + w
                for (let x = 0; x < W; x++) {
                    const o = (y * W + x) * 4
                    if (!d[o + 3]) continue

                    const fx = (x / (W - 1)) * (w - 1)
                    const ix = Math.min(w - 2, fx | 0)
                    const tx = fx - ix
                    const w00 = (1 - tx) * (1 - ty)
                    const w10 = tx * (1 - ty)
                    const w01 = (1 - tx) * ty
                    const w11 = tx * ty

                    const i00 = rowA + ix
                    const i10 = i00 + 1
                    const i01 = rowB + ix
                    const i11 = i01 + 1
                    const a = i00 * 4
                    const b = i01 * 4

                    const r0 = d[o], g0 = d[o + 1], b0 = d[o + 2]
                    const l = lum(r0, g0, b0)
                    const t = l / 255

                    const maxC = r0 > g0 ? (r0 > b0 ? r0 : b0) : (g0 > b0 ? g0 : b0)
                    const minC = r0 < g0 ? (r0 < b0 ? r0 : b0) : (g0 < b0 ? g0 : b0)
                    const sat = maxC > 1 ? (maxC - minC) / maxC : 0
                    const skin = r0 > g0 && g0 > b0 && r0 - b0 > 14
                        ? clamp(1 - Math.abs((g0 - b0) / Math.max(1, r0 - b0) - 0.45) * 2.1) *
                          clamp((l - 52) / 58) * clamp((236 - l) / 54)
                        : 0
                    const satMul = 1 + vibranceAmt * (1 - sat * 0.72) * (1 - skin * 0.68)

                    const ray = rayStrength > 0.04
                        ? (rays[i00] * w00 + rays[i10] * w10 + rays[i01] * w01 + rays[i11] * w11) * rayStrength
                        : 0
                    const far = Math.hypot(x - glowX, y - glowY) * invGlowRad
                    const radialHalo = far < 1 ? (1 - far) * (1 - far) * haloGlowPow : 0
                    const atmoLight = clamp((ray * 0.56 + radialHalo) * clamp(scene.exposure + 0.25, 0.35, 1), 0, 0.65)

                    const dx = x / (W * 0.5) - 1
                    const edge = clamp(dx * dx * 0.54 + dy * dy * 0.48 - 0.24)
                    const shadowW = (1 - t) * (1 - t)
                    const highW = t * t

                    for (let n = 0; n < 3; n++) {
                        const orig = d[o + n]
                        let c = curve[Math.round(clamp(l + (orig - l) * satMul, 0, 255))]
                        c += shadowTint[n] * shadowW + highTint[n] * highW

                        const bt = (bloomTight[a + n] * w00 + bloomTight[a + 4 + n] * w10 + bloomTight[b + n] * w01 + bloomTight[b + 4 + n] * w11) / 255
                        const bw = (bloomWide[a + n] * w00 + bloomWide[a + 4 + n] * w10 + bloomWide[b + n] * w01 + bloomWide[b + 4 + n] * w11) / 255
                        const softGlow = clamp(bt * bloomTightPow + bw * bloomWidePow, 0, 0.85)

                        c = 255 - (255 - c) * (1 - softGlow)
                        c += bw * haloRgb[n]
                        c += (255 - c) * atmoLight * (lightTint[n] / 255)
                        c = c * (1 - edge * vigPow) + scene.dark[n] * edge * 0.14
                        d[o + n] = clamp(orig + (c - orig) * BG_SHADER, 0, 255)
                    }
                }
            }
            context.putImageData(img, 0, 0)
        }
    }

    function musicBackgroundShader(canvas, scene, tracks) {
        const hero = tracks.find(t => t.art) || tracks[0]
        const hp = hero.palette

        const w = 135
        const h = 240
        const small = createCanvas(w, h)
        const s = small.getContext('2d')
        s.imageSmoothingQuality = 'high'
        s.drawImage(canvas, 0, 0, w, h)
        const src = s.getImageData(0, 0, w, h).data

        const count = w * h
        const bloom = new Uint8ClampedArray(count * 4)
        const thresh = mix(118, 165, hp.brightness)
        const invR = 1 / Math.max(24, 255 - thresh)
        for (let i = 0; i < count; i++) {
            const o = i * 4
            const m = clamp((lum(src[o], src[o + 1], src[o + 2]) - thresh) * invR)
            bloom[o] = src[o] * m
            bloom[o + 1] = src[o + 1] * m
            bloom[o + 2] = src[o + 2] * m
            bloom[o + 3] = 255
        }
        boxBlur(bloom, w, h, 8, 3)

        const haloRgb = hp.mono > 0.65 ? [10, 10, 11] : scaleRgb(mixRgb(hp.accent, hp.bright, 0.35), 0.085)
        const veilCol = hp.mono > 0.65 ? [225, 228, 236] : mixRgb(hp.accent, hp.bright, 0.5)
        const deepTint = scaleRgb(hp.deep, 0.42)

        const curve = Array.from({ length: 256 }, (_, v) => {
            const t = v / 255
            const sCurve = t * t * (3 - 2 * t)
            return clamp((t + (sCurve - t) * 0.24) * 255, 0, 255)
        })

        const keyX = scene.lightX * W
        const keyY = Math.min(0.32, scene.lightY) * H
        const invDome = 1 / (H * 0.72)

        return context => {
            const img = context.getImageData(0, 0, W, H)
            const d = img.data
            for (let y = 0; y < H; y++) {
                const fy = (y / (H - 1)) * (h - 1)
                const iy = Math.min(h - 2, fy | 0)
                const ty = fy - iy
                const ny = y / H
                const dy = y / (H * 0.5) - 1
                for (let x = 0; x < W; x++) {
                    const o = (y * W + x) * 4
                    if (!d[o + 3]) continue

                    const fx = (x / (W - 1)) * (w - 1)
                    const ix = Math.min(w - 2, fx | 0)
                    const tx = fx - ix
                    const w00 = (1 - tx) * (1 - ty)
                    const w10 = tx * (1 - ty)
                    const w01 = (1 - tx) * ty
                    const w11 = tx * ty
                    const a = (iy * w + ix) * 4
                    const b = a + w * 4

                    const nx = x / W
                    const dx = x / (W * 0.5) - 1

                    const far = Math.hypot(x - keyX, y - keyY) * invDome
                    const dome = far < 1 ? (1 - far) * (1 - far) * 0.28 : 0
                    const veilWave = Math.sin((nx * 2.4 + ny * 1.15) * Math.PI) * 0.5 + 0.5
                    const veil = veilWave * veilWave * (1 - ny * 0.68) * 0.12
                    const stageLight = clamp(dome + veil, 0, 0.42) * mix(0.85, 0.5, hp.brightness)

                    const edge = clamp(dx * dx * 0.5 + dy * dy * 0.46 - 0.18)
                    const l = lum(d[o], d[o + 1], d[o + 2])
                    const satBoost = hp.mono > 0.65 ? 1.0 : mix(1.12, 1.04, hp.vibrancy)

                    for (let n = 0; n < 3; n++) {
                        const orig = d[o + n]
                        let c = curve[Math.round(clamp(l + (orig - l) * satBoost, 0, 255))]
                        const soft = (bloom[a + n] * w00 + bloom[a + 4 + n] * w10 + bloom[b + n] * w01 + bloom[b + 4 + n] * w11) / 255
                        c = 255 - (255 - c) * (1 - soft * 0.42)
                        c += soft * haloRgb[n]
                        c += (255 - c) * stageLight * (veilCol[n] / 255)
                        c = c * (1 - edge * 0.3) + deepTint[n] * edge * 0.3
                        d[o + n] = clamp(orig + (c - orig) * BG_SHADER, 0, 255)
                    }
                }
            }
            context.putImageData(img, 0, 0)
        }
    }

    function finish(canvas, scene, isMusicBg, heroPalette) {
        const ctx = canvas.getContext('2d')
        const img = ctx.getImageData(0, 0, W, H)
        const d = img.data
        const src = new Uint8ClampedArray(d)

        const w = 135
        const h = 240
        const small = createCanvas(w, h)
        const s = small.getContext('2d')
        s.imageSmoothingQuality = 'high'
        s.drawImage(canvas, 0, 0, w, h)
        const base = s.getImageData(0, 0, w, h).data

        const thresh = isMusicBg ? 158 : mix(148, 184, clamp(scene.exposure))
        const invSpan = 1 / Math.max(30, 255 - thresh)
        for (let i = 0; i < base.length; i += 4) {
            const k = Math.pow(clamp((lum(base[i], base[i + 1], base[i + 2]) - thresh) * invSpan), 1.45)
            base[i] *= k; base[i + 1] *= k; base[i + 2] *= k
        }
        const tight = new Uint8ClampedArray(base)
        const wide = new Uint8ClampedArray(base)
        boxBlur(tight, w, h, 2, 2)
        boxBlur(wide, w, h, 8, 3)

        let halo = [8, 3, 1.5]
        if (scene.mono > 0.65) halo = [5, 5, 5]
        else if (isMusicBg) halo = scaleRgb(heroPalette.accent, 0.032)
        else if (scene.neon > 0.35) halo = scaleRgb(scene.accent, 0.035)
        else if (scene.cool > scene.golden) halo = [2, 5, 9]
        else halo = mixRgb([7, 4, 2], [11, 4, 1.5], scene.golden)

        const tightPow = isMusicBg ? 0.28 : mix(0.24, 0.34, scene.night * 0.6 + scene.neon * 0.4)
        const widePow = isMusicBg ? 0.4 : mix(0.32, 0.48, scene.night * 0.55 + scene.golden * 0.25 + scene.neon * 0.35)
        const grainBase = GRAIN * (isMusicBg ? 0.92 : mix(1.05, 0.72, clamp(scene.exposure)))

        for (let y = 0; y < H; y++) {
            const fy = (y / (H - 1)) * (h - 1)
            const iy = Math.min(h - 2, fy | 0)
            const ty = fy - iy
            const ny = y / (H * 0.5) - 1
            for (let x = 0; x < W; x++) {
                const o = (y * W + x) * 4
                const fx = (x / (W - 1)) * (w - 1)
                const ix = Math.min(w - 2, fx | 0)
                const tx = fx - ix
                const a = (iy * w + ix) * 4
                const b = a + w * 4
                const w00 = (1 - tx) * (1 - ty)
                const w10 = tx * (1 - ty)
                const w01 = (1 - tx) * ty
                const w11 = tx * ty

                const nx = x / (W * 0.5) - 1
                const sh = Math.max(0, nx * nx + ny * ny - 0.28) * 1.55
                const xr = Math.min(W - 1, Math.max(0, Math.round(x + nx * sh)))
                const yr = Math.min(H - 1, Math.max(0, Math.round(y + ny * sh)))
                const xb = Math.min(W - 1, Math.max(0, Math.round(x - nx * sh)))
                const yb = Math.min(H - 1, Math.max(0, Math.round(y - ny * sh)))
                const ir = (yr * W + xr) * 4
                const ib = (yb * W + xb) * 4

                const t = lum(src[o], src[o + 1], src[o + 2]) / 255
                const amp = grainBase * (0.48 + 2.0 * t * (1 - t))
                const grain = (hash(x, y) - 0.5 + (hash(x >> 1, y >> 1) - 0.5) * 0.75) * amp

                for (let n = 0; n < 3; n++) {
                    let c = src[(n === 0 ? ir : n === 1 ? o : ib) + n]
                    const gt = tight[a + n] * w00 + tight[a + 4 + n] * w10 + tight[b + n] * w01 + tight[b + 4 + n] * w11
                    const gw = wide[a + n] * w00 + wide[a + 4 + n] * w10 + wide[b + n] * w01 + wide[b + 4 + n] * w11
                    const glow = clamp((gt * tightPow + gw * widePow) / 255, 0, 0.78)
                    c = 255 - (255 - c) * (1 - glow)
                    c += (gw / 255) * halo[n]
                    d[o + n] = clamp(c + grain, 0, 255)
                }
            }
        }
        ctx.putImageData(img, 0, 0)
    }

    function buildFilmGrainFrames(count = 4) {
        const gw = Math.round(W / 2)
        const gh = Math.round(H / 2)
        return Array.from({ length: count }, (_, f) => {
            const c = createCanvas(gw, gh)
            const x = c.getContext('2d')
            const img = x.createImageData(gw, gh)
            const d = img.data
            const seedX = (f + 1) * 197
            const seedY = (f + 1) * 353
            for (let y = 0; y < gh; y++) {
                for (let x0 = 0; x0 < gw; x0++) {
                    const n = (hash(x0 + seedX, y + seedY) - 0.5) * 0.7 + (hash((x0 >> 1) + seedX, (y >> 1) + seedY) - 0.5) * 0.55
                    const v = clamp(128 + n * 86, 0, 255)
                    const o = (y * gw + x0) * 4
                    d[o] = v
                    d[o + 1] = v
                    d[o + 2] = v
                    d[o + 3] = 255
                }
            }
            x.putImageData(img, 0, 0)
            return c
        })
    }

    function bakeCardBundle(quad, slotIdx, tex, P, track, scene, backdrop, cardTrans, isMusicBg) {
        const pts = outline(quad)
        const xs = pts.map(p => p[0])
        const ys = pts.map(p => p[1])
        const minX = Math.min(...xs)
        const maxX = Math.max(...xs)
        const minY = Math.min(...ys)
        const maxY = Math.max(...ys)
        const bb = quadBounds(quad)

        const PAD = Math.round(26 * SC) + 6
        const bx = Math.floor(minX) - PAD
        const by = Math.floor(minY) - PAD
        const bw = Math.ceil(maxX) - bx + PAD
        const bh = Math.ceil(maxY) - by + PAD

        const spriteCanvas = createCanvas(bw, bh)
        const sCtx = spriteCanvas.getContext('2d')
        sCtx.imageSmoothingEnabled = true
        sCtx.imageSmoothingQuality = 'high'
        sCtx.save()
        sCtx.translate(-bx, -by)
        wall(sCtx, quad, P, scene, track.palette, isMusicBg, backdrop)
        sCtx.restore()

        const spriteImg = sCtx.getImageData(0, 0, bw, bh)
        const shade = material(quad, P, scene, backdrop, track.palette, cardTrans, isMusicBg)
        warpToSprite(spriteImg, bx, by, bw, bh, tex, quad, shade)
        sCtx.putImageData(spriteImg, 0, 0)

        const SPAD = Math.round(165 * SC)
        const sx0 = Math.floor(minX) - SPAD
        const sy0 = Math.floor(minY) - SPAD
        const sw = Math.ceil(maxX) - sx0 + SPAD
        const sh = Math.ceil(maxY) - sy0 + SPAD
        const shadowCanvas = createCanvas(sw, sh)
        const shCtx = shadowCanvas.getContext('2d')
        shCtx.save()
        shCtx.translate(-sx0, -sy0)
        shadowPath(shCtx, quad, scene, track.palette, isMusicBg, backdrop)
        shCtx.restore()

        const m = squareToQuad(quad)
        const leftTimeM = localAffine(m, 44, 762)
        const rightTimeM = localAffine(m, TW - 44, 762)
        const eqM = localAffine(m, TW / 2 - 84, 748)

        const profiles = [
            { depth: 0.86, wY1: 1.18, wY2: 2.31, wX: 0.82, wR: 0.94, ph: 0.25, ampY: 10.5, ampX: 4.5, ampR: 0.017, enterDir: -1 },
            { depth: 0.92, wY1: 1.04, wY2: 2.09, wX: 0.74, wR: 0.88, ph: 1.92, ampY: 11.5, ampX: 5.0, ampR: 0.019, enterDir: 1 },
            { depth: 1.14, wY1: 1.26, wY2: 2.47, wX: 0.91, wR: 1.03, ph: 3.65, ampY: 13.0, ampX: 5.8, ampR: 0.021, enterDir: -1 },
            { depth: 1.18, wY1: 1.11, wY2: 2.19, wX: 0.85, wR: 0.96, ph: 5.18, ampY: 13.5, ampX: 5.6, ampR: 0.020, enterDir: 1 }
        ]

        return {
            quad,
            slotIdx,
            track,
            outlinePts: pts,
            homography: m,
            leftTimeM,
            rightTimeM,
            eqM,
            cx: bb.cx,
            cy: bb.cy,
            radius: bb.r,
            minX, maxX, minY, maxY,
            bx, by, bw, bh,
            spriteCanvas,
            sx0, sy0, sw, sh,
            shadowCanvas,
            motion: profiles[slotIdx % profiles.length]
        }
    }

    function drawLiveCardDetails(ctx, card, tSec, energy, isHeroAudio, scene, tiltNorm) {
        const { homography: m, track, outlinePts, minX, maxX, minY, maxY } = card
        const { total, baseElapsed } = track.timing
        const curSec = Math.min(total - 1, baseElapsed + tSec)
        const prog = clamp(curSec / total, 0.03, 0.985)

        const barX = 44
        const barY = 716
        const barW = TW - 88
        const barH = 12
        const r = barH / 2
        const fillW = Math.max(barH, barW * prog)

        const barPts = []
        for (let k = 0; k <= 5; k++) {
            const a = Math.PI * 0.5 + (k / 5) * Math.PI
            barPts.push(projectUV(m, (barX + r + Math.cos(a) * r) / TW, (barY + r + Math.sin(a) * r) / TH))
        }
        for (let k = 0; k <= 5; k++) {
            const a = -Math.PI * 0.5 + (k / 5) * Math.PI
            barPts.push(projectUV(m, (barX + fillW - r + Math.cos(a) * r) / TW, (barY + r + Math.sin(a) * r) / TH))
        }

        ctx.save()
        ctx.fillStyle = white(0.86 + energy * 0.12)
        ctx.beginPath()
        trace(ctx, barPts)
        ctx.fill()

        const [tipX, tipY] = projectUV(m, (barX + fillW - r) / TW, (barY + r) / TH)
        const glowR = (10 + energy * 8) * SC
        ctx.globalCompositeOperation = 'screen'
        const tipGrad = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, glowR)
        tipGrad.addColorStop(0, white(0.45 + energy * 0.35))
        tipGrad.addColorStop(0.45, rgba(track.palette.bright, 0.22 + energy * 0.22))
        tipGrad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = tipGrad
        ctx.beginPath()
        ctx.arc(tipX, tipY, glowR, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()

        const elapsedStr = fmt(Math.floor(curSec))
        const remainStr = `-${fmt(Math.max(0, total - Math.floor(curSec)))}`

        ctx.save()
        ctx.transform(...card.leftTimeM)
        ctx.font = `23px ${STACK(REG)}`
        ctx.fillStyle = white(0.68)
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        ctx.fillText(elapsedStr, 0, 0)
        ctx.restore()

        ctx.save()
        ctx.transform(...card.rightTimeM)
        ctx.font = `23px ${STACK(REG)}`
        ctx.fillStyle = white(0.68)
        ctx.textAlign = 'right'
        ctx.textBaseline = 'alphabetic'
        ctx.fillText(remainStr, 0, 0)
        ctx.restore()

        if (isHeroAudio) {
            ctx.save()
            ctx.transform(...card.eqM)
            ctx.fillStyle = rgba(mixRgb([255, 255, 255], track.palette.bright, 0.35), 0.78)
            for (let b = 0; b < 3; b++) {
                const wave = 0.5 + 0.5 * Math.sin(tSec * (6.2 + b * 2.1) + b * 1.45)
                const bh = 6 + (wave * 0.55 + energy * 0.65) * 14
                roundRect(ctx, b * 6, -bh, 3.6, bh, 1.8)
                ctx.fill()
            }
            ctx.restore()
        }

        ctx.save()
        ctx.beginPath()
        trace(ctx, outlinePts)
        ctx.clip()

        const diag = Math.hypot(maxX - minX, maxY - minY)
        const sweepCycle = ((tSec * 0.24 + card.slotIdx * 0.29) % 1.65) - 0.32
        const sweepShift = (sweepCycle + tiltNorm * 0.14) * diag
        const ang = Math.atan2(scene.ly, scene.lx) + Math.PI * 0.35
        const ux = Math.cos(ang)
        const uy = Math.sin(ang)
        const cx = (minX + maxX) * 0.5
        const cy = (minY + maxY) * 0.5
        const sx1 = cx + ux * (sweepShift - diag * 0.32)
        const sy1 = cy + uy * (sweepShift - diag * 0.32)
        const sx2 = cx + ux * (sweepShift + diag * 0.32)
        const sy2 = cy + uy * (sweepShift + diag * 0.32)

        const sheenCol = mixRgb([255, 255, 255], scene.light, 0.35)
        const sheen = ctx.createLinearGradient(sx1, sy1, sx2, sy2)
        sheen.addColorStop(0, 'rgba(255,255,255,0)')
        sheen.addColorStop(0.36, rgba(sheenCol, 0.04))
        sheen.addColorStop(0.49, rgba(sheenCol, 0.16 + energy * 0.06))
        sheen.addColorStop(0.52, rgba([255, 255, 255], 0.24 + energy * 0.08))
        sheen.addColorStop(0.56, rgba(track.palette.bright, 0.11))
        sheen.addColorStop(0.72, 'rgba(255,255,255,0)')
        sheen.addColorStop(1, 'rgba(255,255,255,0)')

        ctx.globalCompositeOperation = 'screen'
        ctx.fillStyle = sheen
        ctx.fillRect(minX - 10, minY - 10, maxX - minX + 20, maxY - minY + 20)

        if (energy > 0.03) {
            const innerGlow = ctx.createRadialGradient(cx, cy - (maxY - minY) * 0.14, 10, cx, cy, diag * 0.56)
            const a = energy * (isHeroAudio ? 0.16 : 0.11)
            innerGlow.addColorStop(0, rgba(track.palette.accent, a))
            innerGlow.addColorStop(0.6, rgba(track.palette.dominant, a * 0.35))
            innerGlow.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = innerGlow
            ctx.fillRect(minX - 10, minY - 10, maxX - minX + 20, maxY - minY + 20)
        }
        ctx.restore()

        ctx.save()
        ctx.globalCompositeOperation = 'screen'
        const rimGrad = ctx.createLinearGradient(minX, minY, maxX, maxY)
        const edgeCol = scene.mono > 0.65 ? [220, 224, 232] : mixRgb(track.palette.bright, track.palette.accent, 0.45)
        const rimAlpha = (isHeroAudio ? 0.22 : 0.15) + energy * (isHeroAudio ? 0.38 : 0.24)
        rimGrad.addColorStop(0, rgba([255, 255, 255], rimAlpha * 1.1))
        rimGrad.addColorStop(0.45, rgba(edgeCol, rimAlpha * 0.72))
        rimGrad.addColorStop(1, rgba(edgeCol, rimAlpha * 0.25))
        ctx.strokeStyle = rimGrad
        ctx.lineWidth = (isHeroAudio ? 2.0 : 1.5) * SC
        ctx.beginPath()
        trace(ctx, outlinePts)
        ctx.stroke()
        ctx.restore()
    }

    function createDepthParticles(scene, tracks) {
        const count = 20
        return Array.from({ length: count }, (_, i) => {
            const pal = tracks[i % tracks.length].palette
            const col = i % 3 === 0 ? scene.light : mixRgb(pal.bright, scene.light, 0.45)
            const monoCol = (() => {
                const l = lum(...col)
                return mixRgb(col, [l, l, l], scene.mono * 0.85)
            })()
            return {
                x0: hash(i * 17 + 3, 41) * W,
                y0: hash(i * 29 + 7, 83) * H,
                r: (1.8 + hash(i * 13 + 5, 19) * 4.4) * SC,
                vy: (12 + hash(i * 37 + 11, 61) * 22) * SC,
                sway: (10 + hash(i * 43 + 2, 97) * 20) * SC,
                freq: 0.45 + hash(i * 53 + 9, 23) * 0.85,
                phase: hash(i * 67 + 1, 73) * Math.PI * 2,
                baseAlpha: 0.08 + hash(i * 71 + 4, 31) * 0.14,
                front: i >= count - 5,
                col: monoCol
            }
        })
    }

    function drawParticles(ctx, particles, tSec, energy, frontPass) {
        ctx.save()
        ctx.globalCompositeOperation = 'screen'
        for (const p of particles) {
            if (p.front !== frontPass) continue
            const y = ((p.y0 - tSec * p.vy) % (H + 40) + (H + 40)) % (H + 40) - 20
            const x = p.x0 + Math.sin(tSec * p.freq + p.phase) * p.sway
            const twinkle = 0.6 + 0.4 * Math.sin(tSec * (p.freq * 2.1) + p.phase)
            const a = p.baseAlpha * twinkle * (1 + energy * 0.65)
            const r = p.r * (1 + energy * 0.25)
            const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6)
            g.addColorStop(0, rgba(p.col, a))
            g.addColorStop(0.45, rgba(p.col, a * 0.32))
            g.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.fillStyle = g
            ctx.beginPath()
            ctx.arc(x, y, r * 2.6, 0, Math.PI * 2)
            ctx.fill()
        }
        ctx.restore()
    }

    async function extractAudioEnvelope(ffmpegBin, audioPath, duration, totalFrames) {
        const fallback = new Float32Array(totalFrames)
        for (let i = 0; i < totalFrames; i++) {
            const t = i / VIDEO_FPS
            fallback[i] = 0.22 + 0.2 * (0.5 + 0.5 * Math.sin(t * 2.6)) + 0.12 * (0.5 + 0.5 * Math.sin(t * 5.2 + 0.8))
        }
        if (!audioPath) return fallback

        try {
            const sampleRate = 4000
            const pcm = await new Promise((resolve, reject) => {
                const chunks = []
                const proc = spawn(ffmpegBin, [
                    '-hide_banner', '-loglevel', 'error',
                    '-i', audioPath,
                    '-t', String(duration),
                    '-ac', '1',
                    '-ar', String(sampleRate),
                    '-f', 's16le',
                    'pipe:1'
                ], { stdio: ['ignore', 'pipe', 'ignore'] })
                proc.stdout.on('data', d => chunks.push(d))
                proc.on('error', reject)
                proc.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`pcm ${code}`)))
            })

            const totalSamples = Math.floor(pcm.length / 2)
            if (totalSamples < totalFrames * 4) return fallback

            const samplesPerFrame = totalSamples / totalFrames
            const raw = new Float32Array(totalFrames)
            let peak = 1e-4

            for (let f = 0; f < totalFrames; f++) {
                const s0 = Math.floor(f * samplesPerFrame)
                const s1 = Math.min(totalSamples, Math.max(s0 + 1, Math.floor((f + 1) * samplesPerFrame)))
                let sumSq = 0
                for (let s = s0; s < s1; s++) {
                    const v = pcm.readInt16LE(s * 2) / 32768
                    sumSq += v * v
                }
                const rms = Math.sqrt(sumSq / (s1 - s0))
                raw[f] = rms
                if (rms > peak) peak = rms
            }

            const env = new Float32Array(totalFrames)
            let cur = 0
            for (let f = 0; f < totalFrames; f++) {
                const norm = clamp(Math.pow(raw[f] / peak, 1.35), 0, 1)
                const coef = norm > cur ? 0.42 : 0.15
                cur += (norm - cur) * coef
                env[f] = cur
            }
            return env
        } catch {
            return fallback
        }
    }

    async function renderStatic({ queries, photo }) {
        setDims(STATIC_W, STATIC_H)
        await loadFonts()
        const tracks = await Promise.all(queries.map(lookup))
        tracks.forEach((t, i) => {
            t.palette = analyzeArtwork(t.art)
            t.timing = trackTiming(t, i)
        })

        let bg = null
        let cut = null
        let person = null
        if (photo) {
            const img = await loadImage(photo).catch(() => { throw new PosterError('La foto no es válida.') })
            if (!img.width || !img.height || img.width * img.height > 25000000) throw new PosterError('Las dimensiones de la imagen no son válidas.')
            if (hasAlpha(img)) person = img
            else {
                bg = img
                cut = await cutOut(photo)
            }
        }

        const sx = W / REF_W
        const sy = H / REF_H
        const slots = bg && !cut ? SLOTS_CLEAR : cut || person ? SLOTS_CUT : SLOTS
        const order = ORDER[tracks.length]
        const quads = order.map(i => slots[i].map(([x, y]) => [x * sx, y * sy]))
        const isMusicBg = !bg

        const canvas = createCanvas(W, H)
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        if (bg) drawCover(ctx, bg, 0, 0, W, H)
        else renderMusicBackground(ctx, tracks, quads)

        const scene = readScene(canvas, Boolean(bg))
        const applyBgShader = bg ? photoBackgroundShader(canvas, scene) : musicBackgroundShader(canvas, scene, tracks)
        applyBgShader(ctx)

        const shaded = createCanvas(W, H)
        shaded.getContext('2d').drawImage(canvas, 0, 0)
        refreshSceneEnv(scene, shaded)
        const backdrop = blurMap(shaded, 135, 240, 5)

        const cardTrans = getCardTrans(scene, isMusicBg)
        const texs = quads.map((q, i) => cardTexture(tracks[i], order[i], cardTrans, false))
        const colors = texs.map((tex, i) => mixRgb(avgColor(tex), tracks[i].palette.accent, 0.45))
        const poses = quads.map(pose)

        drawCardSpill(ctx, quads, tracks, scene, isMusicBg)
        quads.forEach((q, i) => shadowPath(ctx, q, scene, tracks[i].palette, isMusicBg, backdrop))
        quads.forEach((q, i) => wall(ctx, q, poses[i], scene, tracks[i].palette, isMusicBg, backdrop))

        const frame = ctx.getImageData(0, 0, W, H)
        quads.forEach((q, i) => warp(frame, texs[i], q, material(q, poses[i], scene, backdrop, tracks[i].palette, cardTrans, isMusicBg)))
        ctx.putImageData(frame, 0, 0)

        const heroPalette = (tracks.find(t => t.art) || tracks[0]).palette

        if ((bg && cut) || person) {
            const layer = createCanvas(W, H)
            const pen = layer.getContext('2d')
            pen.imageSmoothingQuality = 'high'
            if (person) {
                const k = Math.min((H * 0.62) / person.height, (W * 0.62) / person.width)
                pen.drawImage(person, (W - person.width * k) / 2, H - person.height * k, person.width * k, person.height * k)
                harmonizeSubject(pen, layer, scene, heroPalette)
            } else {
                pen.drawImage(shaded, 0, 0)
                const k = Math.max(W / bg.width, H / bg.height)
                pen.globalCompositeOperation = 'destination-in'
                pen.drawImage(cut, (W - bg.width * k) / 2, (H - bg.height * k) / 2, bg.width * k, bg.height * k)
            }
            try {
                rimLight(pen, layer, glowOf(quads, colors), scene, isMusicBg, false)
            } catch (e) {
                console.error('[postermusic] rim light omitido:', e.message)
            }
            personShadow(ctx, layer, quads, scene)
            ctx.drawImage(layer, 0, 0)
        }

        try {
            finish(canvas, scene, isMusicBg, heroPalette)
        } catch (e) {
            console.error('[postermusic] acabado omitido:', e.message)
        }

        return { buffer: await canvas.encode('jpeg', 94), tracks }
    }

    async function renderVideo({ queries, photo, duration, audioIdx }) {
        setDims(VIDEO_W, VIDEO_H)
        const ffmpegBin = await resolveFfmpeg()
        await loadFonts()

        const tracks = await Promise.all(queries.map(lookup))
        tracks.forEach((t, i) => {
            t.palette = analyzeArtwork(t.art)
            t.timing = trackTiming(t, i)
        })

        let bg = null
        let cut = null
        let person = null
        if (photo) {
            const img = await loadImage(photo).catch(() => { throw new PosterError('La foto no es válida.') })
            if (!img.width || !img.height || img.width * img.height > 25000000) throw new PosterError('Las dimensiones de la imagen no son válidas.')
            if (hasAlpha(img)) person = img
            else {
                bg = img
                cut = await cutOut(photo)
            }
        }

        const sx = W / REF_W
        const sy = H / REF_H
        const slots = bg && !cut ? SLOTS_CLEAR : cut || person ? SLOTS_CUT : SLOTS
        const order = ORDER[tracks.length]
        const quads = order.map(i => slots[i].map(([x, y]) => [x * sx, y * sy]))
        const isMusicBg = !bg

        const bgCanvas = createCanvas(W, H)
        const bgCtx = bgCanvas.getContext('2d')
        bgCtx.imageSmoothingEnabled = true
        bgCtx.imageSmoothingQuality = 'high'
        if (bg) drawCover(bgCtx, bg, 0, 0, W, H)
        else renderMusicBackground(bgCtx, tracks, quads)

        const scene = readScene(bgCanvas, Boolean(bg))
        const applyBgShader = bg ? photoBackgroundShader(bgCanvas, scene) : musicBackgroundShader(bgCanvas, scene, tracks)
        applyBgShader(bgCtx)

        refreshSceneEnv(scene, bgCanvas)
        const backdrop = blurMap(bgCanvas, 135, 240, 5)
        const heroPalette = (tracks.find(t => t.art) || tracks[0]).palette

        const cardTrans = getCardTrans(scene, isMusicBg)
        const texs = quads.map((q, i) => cardTexture(tracks[i], order[i], cardTrans, true))
        const colors = texs.map((tex, i) => mixRgb(avgColor(tex), tracks[i].palette.accent, 0.45))
        const poses = quads.map(pose)
        const cards = quads.map((q, i) => bakeCardBundle(q, order[i], texs[i], poses[i], tracks[i], scene, backdrop, cardTrans, isMusicBg))

        let subjectCanvas = null
        let subjectRimPulse = null
        let subjectShadowMask = null
        if ((bg && cut) || person) {
            subjectCanvas = createCanvas(W, H)
            const pen = subjectCanvas.getContext('2d')
            pen.imageSmoothingQuality = 'high'
            if (person) {
                const k = Math.min((H * 0.62) / person.height, (W * 0.62) / person.width)
                pen.drawImage(person, (W - person.width * k) / 2, H - person.height * k, person.width * k, person.height * k)
                harmonizeSubject(pen, subjectCanvas, scene, heroPalette)
            } else {
                pen.drawImage(bgCanvas, 0, 0)
                const k = Math.max(W / bg.width, H / bg.height)
                pen.globalCompositeOperation = 'destination-in'
                pen.drawImage(cut, (W - bg.width * k) / 2, (H - bg.height * k) / 2, bg.width * k, bg.height * k)
            }
            try {
                subjectRimPulse = rimLight(pen, subjectCanvas, glowOf(quads, colors), scene, isMusicBg, true)
            } catch (e) {
                console.error('[postermusic] rim light omitido:', e.message)
            }
            subjectShadowMask = buildPersonShadowMask(subjectCanvas, scene)
        }

        const chosenIdx = audioIdx >= 0 && audioIdx < tracks.length && tracks[audioIdx].previewUrl
            ? audioIdx
            : tracks.findIndex(t => Boolean(t.previewUrl))
        const activeAudioIdx = chosenIdx >= 0 ? chosenIdx : 0
        const audioTrack = chosenIdx >= 0 ? tracks[chosenIdx] : null

        const tmpDir = path.join(os.tmpdir(), `postermusic-${crypto.randomUUID()}`)
        await fs.mkdir(tmpDir, { recursive: true })
        const audioPath = path.join(tmpDir, 'preview.m4a')
        const outPath = path.join(tmpDir, 'out.mp4')
        let hasAudio = false

        try {
            if (audioTrack?.previewUrl) {
                try {
                    const audioBuf = await grab(audioTrack.previewUrl, 15000)
                    if (audioBuf.length > 4096) {
                        await fs.writeFile(audioPath, audioBuf)
                        hasAudio = true
                    }
                } catch {}
            }

            const totalFrames = Math.round(duration * VIDEO_FPS)
            const energyEnv = await extractAudioEnvelope(ffmpegBin, hasAudio ? audioPath : null, duration, totalFrames)

            const grainFrames = buildFilmGrainFrames(4)
            const particles = createDepthParticles(scene, tracks)
            const frameCanvas = createCanvas(W, H)
            const ctx = frameCanvas.getContext('2d')
            ctx.imageSmoothingEnabled = true
            ctx.imageSmoothingQuality = 'high'

            const vigCanvas = createCanvas(W, H)
            const vCtx = vigCanvas.getContext('2d')
            const vig = vCtx.createRadialGradient(W * 0.5, H * 0.46, W * 0.34, W * 0.5, H * 0.5, H * 0.68)
            vig.addColorStop(0, 'rgba(0,0,0,0)')
            vig.addColorStop(0.75, rgba(scaleRgb(scene.dark, 0.35), 0.14))
            vig.addColorStop(1, rgba(scaleRgb(scene.dark, 0.2), 0.42))
            vCtx.fillStyle = vig
            vCtx.fillRect(0, 0, W, H)

            const ffArgs = [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-f', 'rawvideo',
                '-vcodec', 'rawvideo',
                '-pix_fmt', 'rgba',
                '-s', `${W}x${H}`,
                '-r', String(VIDEO_FPS),
                '-i', 'pipe:0'
            ]
            if (hasAudio) ffArgs.push('-i', audioPath)

            ffArgs.push(
                '-t', String(duration),
                '-c:v', 'libx264',
                '-preset', 'veryfast',
                '-crf', '20',
                '-pix_fmt', 'yuv420p',
                '-movflags', '+faststart'
            )

            if (hasAudio) {
                const fadeOutStart = Math.max(0, duration - 1.15).toFixed(2)
                ffArgs.push(
                    '-af', `afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutStart}:d=1.15`,
                    '-c:a', 'aac',
                    '-b:a', '128k',
                    '-ar', '44100',
                    '-ac', '2',
                    '-shortest'
                )
            } else {
                ffArgs.push('-an')
            }
            ffArgs.push(outPath)

            const ff = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] })
            let ffErr = ''
            ff.stderr.on('data', d => { ffErr += d.toString() })

            const ffDone = new Promise((resolve, reject) => {
                ff.on('error', err => {
                    if (err.code === 'ENOENT') reject(new PosterError('FFmpeg no está instalado en el servidor del bot. Instálalo para generar videos.'))
                    else reject(err)
                })
                ff.on('close', code => {
                    if (code === 0) resolve()
                    else reject(new Error(`FFmpeg falló (código ${code}): ${ffErr.trim() || 'error desconocido'}`))
                })
            })
            ff.stdin.on('error', () => {})

            const fadeInDur = 0.5
            const fadeOutDur = 0.55

            for (let f = 0; f < totalFrames; f++) {
                const tSec = f / VIDEO_FPS
                const energy = energyEnv[f]
                const progNorm = tSec / Math.max(1, duration)

                const introCam = 1 - easeOutQuint(clamp(tSec / 1.35))
                const camX = (Math.sin(tSec * 0.42) * 8.5 + Math.cos(tSec * 0.21) * 3.5) * SC
                const camY = (Math.cos(tSec * 0.36) * 6.5 + Math.sin(tSec * 0.19) * 2.5) * SC
                const camZoom = introCam * 0.038 + Math.sin(progNorm * Math.PI) * 0.022 + energy * 0.005

                ctx.clearRect(0, 0, W, H)
                ctx.save()
                const bgScale = 1.06 + camZoom * 0.65
                ctx.translate(W * 0.5 - camX * 0.45, H * 0.5 - camY * 0.45)
                ctx.scale(bgScale, bgScale)
                ctx.drawImage(bgCanvas, -W * 0.5, -H * 0.5, W, H)
                ctx.restore()

                const spillFactor = easeInOutSine(clamp(tSec / 0.85))
                if (spillFactor > 0.01) {
                    ctx.save()
                    ctx.globalAlpha = spillFactor
                    drawCardSpill(ctx, quads, tracks, scene, isMusicBg, energy)
                    ctx.restore()
                }

                drawParticles(ctx, particles, tSec, energy, false)

                const cardStates = cards.map((card, i) => {
                    const st = card.motion
                    const stagger = i * 0.12
                    const e = easeOutQuint(clamp((tSec - stagger) / 1.05))
                    const alpha = clamp((tSec - stagger) / 0.42)

                    const floatY = (Math.sin(tSec * st.wY1 + st.ph) * st.ampY + Math.sin(tSec * st.wY2 + st.ph * 1.4) * (st.ampY * 0.3)) * SC
                    const floatX = Math.cos(tSec * st.wX + st.ph * 0.7) * st.ampX * SC
                    const tilt = Math.sin(tSec * st.wR + st.ph) * st.ampR
                    const skewX = Math.cos(tSec * st.wR + st.ph) * 0.012
                    const breathe = 1 + Math.sin(tSec * 0.95 + st.ph) * 0.01 + energy * (i === activeAudioIdx ? 0.012 : 0.006)

                    const enterY = (1 - e) * 58 * SC
                    const enterX = (1 - e) * st.enterDir * 18 * SC
                    const enterRot = (1 - e) * st.enterDir * 0.048
                    const enterScale = mix(0.89, 1, e)

                    return {
                        card,
                        alpha,
                        dx: camX * st.depth + floatX + enterX,
                        dy: camY * st.depth + floatY + enterY,
                        rot: tilt + enterRot,
                        skewX,
                        scale: breathe * enterScale,
                        tiltNorm: tilt / st.ampR,
                        altitude: -floatY / (st.ampY * SC)
                    }
                })

                for (const s of cardStates) {
                    if (s.alpha <= 0.01) continue
                    const { card } = s
                    ctx.save()
                    ctx.globalAlpha = s.alpha * clamp(0.92 - s.altitude * 0.14, 0.68, 1)
                    ctx.translate(card.cx + s.dx * 1.08, card.cy + s.dy * 0.86 + (6 + s.altitude * 5) * SC)
                    ctx.rotate(s.rot * 0.75)
                    ctx.scale(s.scale, s.scale)
                    ctx.translate(-card.cx, -card.cy)
                    ctx.drawImage(card.shadowCanvas, card.sx0, card.sy0)
                    ctx.restore()
                }

                for (let i = 0; i < cardStates.length; i++) {
                    const s = cardStates[i]
                    if (s.alpha <= 0.01) continue
                    const { card } = s
                    ctx.save()
                    ctx.globalAlpha = s.alpha
                    ctx.translate(card.cx + s.dx, card.cy + s.dy)
                    ctx.rotate(s.rot)
                    ctx.transform(1, 0, s.skewX, 1, 0, 0)
                    ctx.scale(s.scale, s.scale)
                    ctx.translate(-card.cx, -card.cy)

                    ctx.drawImage(card.spriteCanvas, card.bx, card.by)
                    drawLiveCardDetails(ctx, card, tSec, energy, i === activeAudioIdx, scene, s.tiltNorm)
                    ctx.restore()
                }

                if (subjectCanvas) {
                    const subDx = camX * 1.42
                    const subDy = Math.max(0, camY * 0.55) + introCam * 14 * SC
                    const subScale = 1.028 + camZoom * 0.85

                    if (subjectShadowMask) {
                        ctx.save()
                        ctx.beginPath()
                        for (const s of cardStates) {
                            if (s.alpha <= 0.05) continue
                            const { card } = s
                            const cos = Math.cos(s.rot)
                            const sin = Math.sin(s.rot)
                            card.outlinePts.forEach(([px, py], j) => {
                                const rx = (px - card.cx) * s.scale
                                const ry = (py - card.cy) * s.scale
                                const sxp = rx + s.skewX * ry
                                const tx = card.cx + s.dx + sxp * cos - ry * sin
                                const ty = card.cy + s.dy + sxp * sin + ry * cos
                                if (j) ctx.lineTo(tx, ty)
                                else ctx.moveTo(tx, ty)
                            })
                            ctx.closePath()
                        }
                        ctx.clip()
                        ctx.translate(W * 0.5 + subDx, H + 8 * SC + subDy)
                        ctx.scale(subScale, subScale)
                        ctx.translate(-W * 0.5, -(H + 8 * SC))
                        ctx.globalAlpha = 0.72
                        ctx.drawImage(subjectShadowMask, -scene.lx * 34 * SC, -scene.ly * 34 * SC, W, H)
                        ctx.globalAlpha = 0.48
                        ctx.drawImage(subjectShadowMask, -scene.lx * 11 * SC, -scene.ly * 11 * SC, W, H)
                        ctx.restore()
                    }

                    ctx.save()
                    ctx.translate(W * 0.5 + subDx, H + 8 * SC + subDy)
                    ctx.scale(subScale, subScale)
                    ctx.translate(-W * 0.5, -(H + 8 * SC))
                    ctx.drawImage(subjectCanvas, 0, 0)

                    if (subjectRimPulse) {
                        ctx.globalCompositeOperation = 'screen'
                        ctx.globalAlpha = clamp(0.28 + energy * 0.65 + Math.sin(tSec * 2.1) * 0.08, 0.16, 0.96)
                        ctx.drawImage(subjectRimPulse, 0, 0)
                    }
                    ctx.restore()
                }

                drawParticles(ctx, particles, tSec, energy, true)
                ctx.drawImage(vigCanvas, 0, 0)

                ctx.save()
                ctx.globalCompositeOperation = 'overlay'
                ctx.globalAlpha = isMusicBg ? 0.13 : mix(0.15, 0.1, clamp(scene.exposure))
                ctx.drawImage(grainFrames[(f >> 1) % grainFrames.length], 0, 0, W, H)
                ctx.restore()

                if (tSec < fadeInDur) {
                    const a = Math.pow(1 - tSec / fadeInDur, 1.8)
                    ctx.fillStyle = `rgba(6,7,11,${clamp(a, 0, 1)})`
                    ctx.fillRect(0, 0, W, H)
                } else if (tSec > duration - fadeOutDur) {
                    const a = Math.pow((tSec - (duration - fadeOutDur)) / fadeOutDur, 1.7) * 0.92
                    ctx.fillStyle = `rgba(6,7,11,${clamp(a, 0, 0.95)})`
                    ctx.fillRect(0, 0, W, H)
                }

                const frameData = ctx.getImageData(0, 0, W, H).data
                const buf = Buffer.from(frameData.buffer, frameData.byteOffset, frameData.byteLength)
                if (!ff.stdin.write(buf)) {
                    await new Promise(resolve => ff.stdin.once('drain', resolve))
                }
            }

            ff.stdin.end()
            await ffDone
            const videoBuffer = await fs.readFile(outPath)
            return { buffer: videoBuffer, tracks, audioTrack: hasAudio ? audioTrack : null }
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
        }
    }

    return { renderStatic, renderVideo }
}

const MODE_WORDS = /^(?:foto|img|imagen|image|static|est[aá]tico|gambar)/i;

function parseRequest(input, { forceStatic = false } = {}) {
  let raw = String(input || '').trim();
  let mode = forceStatic ? 'image' : 'video';
  let duration = LIMITS.defaultDuration;
  let audioIdx = 0;
  let durationErr = null;

  const setDuration = value => {
    if (value < LIMITS.minDuration || value > LIMITS.maxDuration) durationErr = value;
    else duration = Math.round(value * 10) / 10;
  };

  let changed = true;
  while (changed) {
    changed = false;
    const lead = raw.match(/^(?:dur(?:aci[oó]n|asi)?\s*[:=]\s*)?(\d{1,3}(?:\.\d+)?)\s*(?:s|sec|seg|segundos?|detik|dtk)\b\s*(?:\|\s*)?/i);
    if (lead) {
      setDuration(Number(lead[1]));
      raw = raw.slice(lead[0].length).trim();
      changed = true;
      continue;
    }
    const audio = raw.match(/^(?:#|audio\s*[:=]?\s*)([1-4])\b\s*(?:\|\s*)?/i);
    if (audio) {
      audioIdx = Number(audio[1]) - 1;
      raw = raw.slice(audio[0].length).trim();
      changed = true;
      continue;
    }
    const flag = raw.match(new RegExp(`${MODE_WORDS.source}\\b\\s*(?:\\|\\s*)?`, 'i'));
    if (flag) {
      mode = 'image';
      raw = raw.slice(flag[0].length).trim();
      changed = true;
    }
  }

  const parts = raw.split(/\s*[|\n]\s*/).map(part => part.trim()).filter(Boolean);
  const queries = [];

  parts.forEach((segment, index) => {
    const isEdge = index === 0 || index === parts.length - 1;
    const explicit = segment.match(/^(?:dur(?:aci[oó]n|asi)?\s*[:=]\s*)?(\d{1,3}(?:\.\d+)?)\s*(?:s|sec|seg|segundos?|detik|dtk)$/i);
    if (explicit) return setDuration(Number(explicit[1]));
    if (isEdge && parts.length > 1 && /^\d{1,3}$/.test(segment)) return setDuration(Number(segment));
    const tag = segment.match(/^(?:#|audio\s*[:=]?\s*)([1-4])$/i);
    if (tag) {
      audioIdx = Number(tag[1]) - 1;
      return;
    }
    if (isEdge && parts.length > 1 && new RegExp(`${MODE_WORDS.source}$`, 'i').test(segment)) {
      mode = 'image';
      return;
    }
    queries.push(segment.slice(0, LIMITS.maxQuery));
  });

  return { mode, duration, audioIdx, durationErr, queries: queries.slice(0, LIMITS.maxSongs) };
}

class JobQueue {
  #waiting = [];
  #owners = new Set();
  #running = 0;

  has(owner) {
    return this.#owners.has(owner);
  }

  get full() {
    return this.#waiting.length >= LIMITS.waiting;
  }

  add(owner, job) {
    this.#owners.add(owner);
    this.#waiting.push({ owner, job });
    const position = this.#running >= LIMITS.running ? this.#waiting.length : 0;
    this.#next();
    return position;
  }

  #next() {
    while (this.#running < LIMITS.running && this.#waiting.length) {
      const { owner, job } = this.#waiting.shift();
      this.#running++;
      job()
        .catch(error => console.error('[postermusic]', error))
        .finally(() => {
          this.#owners.delete(owner);
          this.#running--;
          this.#next();
        });
    }
  }
}

const queue = new JobQueue();

const quote = (personality, ...lines) =>
  lines.map((line, index) => `> ${index === 0 ? `${personality.emoji('🌳')} ` : ''}${line}`).join('\n');

async function send(m, bot, content) {
  try {
    await m.reply(content);
    return true;
  } catch (error) {
    console.error('[postermusic]', error);
    if (!(error instanceof TypeError)) return false;
  }
  try {
    await bot.sock.sendMessage(m.chat, typeof content === 'string' ? { text: content } : content);
    return true;
  } catch (error) {
    console.error('[postermusic]', error);
    return false;
  }
}

async function react(m, emoji) {
  try {
    await m.react(emoji);
  } catch (error) {
    console.error('[postermusic]', error);
  }
}

function isImageTarget(target) {
  if (!target) return false;
  const mime = String(target.mimetype || target.msg?.mimetype || '');
  return target.type === 'imageMessage' || (target.type === 'documentMessage' && mime.startsWith('image/'));
}

async function downloadPhoto(target) {
  if (Number(target.msg?.fileLength || 0) > LIMITS.photoBytes) throw new PosterError('La foto pesa más de 10 MB.');
  const buffer = await target.download();
  if (!buffer?.length) throw new PosterError('No se pudo descargar la foto.');
  if (buffer.length > LIMITS.photoBytes) throw new PosterError('La foto pesa más de 10 MB.');
  return Buffer.from(buffer);
}

function detectCommand(m) {
  const text = String(m.text ?? m.body ?? m.msg?.caption ?? '');
  const match = text.match(/^\S?(postermusic(?:vid|img)?|pmvid)\b/i);
  return (match?.[1] || 'postermusic').toLowerCase();
}

async function processRequest(m, bot, personality, request, photo) {
  try {
    const engine = createEngine();
    let message;
    if (request.mode === 'image') {
      const { buffer } = await engine.renderStatic({ queries: request.queries, photo });
      message = { image: buffer, mimetype: 'image/jpeg', caption: quote(personality, 'Aquí tienes tu póster musical.') };
    } else {
      const { buffer, audioTrack } = await engine.renderVideo({
        queries: request.queries,
        photo,
        duration: request.duration,
        audioIdx: request.audioIdx,
      });
      const caption = audioTrack
        ? `🎵 ${audioTrack.title} — ${audioTrack.artist} (${request.duration}s)`
        : `Póster musical (${request.duration}s)`;
      message = { video: buffer, mimetype: 'video/mp4', caption: quote(personality, caption) };
    }
    const delivered = await send(m, bot, message);
    await react(m, delivered ? '✅' : '❌');
  } catch (error) {
    console.error('[postermusic]', error);
    await react(m, '❌');
    const detail = error instanceof PosterError ? error.message : 'No se pudo generar el póster.';
    await send(m, bot, `> Error: ${detail}`);
  }
}

export default {
  name: 'postermusic',
  aliases: ['postermusicvid', 'postermusicimg', 'pmvid'],
  description: 'Crea un póster musical animado (video) o estático con tus canciones.',
  async execute(m, { personality, bot, args, prefix }) {
    const invoked = detectCommand(m);
    const p = `${prefix}${invoked}`;
    const target = [m, m.quoted].find(isImageTarget) ?? null;

    let raw = args.join(' ').trim();
    if (!raw && m.quoted && !target) raw = String(m.quoted.text || '').trim();
    const request = parseRequest(raw, { forceStatic: invoked === 'postermusicimg' });

    if (request.durationErr !== null) {
      return send(m, bot, quote(
        personality,
        `La duración del video debe estar entre *${LIMITS.minDuration}* y *${LIMITS.maxDuration}* segundos (indicaste ${request.durationErr}s).`,
        `Ejemplo: *${p} 15s | canción1 | canción2*`,
      ));
    }

    if (!request.queries.length) {
      return send(m, bot, quote(
        personality,
        '*Póster Music — Spatial Glass Motion*',
        'Envía o responde a una foto con el comando (también funciona sin foto).',
        `Video animado (por defecto ${LIMITS.defaultDuration}s, de ${LIMITS.minDuration} a ${LIMITS.maxDuration}s):`,
        `*${p} canción1 | canción2 | canción3 | canción4*`,
        `*${p} 15s | Blinding Lights The Weeknd | Starboy The Weeknd*`,
        'Elegir la canción del audio (por defecto la 1):',
        `*${p} 18s #2 | canción1 | canción2 | canción3*`,
        'Póster estático HD:',
        `*${prefix}postermusicimg canción1 | canción2* o *${p} foto | canción1 | canción2*`,
        `Usa de 1 a ${LIMITS.maxSongs} canciones separadas por *|*. Escribe título y artista para que portada, duración y audio sean precisos.`,
        'La persona de la foto se recorta sola y aparece delante de las tarjetas (o responde a un PNG transparente enviado como documento).',
      ));
    }

    const owner = `${m.chat}:${m.sender || m.chat}`;
    if (queue.has(owner)) return send(m, bot, quote(personality, 'Ya tienes un póster en proceso. Espera a que termine.'));
    if (queue.full) return send(m, bot, quote(personality, 'Hay muchas solicitudes en cola. Intenta en unos minutos.'));

    const photoLoad = target
      ? downloadPhoto(target).then(buffer => ({ buffer }), error => ({ error }))
      : Promise.resolve({ buffer: null });

    let announce;
    const announced = new Promise(resolve => {
      announce = resolve;
    });
    const position = queue.add(owner, async () => {
      await announced;
      const { buffer, error } = await photoLoad;
      if (error) {
        console.error('[postermusic]', error);
        await react(m, '❌');
        return send(m, bot, `> Error: ${error instanceof PosterError ? error.message : 'No se pudo descargar la foto.'}`);
      }
      return processRequest(m, bot, personality, request, buffer);
    });

    await react(m, '🕓');
    if (position) await send(m, bot, quote(personality, `Tu póster quedó en cola, posición *${position}*.`));
    announce();
  },
};
