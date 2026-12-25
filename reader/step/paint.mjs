// Colours measured from this very video. The scramble is known, so once the cube is found in the first frames every
// visible piece shows what its colour looks like in this light; the solved cube at the end does the same.
import { frame, times } from '../frames.mjs';
import { scores } from '../pose.mjs';
import { lab } from '../../public/vision.js';
import { C, H, W, SX, SY, cells, outline } from './render.mjs';

const N = 32768, N3 = 32;
// ---- white balance and exposure drift: compare each frame with the video's own average picture
const GRID = []; for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 8) GRID.push(y * W + x);
// Corrected with a power curve, so that blown-out white stays white.
export function gains() {
  const pick = []; for (let i = 0; i < times.length; i += Math.max(1, times.length / 40 | 0)) pick.push(i);
  const all = pick.map(i => { const f = frame(i); return GRID.map(j => [f[j * 4], f[j * 4 + 1], f[j * 4 + 2]]); });
  const mid = a => a.sort((x, y) => x - y)[a.length >> 1], ref = GRID.map((_, j) => [0, 1, 2].map(c => mid(all.map(f => f[j][c])))), good = GRID.map((_, j) => j).filter(j => Math.min(...ref[j]) > 45 && Math.max(...ref[j]) < 215);
  return f => [0, 1, 2].map(c => Math.min(2, Math.max(.6, mid(good.map(j => Math.log(ref[j][c] / 256) / Math.log((f[GRID[j] * 4 + c] + 1) / 256.5))))));
}
/** Frame -> one 15-bit colour number per pixel, blurred 3x3 and corrected for drift. */
export function indexed(f, gain) {
  const o = new Uint16Array(W * H), row = new Uint16Array(W * H * 3), G = gain.map(g => Uint8Array.from({ length: 256 }, (_, v) => Math.min(31, 256 * (v / 256) ** g / 8)));
  for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, k = i * 4; for (let c = 0; c < 3; c++) row[i * 3 + c] = f[k + c - 4] + f[k + c] + f[k + c + 4]; }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 3, u = i - W * 3, d = i + W * 3; o[y * W + x] = G[0][(row[i] + row[u] + row[d]) / 9 | 0] << 10 | G[1][(row[i + 1] + row[u + 1] + row[d + 1]) / 9 | 0] << 5 | G[2][(row[i + 2] + row[u + 2] + row[d + 2]) / 9 | 0]; }
  return o;
}
// ---- colour densities on the 32x32x32 grid
export const empty = () => Array.from({ length: 8 }, () => new Float32Array(N)); // six cube colours, near the cube (hands), elsewhere
function smooth(h, sd = .9) {
  const r = 3, k = Array.from({ length: 7 }, (_, i) => Math.exp(-.5 * ((i - r) / sd) ** 2)); let a = h;
  for (const st of [1, 32, 1024]) { const b = new Float32Array(N); for (let i = 0; i < N; i++) { const v = a[i]; if (!v) continue; const p = (i / st | 0) % N3; for (let d = -r; d <= r; d++) if (p + d >= 0 && p + d < N3) b[i + d * st] += v * k[d + r]; } a = b; }
  let s = 0; for (const v of a) s += v; if (s) for (let i = 0; i < N; i++) a[i] /= s; return a;
}
const GENERIC = (() => { // broad idea of each colour, only to get started
  const o = Array.from({ length: 8 }, () => new Float32Array(N)), t = new Float32Array(8);
  for (let i = 0; i < N; i++) { const [L, a, b] = lab([(i >> 10) * 8 + 4, (i >> 5 & 31) * 8 + 4, (i & 31) * 8 + 4]); scores(L, a, b, t); for (let c = 0; c < 8; c++) o[c][i] = Math.exp(t[c]); }
  return o.map(h => { let s = 0; for (const v of h) s += v; return h.map(v => v / s); });
})();
/** Table of log p(pixel | this colour is here, or a finger covers it) / p(pixel | no cube here). */
export function makeTable(hist, { own = .9, occ = .4 } = {}) {
  const has = hist.map(h => h.reduce((a, b) => a + b, 0)), D = hist.map((h, c) => { const g = GENERIC[c < 6 ? c : 6], w = has[c] > 200 ? own : has[c] > 40 ? .6 : 0; if (!w) return g; const s = smooth(h); return s.map((v, i) => w * v + (1 - w) * g[i]); });
  const o = new Float32Array(N * C), far = has[7] ? D[7] : GENERIC[7], u = 1 / N;
  if (has[7]) { // what is near the cube but not common elsewhere is a hand; the shirt and the wall cannot cover the cube
    let t = 0; const h = D[6].map((v, i) => { const x = v * v / (v + 1.5 * far[i] + 1e-9); t += x; return x; }); D[6] = h.map(v => v / t);
  }
  for (let i = 0; i < N; i++) {
    const hand = D[6][i], none = .45 * hand + .45 * far[i] + .1 * u; // u: anything can happen
    for (let c = 0; c < 6; c++) o[i * C + c] = Math.max(-2.5, Math.min(3.2, Math.log(((1 - occ) * (.97 * D[c][i] + .03 * u) + occ * (.98 * hand + .02 * far[i])) / none)));
  }
  return o;
}
const likely = (t, o, c, slack) => { for (let d = 0; d < 6; d++) if (t[o + d] > t[o + c] + slack) return false; return true; };
/** Add what this frame shows to the counts, given a trusted state and pose. */
export function learn(hist, im, state, p, weight = 1, table) {
  cells(p, 0, 0, (i, area) => {
    if (area < .3) return;
    for (let j = 0; j < 5; j++) { if (SX[j] < 2 || SX[j] > W - 3 || SY[j] < 2 || SY[j] > H - 3) continue; const at = Math.round(SY[j]) * W + Math.round(SX[j]);
      const o = im[at] * C; if (table && (table[o + state[i]] < -.8 || !likely(table, o, state[i], 1))) continue; // a finger, a reflection or a poor fit
      for (const d of [0, -2, 2, -2 * W, 2 * W]) hist[state[i]][im[at + d]] += weight; }
  });
  const inside = outline(p, 1.35), near = p[6] * 4.2;
  for (let y = 3; y < H; y += 5) for (let x = 3; x < W; x += 5) { const d = Math.hypot(x - p[4], y - p[5]); if (d < near && inside(x, y)) continue; hist[d < near ? 6 : 7][im[y * W + x]] += weight; }
}
