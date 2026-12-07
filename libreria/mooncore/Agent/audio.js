// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Small PCM helpers for the voice agent. Calls carry 16 kHz mono Float32Array audio; AI services
// usually want 16-bit little-endian PCM bytes, and many answer at 24 kHz.

/** 16-bit little-endian PCM bytes to Float32Array in [-1, 1). */
export function int16ToFloat32(bytes) {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = buf.length >> 1;
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = buf.readInt16LE(i * 2) / 32768;
    return out;
}

/** Float32Array to 16-bit little-endian PCM bytes (clipped). */
export function float32ToInt16(samples) {
    const out = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) {
        const v = Math.max(-1, Math.min(1, samples[i]));
        out.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), i * 2);
    }
    return out;
}

/** Root-mean-square level of a Float32Array, 0 to 1. */
export function rms(samples) {
    if (!samples.length) return 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / samples.length);
}

/**
 * Streaming sample-rate converter (windowed-sinc low-pass). Feed chunks of any size; the output of
 * chunked and one-shot input is identical. Returns a function: Float32Array in, Float32Array out.
 */
export function createResampler(inRate, outRate, taps = 32) {
    if (!(inRate > 0) || !(outRate > 0)) throw new RangeError('mooncore: sample rates must be positive');
    const half = taps >> 1;
    const step = inRate / outRate;
    const cutoff = Math.min(1, outRate / inRate) * 0.95; // relative to the input Nyquist
    const kernel = (d) => {
        if (Math.abs(d) >= half) return 0;
        const x = Math.PI * cutoff * d;
        const sinc = d === 0 ? 1 : Math.sin(x) / x;
        const window = 0.5 * (1 + Math.cos((Math.PI * d) / half)); // Hann
        return cutoff * sinc * window;
    };

    let buf = new Float32Array(half); // `half` zeros of leading silence
    let base = -half; // global input index of buf[0]
    let next = 0; // global input time of the next output sample

    return (chunk) => {
        if (chunk.length) {
            const merged = new Float32Array(buf.length + chunk.length);
            merged.set(buf);
            merged.set(chunk, buf.length);
            buf = merged;
        }
        const out = [];
        for (;;) {
            const center = Math.floor(next);
            if (center + half >= base + buf.length) break; // not enough input yet
            let sum = 0;
            let weight = 0;
            for (let j = center - half + 1; j <= center + half; j++) {
                const w = kernel(next - j);
                sum += w * buf[j - base];
                weight += w;
            }
            out.push(weight ? sum / weight : 0);
            next += step;
        }
        const keepFrom = Math.floor(next) - half + 1;
        if (keepFrom > base) {
            buf = buf.slice(keepFrom - base);
            base = keepFrom;
        }
        return Float32Array.from(out);
    };
}
