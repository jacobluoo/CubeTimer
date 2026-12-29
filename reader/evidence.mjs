// Turns the fitted cubes (cand-*.json) into evidence: for each frame, how well any cube state would explain it.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import * as p from './pose.mjs';
import { DIR, times } from './frames.mjs';
import { llr, palette } from './colour.mjs';
import { clutter, ready } from './fit/scaled.mjs';
import { STICKERS } from '../public/cube.js';

const max6 = v => Math.max(...v), range = v => Math.max(...v) - Math.min(...v);
const inv = (m, v) => [0, 1, 2].map(k => Math.round(m[k] * v[0] + m[k + 3] * v[1] + m[k + 6] * v[2]));
const same = (a, b) => a.every((v, k) => v === b[k]);

// The 24 ways a cube can be held, each with the matching sticker relabelling.
const HOLDS = p.G24.map(g => {
  const m = p.qmat(g);
  return { g, perm: STICKERS.map(s => { const P = inv(m, s.pos), N = inv(m, s.n); return STICKERS.findIndex(t => same(t.pos, P) && same(t.n, N)); }) };
});

// The part of the fit score that came from colours, so that only the outline part is kept.
const CLUTTER = clutter();
function colourPart(cells) { let own = 0; for (const [, wt, het, L, a, b] of cells) own += wt * p.cellGain(L, a, b, het, CLUTTER); return own; }

const cands = [];
for (const f of readdirSync(DIR)) if (/^cand-\d+\.json$/.test(f)) for (const o of JSON.parse(readFileSync(path.join(DIR, f)))) cands[o.i] = o.c;
if (cands.length !== times.length) throw new Error(`fitted ${cands.length} of ${times.length} frames; run reader/fit.mjs again`);

// This video's own colours, if fit/calibrate.mjs has been run.
const CAL = path.join(DIR, 'fit.json'), blend = existsSync(CAL) ? palette(JSON.parse(readFileSync(CAL)), +(process.env.OWN ?? 0.7)) : null;

const mixAt = i => blend?.(i / Math.max(1, cands.length - 1));
const cellsOf = (im, P) => { const cells = []; p.read(im, P, (f, k, L, A, B, het, wt) => cells.push([f * 9 + k, wt, het, L, A, B])); return cells; };
/** One fit as evidence: T = score per cell and colour, R = best possible from cell i on, ub = best possible. */
function view(c, mix) {
  // Most telling cells first, so a wrong state is rejected early.
  const cells = c.cells.map(q => ({ at: q[0], v: llr(q[3], q[4], q[5], q[2], { mix }).map(x => x * q[1]) })).sort((a, b) => range(b.v) - range(a.v));
  const n = cells.length, T = new Float32Array(n * 6), R = new Float64Array(n + 1);
  cells.forEach((q, i) => T.set(q.v, i * 6));
  for (let i = n - 1; i >= 0; i--) R[i] = R[i + 1] + max6(cells[i].v);
  const base = 0.6 * (c.e - colourPart(c.cells));
  return { n, T, R, base, ub: base + R[0], x: c.x, y: c.y, s: c.s, o: HOLDS.map(({ g, perm }) => ({ Q: p.qmul(c.q, g), f: Uint8Array.from(cells, q => perm[q.at]) })) };
}
/** Per frame, the candidate fits. */
export const FRAMES = cands.map((list, i) => { const mix = mixAt(i); return list.map(c => view(c, mix)); });
/** Best score any state could reach in each frame. */
export const U = FRAMES.map(F => Math.max(...F.map(r => r.ub)));

const images = new Map();
function image(i) {
  let im = images.get(i); if (im) return im;
  im = ready(i); p.mask(im, p.locate(im)); images.set(i, im); if (images.size > 6) images.delete(images.keys().next().value); return im;
}
/** Fit frame i again for one known state, starting from a guess { q, x, y, s } where q includes the hold. Returns a new candidate fit. */
export function refit(i, state, P, n = 80, big = 1) {
  const im = image(i), mix = mixAt(i);
  const val = Q => { const e = p.score(im, Q); if (e < -4) return e - 100; const cells = cellsOf(im, Q); let s = 0.6 * (e - colourPart(cells)); for (const [at, wt, het, L, A, B] of cells) s += wt * llr(L, A, B, het, { mix })[state[at]]; Q.e = e; return s; };
  let best = { q: P.q, x: P.x, y: P.y, s: P.s }, v = val(best);
  for (let j = 0; j < n; j++) {
    const k = big * (1 - 0.8 * j / n), r = () => (p.random() * 2 - 1) * k, m = j % 4, Q = { ...best };
    if (m !== 1) Q.q = p.qnorm(p.qmul(p.rotvec(r() * 0.25, r() * 0.25, r() * 0.25), Q.q));
    if (m !== 0) { Q.x += r() * 7; Q.y += r() * 7; }
    if (m === 2) Q.s *= 1 + r() * 0.06;
    if (Q.s < 14 || Q.s > 45) continue;
    const w = val(Q); if (w > v) { v = w; best = Q; }
  }
  return v < -50 ? null : view({ ...best, cells: cellsOf(im, best) }, mix);
}
