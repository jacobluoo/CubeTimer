// The fitting constants in pose.mjs suit a cube of about 28 px per cell, so frames are shrunk until the cube is that big.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, frame, W, H } from '../frames.mjs';
import * as p from '../pose.mjs';
import { palette } from '../colour.mjs';
export const UNIT = 28;
/** Frame i with one cell of `size` px (in the original frame) brought to about UNIT px. Returns the image and the scale used. */
export function load(i, size) {
  const w = 8 * Math.min(W / 8, Math.round(W * UNIT / size / 8)), k = w / W;
  if (k === 1) return { im: p.prep(frame(i), W, H), k };
  const h = 8 * Math.floor(H * k / 8), src = frame(i), d = new Uint8Array(w * h * 4), y00 = (H - h / k) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Average of the source box under this pixel.
    const x0 = x / k, x1 = (x + 1) / k, y0 = y00 + y / k, y1 = y00 + (y + 1) / k; let r = 0, g = 0, b = 0, n = 0;
    for (let v = Math.floor(y0); v < y1 && v < H; v++) for (let u = Math.floor(x0); u < x1 && u < W; u++) {
      const a = (Math.min(u + 1, x1) - Math.max(u, x0)) * (Math.min(v + 1, y1) - Math.max(v, y0)), q = (v * W + u) * 4;
      r += a * src[q]; g += a * src[q + 1]; b += a * src[q + 2]; n += a;
    }
    const o = (y * w + x) * 4; d[o] = r / n; d[o + 1] = g / n; d[o + 2] = b / n;
  }
  return { im: p.prep(d, w, h), k };
}

// What fit/calibrate.mjs found, or null if it has not been run.
let cal;
function calibration() { if (cal === undefined) { const f = path.join(DIR, 'fit.json'); cal = existsSync(f) ? JSON.parse(readFileSync(f)) : null; } return cal; }

// Colours are counted in boxes of 6 x 5 x 5 in Lab.
const BIN = [6, 5, 5], N = [17, 41, 41], SIZE = N[0] * N[1] * N[2];
const bin = (L, a, b) => Math.min(16, L / 6 | 0) * 1681 + Math.min(40, Math.max(0, Math.round(a / 5 + 20))) * 41 + Math.min(40, Math.max(0, Math.round(b / 5 + 20)));
/** Counts of the colours well outside the cube (clothes, hands, wall), as [box, count]. */
export function around(im) {
  const h = new Map(), c = p.locate(im);
  for (let y = 1; y < im.H - 1; y += 2) for (let x = 1; x < im.W - 1; x += 2) { const r = Math.hypot(x - c.x, y - c.y); if (r < 105 || r > 230) continue; const j = (y * im.W + x) * 3, k = bin(im.o[j], im.o[j + 1], im.o[j + 2]); h.set(k, (h.get(k) || 0) + 1); }
  return [...h];
}
let lut;
/** (L,a,b) => 0 for a colour the cube shows more than its surroundings do, down to -2 for the opposite. */
export function clutter() {
  const c = calibration(); if (!c?.around) return null;
  if (!lut) {
    const n = c.around.reduce((s, q) => s + q[1], 0), out = new Float64Array(SIZE), box = 15.75; lut = new Float32Array(SIZE);
    for (const [k, v] of c.around) { // blurred a little
      const L = Math.floor(k / 1681), a = Math.floor(k % 1681 / 41), b = k % 41;
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) { if (L + x < 0 || L + x > 16 || a + y < 0 || a + y > 40 || b + z < 0 || b + z > 40) continue; out[(L + x) * 1681 + (a + y) * 41 + b + z] += v / n / (BIN[0] * BIN[1] * BIN[2]) * (x ? 0.2 : 0.6) * (y ? 0.2 : 0.6) * (z ? 0.2 : 0.6); }
    }
    const looks = [palette(c)(0), palette(c)(1)];
    for (let k = 0; k < SIZE; k++) {
      const L = Math.floor(k / 1681) * 6 + 3, a = (Math.floor(k % 1681 / 41) - 20) * 5, b = (k % 41 - 20) * 5;
      const cube = Math.max(...looks.flatMap(l => l.map(f => f(L, a, b)))) / box / 3;
      lut[k] = Math.max(-2, Math.min(0, Math.log((cube + 1e-7) / (out[k] + 1e-7))));
    }
  }
  return (L, a, b) => lut[bin(L, a, b)];
}
/** Frame i ready for fitting: scaled, with the size to expect. */
export function ready(i) {
  const c = calibration(); if (!c) return Object.assign(p.prep(frame(i), W, H), { size: UNIT });
  const { im, k } = load(i, c.scale), j = Math.max(1, c.at.findIndex(a => a >= i)), a = c.at[j - 1], b = c.at[j], u = (i - a) / (b - a);
  return Object.assign(im, { size: k * (c.sizes[j - 1] * (1 - u) + c.sizes[j] * u), strong: c.strong, clutter: clutter() });
}
