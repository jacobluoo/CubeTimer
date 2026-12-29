// Finds how the cube is held in frames where its state is known, without trusting the usual colour ranges:
// the six colours are free to be anything roughly sensible, and must be consistent across the visible pieces.
import * as p from '../pose.mjs';
import { STICKERS } from '../../public/cube.js';

// Very broad expectations in Lab: [mean L,a,b, spread L,a,b], order W R G Y O B.
export const PRIOR = [[92, -1, 2, 10, 5, 9], [55, 42, 20, 15, 17, 14], [62, -36, 28, 15, 15, 14], [91, -9, 38, 10, 9, 20], [77, 22, 34, 14, 18, 20], [52, 0, -28, 17, 9, 16]];
const WITHIN = [11, 8, 9], OTHER = 1 / (60 * 45 * 55), HAND = 0.22;
const inv = (m, v) => [0, 1, 2].map(k => Math.round(m[k] * v[0] + m[k + 3] * v[1] + m[k + 6] * v[2])), same = (a, b) => a.every((v, k) => v === b[k]);
export const HOLDS = p.G24.map(g => { const m = p.qmat(g); return { g, perm: STICKERS.map(s => { const P = inv(m, s.pos), N = inv(m, s.n); return STICKERS.findIndex(t => same(t.pos, P) && same(t.n, N)); }) }; });
const gauss = (x, m, s) => Math.exp(-0.5 * (((x[0] - m[0]) / s[0]) ** 2 + ((x[1] - m[1]) / s[1]) ** 2 + ((x[2] - m[2]) / s[2]) ** 2)) / (15.75 * s[0] * s[1] * s[2]);

export function cellsOf(im, P) { const c = []; p.read(im, P, (f, k, L, a, b, het, wt) => c.push({ at: f * 9 + k, x: [L, a, b], het, w: wt * (1 - 0.6 * Math.min(1, het / 200)) })); return c; }

/** How well a state seen in one hold explains the cells: log-likelihood against "could be any colour", per weight. */
export function explain(cells, state, perm, bg = none, prior = PRIOR) {
  const groups = [[], [], [], [], [], []]; for (const c of cells) groups[state[perm[c.at]]].push(c);
  let sum = 0, all = 0; const means = [];
  for (let k = 0; k < 6; k++) {
    const g = groups[k], P = prior[k]; if (!g.length) continue;
    // Average that ignores hands: start from the expected colour and from each piece, keep the best.
    let best = -1e9, bm = null;
    for (const from of [P, ...g.map(c => c.x)]) {
      let m = from.slice(0, 3);
      for (let it = 0; it < 3; it++) {
        const n = [0, 0, 0], d = [0, 0, 0];
        for (let j = 0; j < 3; j++) { const w = (WITHIN[j] / P[j + 3]) ** 2; n[j] += w * P[j]; d[j] += w; }
        for (const c of g) { const q = (1 - HAND) * gauss(c.x, m, WITHIN), w = c.w * q / (q + HAND * OTHER); for (let j = 0; j < 3; j++) { n[j] += w * c.x[j]; d[j] += w; } }
        m = n.map((v, j) => v / d[j]);
      }
      let s = 0; for (let j = 0; j < 3; j++) s -= 0.5 * ((m[j] - P[j]) / P[j + 3]) ** 2;
      for (const c of g) s += c.w * gain(c.x, m, bg);
      if (s > best) { best = s; bm = m; }
    }
    sum += best; means[k] = bm;
  }
  for (const c of cells) all += c.w;
  return { score: sum, all, means };
}

const none = () => 0;
const gain = (x, m, bg) => { const o = Math.max(OTHER, bg(x)); return Math.max(-3, Math.log(((1 - HAND) * gauss(x, m, WITHIN) + HAND * o) / o)); };
/** How common each colour is away from the cube (clothes, hands, wall), from pixels well outside it. */
export function surroundings(ims) {
  const N = 13 * 31 * 31, h = new Float64Array(N); let n = 0;
  const bin = (L, a, b) => Math.min(12, Math.max(0, L / 8 | 0)) * 961 + Math.min(30, Math.max(0, Math.round(a / 6 + 15))) * 31 + Math.min(30, Math.max(0, Math.round(b / 6 + 15)));
  for (const im of ims) {
    const c = p.locate(im);
    for (let y = 1; y < im.H - 1; y += 2) for (let x = 1; x < im.W - 1; x += 2) { const r = Math.hypot(x - c.x, y - c.y); if (r < 105 || r > 230) continue; const j = (y * im.W + x) * 3; h[bin(im.o[j], im.o[j + 1], im.o[j + 2])]++; n++; }
  }
  return x => h[bin(...x)] / n / (8 * 6 * 6) * 0.5;
}
/** Move a fit so that a known state in a known hold explains the picture as well as possible. */
export function settle(im, P, state, perm, bg, prior = PRIOR, n = 160) {
  let means;
  const learn = Q => { const old = means; means = explain(cellsOf(im, Q), state, perm, bg, prior).means; if (old) old.forEach((m, k) => { means[k] ??= m; }); };
  const val = Q => { let s = 2.5 * p.score(im, Q); for (const c of cellsOf(im, Q)) { const k = state[perm[c.at]]; s += c.w * gain(c.x, means[k] || prior[k], bg); } return s; };
  learn(P); let best = { ...P, v: val(P) };
  for (let i = 0; i < n; i++) {
    if (i && i % 40 === 0) { learn(best); best.v = val(best); }
    const k = 1 - 0.8 * i / n, r = () => (p.random() * 2 - 1) * k, m = i % 4, Q = { ...best };
    if (m !== 1) Q.q = p.qnorm(p.qmul(p.rotvec(r() * 0.2, r() * 0.2, r() * 0.2), Q.q));
    if (m !== 0) { Q.x += r() * 6; Q.y += r() * 6; }
    if (m === 2) Q.s *= 1 + r() * 0.07;
    if (Q.s < 20 || Q.s > 38) continue;
    const v = val(Q); if (v > best.v) best = { ...Q, v };
  }
  best.e = p.score(im, best); return best;
}
