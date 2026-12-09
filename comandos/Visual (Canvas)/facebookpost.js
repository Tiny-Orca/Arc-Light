import * as _canvas from "@napi-rs/canvas";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const { createCanvas, loadImage, Path2D, GlobalFonts } = _canvas;

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fakefb-fonts");
const FONT_BASE =
    "https://raw.githubusercontent.com/googlefonts/noto-fonts/aeee346784dec4455085b3faa054e93abc523378/hinted/";

const FONT_FILES = [
    ["Arimo-Regular.ttf", "FBSans", 583808],
    ["Arimo-Bold.ttf", "FBSans", 585824],
    ["Tinos-Bold.ttf", "FBSerif", 620468]
];

async function loadFonts() {
    try {
        fs.mkdirSync(FONT_DIR, { recursive: true });
    } catch {}

    await Promise.all(
        FONT_FILES.map(async ([file, family, size]) => {
            const full = path.join(FONT_DIR, file);

            try {
                const cached = fs.existsSync(full) && fs.statSync(full).size === size;

                if (!cached) {
                    const res = await fetch(FONT_BASE + file);
                    if (!res.ok) return;

                    const buf = Buffer.from(await res.arrayBuffer());
                    if (buf.length !== size) return;

                    fs.writeFileSync(full, buf);
                }

                GlobalFonts.registerFromPath(full, family);
            } catch {}
        })
    );
}

let fontsReady;

const EMOJI_DIR = path.join(FONT_DIR, "emoji-fb");
const EMOJI_SIZE = 30;
const EMOJI_PAD = 2;
const EMOJI_ADV = 33;
const EMOJI_LIFT = 23;

const hexOf = ch => Array.from(ch, c => c.codePointAt(0).toString(16));

const fbNames = ch => {
    const cps = hexOf(ch);
    const bare = cps.filter(h => h !== "fe0f");
    const withVs = bare.length && cps[1] !== "fe0f" ? [bare[0], "fe0f", ...bare.slice(1)] : bare;
    return [...new Set([cps.join("-"), bare.join("-"), withVs.join("-")])].map(n => `${n}.png`);
};

const notoNames = ch => {
    const cps = hexOf(ch);
    const bare = cps.filter(h => h !== "fe0f").join("_");
    return [...new Set([bare, cps.join("_")])].map(n => `emoji_u${n}.png`);
};

const EMOJI_SOURCES = [
    {
        dir: "fb",
        names: fbNames,
        bases: [
            "https://cdnjs.cloudflare.com/ajax/libs/emoji-datasource-facebook/16.0.0/img/facebook/64/",
            "https://cdnjs.cloudflare.com/ajax/libs/emoji-datasource-facebook/15.0.1/img/facebook/64/"
        ]
    },
    {
        dir: "noto",
        names: notoNames,
        bases: [
            "https://raw.githubusercontent.com/googlefonts/noto-emoji/9a5261d871451f9b5183c93483cbd68ed916b1e9/png/128/",
            "https://raw.githubusercontent.com/googlefonts/noto-emoji/main/png/128/"
        ]
    }
];

const EMOJI_BASE =
    "(?:\\p{Emoji_Presentation}|\\p{Extended_Pictographic}\\uFE0F)\\p{Emoji_Modifier}?";
const EMOJI_RE = new RegExp(
    `\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F\\u20E3|${EMOJI_BASE}(?:\\u200D\\p{Extended_Pictographic}\\uFE0F?\\p{Emoji_Modifier}?)*`,
    "gu"
);
const SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emojiCache = new Map();

const graphemes = str => Array.from(SEGMENTER.segment(str), x => x.segment);

function tokenize(str) {
    const out = [];
    let last = 0;

    for (const m of str.matchAll(EMOJI_RE)) {
        if (m.index > last) out.push({ text: str.slice(last, m.index) });
        out.push({ emoji: m[0] });
        last = m.index + m[0].length;
    }

    if (last < str.length) out.push({ text: str.slice(last) });
    return out;
}

function measure(ctx, str) {
    let w = 0;
    for (const t of tokenize(str)) w += t.emoji ? EMOJI_ADV : ctx.measureText(t.text).width;
    return w;
}

function loadEmoji(ch) {
    if (emojiCache.has(ch)) return emojiCache.get(ch);

    const task = (async () => {
        for (const src of EMOJI_SOURCES) {
            const dir = path.join(EMOJI_DIR, src.dir);

            try {
                fs.mkdirSync(dir, { recursive: true });
            } catch {}

            for (const file of src.names(ch)) {
                const full = path.join(dir, file);

                try {
                    if (fs.existsSync(full)) return await loadImage(fs.readFileSync(full));

                    for (const base of src.bases) {
                        const res = await fetch(base + file);
                        if (!res.ok) continue;

                        const buf = Buffer.from(await res.arrayBuffer());
                        const img = await loadImage(buf);

                        try {
                            fs.writeFileSync(full, buf);
                        } catch {}

                        return img;
                    }
                } catch {}
            }
        }

        return null;
    })();

    emojiCache.set(ch, task);
    return task;
}

function drawRichLine(ctx, line, x, baseline, emojiMap) {
    let cx = x;

    ctx.strokeStyle = C.text;
    ctx.lineWidth = CAPTION_BOLD;
    ctx.lineJoin = "round";

    for (const t of tokenize(line)) {
        if (t.emoji) {
            const img = emojiMap.get(t.emoji);
            if (img) ctx.drawImage(img, cx + EMOJI_PAD, baseline - EMOJI_LIFT, EMOJI_SIZE, EMOJI_SIZE);
            else ctx.fillText(t.emoji, cx, baseline);
            cx += EMOJI_ADV;
        } else {
            ctx.fillText(t.text, cx, baseline);
            if (CAPTION_BOLD > 0) ctx.strokeText(t.text, cx, baseline);
            cx += ctx.measureText(t.text).width;
        }
    }
}

const WIDTH = 736;
const PAD = 22;
const HEADER_H = 92;
const NAME_X = 171;
const MAX_CAPTION_CHARS = 1500;
const MAX_CAPTION_LINES = 30;
const DEFAULT_REACTIONS = ["like", "haha", "angry"];

const FONT =
    'FBSans, Arimo, "Liberation Sans", Arial, Helvetica, "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
const FONT_SERIF =
    'FBSerif, Tinos, "Liberation Serif", "Times New Roman", Times, "Noto Color Emoji", serif';

const NAME_SIZE = 24;
const GROUP_SIZE = 25;
const TIME_SIZE = 22;
const CAPTION_SIZE = 25;
const CAPTION_LINE_H = 39;
const CAPTION_BASE = 133;
const CAPTION_BOLD = 0.4;
const ACTION_SIZE = 25;
const COUNT_SIZE = 27;
const SHARE_SIZE = 25;

const TRI_BEFORE = 11;
const TRI_W = 17;
const TRI_AFTER = 10;

const C = {
    bg: "#ffffff",
    text: "#050505",
    sub: "#65676b",
    action: "#606770",
    line: "#d8dadf",
    count: "#4b4c4f",
    tri: "#8a8d91"
};

const ICON = {
    thumb:
        "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z",
    share: "M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z",
    heart:
        "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const dots = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

function formatCount(value, fallback) {
    const raw = String(value ?? "").trim();
    if (!raw) return dots(String(fallback));
    if (/^\d+$/.test(raw)) return dots(raw);
    return raw.slice(0, 12);
}

function defaultTime() {
    const now = new Date();
    const day = now.toLocaleDateString("en-US", { weekday: "long", timeZone: "Asia/Jakarta" });
    const time = now
        .toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
            timeZone: "Asia/Jakarta"
        })
        .replace(":", ".");
    return `${day} at ${time}`;
}

function splitName(raw) {
    const match = raw.match(/^(.+?)\s*(?:▶|►)\s*(.+)$/) || raw.match(/^(.+?)\s+>\s+(.+)$/);
    return match ? [match[1].trim(), match[2].trim()] : [raw.trim(), ""];
}

function fitText(ctx, str, maxW) {
    if (maxW <= 0) return "";
    if (ctx.measureText(str).width <= maxW) return str;
    const chars = Array.from(str);
    while (chars.length > 1 && ctx.measureText(chars.join("") + "…").width > maxW) chars.pop();
    return chars.join("").trimEnd() + "…";
}

function wrapCaption(ctx, str, maxW) {
    const lines = [];

    for (const para of str.split("\n")) {
        if (!para.trim()) {
            lines.push("");
            continue;
        }

        let line = "";

        for (const word of para.split(/\s+/)) {
            if (!word) continue;

            const test = line ? `${line} ${word}` : word;
            if (measure(ctx, test) <= maxW) {
                line = test;
                continue;
            }

            if (line) {
                lines.push(line);
                line = "";
            }

            if (measure(ctx, word) <= maxW) {
                line = word;
                continue;
            }

            let chunk = "";
            for (const ch of graphemes(word)) {
                if (chunk && measure(ctx, chunk + ch) > maxW) {
                    lines.push(chunk);
                    chunk = ch;
                } else {
                    chunk += ch;
                }
            }
            line = chunk;
        }

        lines.push(line);
    }

    while (lines.length && !lines[lines.length - 1]) lines.pop();

    if (lines.length > MAX_CAPTION_LINES) {
        lines.length = MAX_CAPTION_LINES;
        const chars = graphemes(lines[MAX_CAPTION_LINES - 1]);
        while (chars.length && measure(ctx, chars.join("") + "…") > maxW) chars.pop();
        lines[MAX_CAPTION_LINES - 1] = chars.join("").trimEnd() + "…";
    }

    return lines;
}

function drawCover(ctx, img, x, y, w, h) {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
}

function drawAvatar(ctx, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#e4e6eb";
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = "#f7f8fa";
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.18, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.92, r * 0.72, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = "#e1e3e8";
    ctx.lineWidth = 1.5;
    ctx.stroke();
}

function drawChevron(ctx) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(46, 32);
    ctx.lineTo(35, 45);
    ctx.lineTo(46, 58);
    ctx.strokeStyle = C.text;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
}

function drawDots(ctx) {
    ctx.save();
    ctx.fillStyle = C.sub;
    for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(WIDTH - 56 + i * 14, 45, 3.2, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function drawGlobe(ctx, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = C.sub;
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.42, r, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.8, cy - r * 0.5);
    ctx.lineTo(cx + r * 0.8, cy - r * 0.5);
    ctx.moveTo(cx - r * 0.8, cy + r * 0.5);
    ctx.lineTo(cx + r * 0.8, cy + r * 0.5);
    ctx.stroke();
    ctx.restore();
}

function drawSeparator(ctx, y) {
    ctx.fillStyle = C.line;
    ctx.fillRect(PAD, y, WIDTH - PAD * 2, 2);
}

function drawAction(ctx, path, label, cx, cy) {
    ctx.save();
    ctx.font = `${ACTION_SIZE}px ${FONT}`;
    const textW = ctx.measureText(label).width;
    const iconSize = 32;
    const gap = 14;
    const startX = cx - (iconSize + gap + textW) / 2;

    ctx.save();
    ctx.translate(startX + iconSize / 2, cy);
    const s = iconSize / 24;
    ctx.scale(s, s);
    ctx.translate(-12, -12);
    ctx.strokeStyle = C.action;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(path));
    ctx.restore();

    ctx.fillStyle = C.action;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, startX + iconSize + gap, cy);
    ctx.restore();
}

function disc(ctx, cx, cy, r, c1, c2) {
    const g = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
}

function glyph(ctx, path, cx, cy, size, color) {
    ctx.save();
    ctx.translate(cx, cy);
    const s = size / 24;
    ctx.scale(s, s);
    ctx.translate(-12, -12);
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
    ctx.restore();
}

const DARK = "#3a2406";

const BADGES = {
    like(ctx, cx, cy, r) {
        disc(ctx, cx, cy, r, "#18afff", "#0062df");
        glyph(ctx, ICON.thumb, cx, cy + 0.5, r * 1.15, "#ffffff");
    },
    love(ctx, cx, cy, r) {
        disc(ctx, cx, cy, r, "#ff6680", "#e61739");
        glyph(ctx, ICON.heart, cx, cy, r * 1.1, "#ffffff");
    },
    haha(ctx, cx, cy, r) {
        disc(ctx, cx, cy, r, "#ffd93b", "#f4a424");
        ctx.strokeStyle = DARK;
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        for (const dx of [-4.8, 4.8]) {
            ctx.beginPath();
            ctx.arc(cx + dx, cy - 2, 2.6, Math.PI, Math.PI * 2);
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(cx + 7.5, cy + 0.5);
        ctx.arc(cx, cy + 0.5, 7.5, 0, Math.PI);
        ctx.closePath();
        ctx.fillStyle = DARK;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx, cy + 6, 3.6, 1.8, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#f0627a";
        ctx.fill();
    },
    wow(ctx, cx, cy, r) {
        disc(ctx, cx, cy, r, "#ffd93b", "#f4a424");
        ctx.fillStyle = DARK;
        for (const dx of [-4.5, 4.5]) {
            ctx.beginPath();
            ctx.ellipse(cx + dx, cy - 1.5, 1.6, 2.3, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = DARK;
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        for (const dx of [-4.5, 4.5]) {
            ctx.beginPath();
            ctx.arc(cx + dx, cy - 3.5, 3, Math.PI * 1.15, Math.PI * 1.85);
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.ellipse(cx, cy + 5.5, 2.8, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
    },
    sad(ctx, cx, cy, r) {
        disc(ctx, cx, cy, r, "#ffd93b", "#f4a424");
        ctx.fillStyle = DARK;
        for (const dx of [-4.5, 4.5]) {
            ctx.beginPath();
            ctx.arc(cx + dx, cy - 2, 1.5, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = DARK;
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(cx, cy + 9, 4.5, Math.PI * 1.2, Math.PI * 1.8);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + 7, cy + 3, 1.9, 0, Math.PI * 2);
        ctx.fillStyle = "#4aa8ff";
        ctx.fill();
    },
    angry(ctx, cx, cy, r) {
        disc(ctx, cx, cy, r, "#e92f1b", "#f2a31b");
        ctx.strokeStyle = DARK;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx - 7, cy - 5.5);
        ctx.lineTo(cx - 2, cy - 2.5);
        ctx.moveTo(cx + 7, cy - 5.5);
        ctx.lineTo(cx + 2, cy - 2.5);
        ctx.stroke();
        ctx.fillStyle = DARK;
        for (const dx of [-4.5, 4.5]) {
            ctx.beginPath();
            ctx.arc(cx + dx, cy, 1.5, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy + 8.5, 4, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
    }
};

function drawBadge(ctx, type, cx, cy, r) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    BADGES[type](ctx, cx, cy, r);
    ctx.restore();
}

async function getImage(message) {
    if (typeof message?.download !== "function") return null;

    try {
        const downloaded = await message.download();
        if (!downloaded) return null;

        const buffer = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded);
        if (!buffer.length) return null;

        return await loadImage(buffer);
    } catch {
        return null;
    }
}

async function renderFakeFacebook({ name, time, caption, images, reactions, reactCount, shared }) {
    const mctx = createCanvas(10, 10).getContext("2d");

    const nameMax = WIDTH - NAME_X - 90;
    const triTotal = TRI_BEFORE + TRI_W + TRI_AFTER;

    let [nameText, groupText] = splitName(name);
    const nameFont = `bold ${NAME_SIZE}px ${FONT}`;
    const groupFont = `bold ${GROUP_SIZE}px ${FONT_SERIF}`;

    if (groupText) {
        const avail = nameMax - triTotal;

        mctx.font = nameFont;
        const nW = mctx.measureText(nameText).width;
        mctx.font = groupFont;
        const gW = mctx.measureText(groupText).width;

        let nLimit = nW;
        let gLimit = gW;

        if (nW + gW > avail) {
            const half = avail / 2;
            if (nW <= half) {
                nLimit = nW;
                gLimit = avail - nW;
            } else if (gW <= half) {
                gLimit = gW;
                nLimit = avail - gW;
            } else {
                nLimit = half;
                gLimit = half;
            }
        }

        mctx.font = nameFont;
        nameText = fitText(mctx, nameText, nLimit);
        mctx.font = groupFont;
        groupText = fitText(mctx, groupText, gLimit);
    } else {
        mctx.font = nameFont;
        nameText = fitText(mctx, nameText, nameMax);
    }

    mctx.font = `${TIME_SIZE}px ${FONT}`;
    const timeText = fitText(mctx, time, nameMax - 40);

    mctx.font = `${CAPTION_SIZE}px ${FONT}`;
    const capMax = WIDTH - PAD * 2;
    const capLines = caption ? wrapCaption(mctx, caption, capMax) : [];
    const capH = capLines.length * CAPTION_LINE_H;

    const emojiMap = new Map();
    const uniqueEmoji = new Set();
    for (const line of capLines) {
        for (const t of tokenize(line)) if (t.emoji) uniqueEmoji.add(t.emoji);
    }
    await Promise.all(
        [...uniqueEmoji].map(async ch => emojiMap.set(ch, await loadEmoji(ch)))
    );

    let mediaH = 0;
    const cells = [];

    if (images.length === 1) {
        const ratio = images[0].height / images[0].width;
        mediaH = Math.round(clamp(WIDTH * ratio, WIDTH * 0.6, WIDTH * 1.35));
        cells.push({ img: images[0], x: 0, w: WIDTH });
    } else if (images.length >= 2) {
        const gap = 8;
        const cw = (WIDTH - gap) / 2;
        const ratio =
            (images[0].height / images[0].width + images[1].height / images[1].width) / 2;
        mediaH = Math.round(clamp(cw * ratio, cw * 0.9, cw * 2.05));
        cells.push({ img: images[0], x: 0, w: cw });
        cells.push({ img: images[1], x: cw + gap, w: cw });
    }

    const capTop = CAPTION_BASE - Math.round(CAPTION_LINE_H * 0.74);
    let y = HEADER_H;
    if (capLines.length) y = capTop + capH;

    let mediaTop = 0;
    if (cells.length) {
        mediaTop = y + (capLines.length ? 20 : 10);
        y = mediaTop + mediaH;
    }

    const sep1 = y + 18;
    const sep2 = sep1 + 72;
    const sep3 = sep2 + 73;
    const height = sep3 + 67;

    const canvas = createCanvas(WIDTH, height);
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, WIDTH, height);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    drawChevron(ctx);
    drawAvatar(ctx, 121, 45, 35);
    drawDots(ctx);

    ctx.font = nameFont;
    ctx.fillStyle = C.text;
    ctx.fillText(nameText, NAME_X, 28);

    if (groupText) {
        const nW = ctx.measureText(nameText).width;
        const tx = NAME_X + nW + TRI_BEFORE;

        ctx.beginPath();
        ctx.moveTo(tx, 20);
        ctx.lineTo(tx + TRI_W - 3, 28);
        ctx.lineTo(tx, 36);
        ctx.closePath();
        ctx.fillStyle = C.tri;
        ctx.fill();

        ctx.font = groupFont;
        ctx.fillStyle = C.text;
        ctx.fillText(groupText, tx + TRI_W + TRI_AFTER - 3, 28);
    }

    ctx.font = `${TIME_SIZE}px ${FONT}`;
    ctx.fillStyle = C.sub;
    const timeLabel = `${timeText} · `;
    ctx.fillText(timeLabel, NAME_X, 67);
    drawGlobe(ctx, NAME_X + ctx.measureText(timeLabel).width + 9, 67, 8);

    if (capLines.length) {
        ctx.font = `${CAPTION_SIZE}px ${FONT}`;
        ctx.fillStyle = C.text;
        ctx.textBaseline = "alphabetic";
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        capLines.forEach((line, i) => {
            drawRichLine(ctx, line, PAD, CAPTION_BASE + i * CAPTION_LINE_H, emojiMap);
        });
        ctx.textBaseline = "middle";
    }

    for (const cell of cells) {
        drawCover(ctx, cell.img, cell.x, mediaTop, cell.w, mediaH);
    }

    drawSeparator(ctx, sep1);
    const half = (WIDTH - PAD * 2) / 2;
    drawAction(ctx, ICON.thumb, "Like", PAD + half / 2, sep1 + 37);
    drawAction(ctx, ICON.share, "Share", PAD + half * 1.5, sep1 + 37);

    drawSeparator(ctx, sep2);
    const rowY = sep2 + 37;
    const r = 14;
    const step = 27;

    for (let i = reactions.length - 1; i >= 0; i--) {
        drawBadge(ctx, reactions[i], PAD + r + i * step, rowY, r);
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `${COUNT_SIZE}px ${FONT}`;
    ctx.fillStyle = C.count;
    ctx.fillText(reactCount, PAD + r + (reactions.length - 1) * step + r + 12, rowY);

    drawSeparator(ctx, sep3);
    ctx.font = `bold ${SHARE_SIZE}px ${FONT}`;
    ctx.fillStyle = C.text;
    ctx.fillText(`${shared} ${shared === "1" ? "share" : "shares"}`, PAD, sep3 + 36);

    return Buffer.from(await canvas.encode("png"));
}

const handler = async (m, { bot: arcBot, prefix: arcPrefix = '.', command: arcCommand, text: arcText, args: arcArgs = [] }) => {
    const actualBody = String(m.body || '');
    const actualPrefix = arcPrefix || '.';
    const invoked = actualBody.startsWith(actualPrefix) ? actualBody.slice(actualPrefix.length).trimStart().split(/\s+/, 1)[0].toLowerCase() : '';
    const rawInput = actualBody.startsWith(actualPrefix) && invoked ? actualBody.slice(actualPrefix.length).trimStart().slice(invoked.length).trim() : (arcText ?? arcArgs.join(' '));
    const transport = {
        sendMessage: (chat, payload, options) => payload.react ? m.react(payload.react.text) : arcBot.send(chat, payload, options)
    };
    const { sock, text, usedPrefix, command } = { sock: transport, conn: transport, usedPrefix: actualPrefix, command: invoked || arcCommand, text: rawInput, args: arcArgs, reply: m.reply };
    const react = emoji =>
        sock.sendMessage(m.chat, { react: { text: emoji, key: m.raw?.key } }).catch(() => {});

    const p = usedPrefix || ".";
    const cmd = command || "facebookpost";

    await react("🕕");

    try {
        await (fontsReady ??= loadFonts());

        const quotedImg = await getImage(m.quoted);
        const currentImg = await getImage(m);
        const images = [quotedImg, currentImg].filter(Boolean).slice(0, 2);

        const raw = (text || "").trim();

        if (!raw && !images.length) {
            await react("❌");

            return m.reply(
                `Uso: ${p}${cmd} nombre|hora|texto|reacciones|compartidos\nOpcional: hasta 2 fotos (primero la citada), grupo como Nombre ▶ Grupo. Hora y reacciones automáticas si se omiten. Ejemplo: 890 like love haha (hasta 3 tipos). Usa \\n para saltos de línea.`
            );
        }

        const [nameRaw = "", timeRaw = "", captionRaw = "", reactRaw = "", sharedRaw = ""] = raw
            .split("|")
            .map(v => v.trim());

        const name = nameRaw || m.pushName || "User";
        const time = timeRaw || defaultTime();
        const caption = captionRaw.replace(/\\n/g, "\n").slice(0, MAX_CAPTION_CHARS);

        const reactTokens = reactRaw.split(/\s+/).filter(Boolean);
        const types = reactTokens.map(t => t.toLowerCase()).filter(t => BADGES[t]);
        const countToken = reactTokens.find(t => !BADGES[t.toLowerCase()]);
        const reactions = (types.length ? types : DEFAULT_REACTIONS).slice(0, 3);

        const reactCount = formatCount(countToken, rand(120, 990));
        const shared = formatCount(sharedRaw, rand(10, 400));

        const result = await renderFakeFacebook({
            name,
            time,
            caption,
            images,
            reactions,
            reactCount,
            shared
        });

        await sock.sendMessage(
            m.chat,
            {
                image: result,
                mimetype: "image/png"
            },
            { quoted: m.raw }
        );

        await react("✅");
    } catch (error) {
        console.error("Error al generar la publicación de Facebook:", error);

        await react("❌");

        await m.reply(`Error al generar la publicación de Facebook\n\n${error.message || "No se pudo generar la publicación de Facebook."}`);
    }
};

export default {
    name: "facebookpost",
    aliases: ["fbpost"],
    description: "Genera una maqueta de publicación de Facebook.",
    category: "maker",
    execute: handler
};
