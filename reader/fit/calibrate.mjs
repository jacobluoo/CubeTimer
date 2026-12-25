// node reader/fit/calibrate.mjs   Learns what this video needs before the cube is fitted in every frame: how big the
// cube is over time, and how each colour looks at the start (the scramble) and at the end (solved). Writes fit.json.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, times } from '../frames.mjs';
import * as p from '../pose.mjs';
import { around, load } from './scaled.mjs';
import { spread } from './workers.mjs';
import { HOLDS, PRIOR, cellsOf, explain, settle, surroundings } from './known.mjs';
import { applyAll, scramble, solved } from '../../public/cube.js';

const N = times.length, SEED = +process.env.SEED || 0;
const SIZES = [21, 23.5, 26, 29, 32.5, 36.5, 41, 46, 51.5];

// The outline matters as much as the colours: a solved cube looks the same wherever inside it the grid is put.
const worth = r => r.score + 10 * r.e;

const JOBS = {
  // Best fit of one frame at every size.
  size({ i }) {
    p.seed(i * 31 + 1000 * SEED + 1);
    return SIZES.map(s => { const { im, k } = load(i, s), r = p.detect(im, { coarse: 1200, keep: 8, iters: 160, size: [26.4, 29.8], top: 1 })[0]; return { e: r.e, s: r.s / k }; });
  },
  // How strong the cube's colours are compared with the clothes and hands around it.
  strong({ i, size }) {
    const { im } = load(i, size), c = p.locate(im), near = [], dark = [];
    for (let y = 1; y < im.H - 1; y += 2) for (let x = 1; x < im.W - 1; x += 2) {
      const r = Math.hypot(x - c.x, y - c.y), q = (y * im.W + x) * 3, C = Math.hypot(im.o[q + 1], im.o[q + 2]);
      if (r > 105 && r < 230) { if (im.o[q] <= 40) dark.push(C); } else if (r < 50 && im.o[q] > 40) near.push(C);
    }
    const q = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)] ?? 0;
    return [q(near, 0.8), q(dark, 0.98), around(im)];
  },
  // Fit frames whose state is known. Returns the best few explanations.
  known({ frames, lead, size, scale, strong, state, prior, seed }) {
    p.seed(seed); const s = Uint8Array.from(state), ld = frames.map(i => load(i, scale)), ims = ld.map(x => Object.assign(x.im, { strong })), bg = surroundings(ims), k = ld[0].k;
    const fits = p.detect(ims[lead], { coarse: 4000, keep: 36, iters: 200, size: [size * k * 0.9, size * k * 1.12], top: 10 });
    const tries = fits.flatMap(P => { const c = cellsOf(ims[lead], P); return HOLDS.map((H, h) => ({ P, h, v: explain(c, s, H.perm, bg, prior).score + 2.5 * P.e })); }).sort((a, b) => b.v - a.v); tries.length = Math.min(tries.length, 10);
    const out = tries.map(({ P, h }) => {
      const perm = HOLDS[h].perm, cells = [], poses = []; let e = 0;
      ims.forEach((im, i) => { if (!im.cum) p.mask(im, p.locate(im)); P = settle(im, P, s, perm, bg, prior, i ? 60 : 160); e += P.e / ims.length; poses.push(P); cells.push(...cellsOf(im, P).map(c => ({ ...c, colour: s[perm[c.at]] }))); });
      const r = explain(cells, s, perm, bg, prior); return { score: r.score, e, h, means: r.means, size: poses[0].s / k, poses, cells };
    }).sort((a, b) => worth(b) - worth(a));
    // What the same picture gives for cubes it cannot be: the best hold of each of several random scrambles.
    const best = out[0], other = Array.from({ length: 12 }, () => { const x = applyAll(solved(), scramble()); return Math.max(...HOLDS.map(H => explain(best.cells, x, H.perm, bg, prior).score)); });
    return { ...best, other: Math.max(...other), next: out.find(o => o.h !== best.h || p.angle(o.poses[0].q, best.poses[0].q) > 0.3) };
  },
};

/** Smoothest run of sizes through the sampled frames that still fits each of them well. */
function track(rows) {
  const grid = Array.from({ length: 41 }, (_, j) => 21 * (52 / 21) ** (j / 40));
  const fit = rows.map(r => { const top = Math.max(...r.map(x => x.e)); return grid.map(g => { let v = 0; for (const x of r) v = Math.max(v, (x.e - top) * 0.7 + 4 - 60 * Math.log(x.s / g) ** 2 * 4); return v; }); });
  let v = fit[0].slice(); const from = [];
  for (let t = 1; t < fit.length; t++) { const b = [], n = grid.map((_, j) => { let m = -1e9; for (let i = 0; i < grid.length; i++) { const c = v[i] - 0.5 * ((i - j) / 1.3) ** 2; if (c > m) { m = c; b[j] = i; } } return m + fit[t][j]; }); from.push(b); v = n; }
  let j = v.indexOf(Math.max(...v)); const out = [j]; for (let t = from.length - 1; t >= 0; t--) out.unshift(j = from[t][j]);
  return out.map(i => grid[i]);
}

export const matches = r => r.score > 1.2 * r.other;

/** Keep the best few different explanations, each with its chance `p`. The pieces are not independent, hence the 5. */
function weigh(list) {
  const out = []; for (const r of list) if (out.length < 4 && out.every(o => p.angle(p.qmul(o.poses[0].q, HOLDS[o.h].g), p.qmul(r.poses[0].q, HOLDS[r.h].g)) > 0.3)) out.push(r);
  if (!out.length) return out;
  const w = out.map(r => Math.exp((worth(r) - worth(out[0])) / 5)), sum = w.reduce((a, b) => a + b);
  return out.map((r, i) => ({ ...r, cells: undefined, p: w[i] / sum }));
}

export async function calibrate(start) {
  const n = Math.min(28, N), at = Array.from({ length: n }, (_, j) => Math.round(j * (N - 1) / (n - 1)));
  const url = import.meta.url, rows = await spread(url, at.map(i => ({ do: 'size', i }))), sizes = track(rows), mid = [...sizes].sort((a, b) => a - b)[n >> 1];
  const st = await spread(url, at.filter((_, j) => j % 2 === 0).map(i => ({ do: 'strong', i, size: mid }))), med = k => st.map(x => x[k]).sort((a, b) => a - b)[st.length >> 1];
  const strong = [Math.min(34, Math.max(24, 0.6 * med(0))), med(1) > 15 ? 40 : 24];
  const seen = new Map(); for (const [, , h] of st) for (const [k, v] of h) seen.set(k, (seen.get(k) || 0) + v);
  const cal = { at, sizes, scale: mid, strong, around: [...seen] };
  const known = async (state, frames, size, prior) => {
    const jobs = Array.from({ length: 8 }, (_, r) => ({ do: 'known', frames, lead: r % frames.length, size, scale: mid, strong, state: [...state], prior, seed: 97 * r + 1 + 1000 * SEED }));
    return (await spread(url, jobs)).sort((a, b) => worth(b) - worth(a));
  };
  cal.start = await known(start, [0, 1, 2, 3], sizes[0], PRIOR);
  // The true cube explains the first frames far better than unrelated ones do (over 1.4 times in every video tried);
  // with the wrong scramble it does worse than they do.
  if (!matches(cal.start[0])) throw new Error('the first frames do not show the scrambled cube, so this version cannot read the video');
  // At the end the cube is solved, so whole faces share a colour. Expect roughly what the start showed.
  const prior = PRIOR.map((P, k) => { const m = cal.start[0].means[k]; return m ? [...m.map((v, j) => (v * 2 + P[j]) / 3), 11, k === 4 || k === 1 ? 14 : 10, 15] : P; });
  cal.end = await known(solved(), [N - 1, N - 2, N - 3, N - 4], sizes.at(-1), prior);
  if (!matches(cal.end[0])) cal.end = []; // it does not end solved, or the end cannot be seen
  for (const k of ['start', 'end']) cal[k] = weigh(cal[k]);
  return cal;
}
if (process.env.CUBE_READER_JOBS) await spread.work(JOBS);
else {
  const cal = await calibrate(Uint8Array.from(JSON.parse(readFileSync(process.argv[2])).startState));
  writeFileSync(path.join(DIR, 'fit.json'), JSON.stringify(cal)); console.log('cube size', cal.sizes.map(v => v.toFixed(0)).join(' '));
}
