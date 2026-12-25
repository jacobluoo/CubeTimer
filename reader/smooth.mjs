// node reader/smooth.mjs   Adds fits borrowed from neighbouring frames: a steady cube should have a steady grid.
import path from 'node:path';
import { readdirSync, readFileSync, writeFileSync, unlinkSync, renameSync } from 'node:fs';
import { DIR, times } from './frames.mjs'; import * as p from './pose.mjs';
import { ready } from './fit/scaled.mjs'; import { chunks } from './fit/workers.mjs';
const files = () => readdirSync(DIR).filter(f => /^cand-\d+\.json$/.test(f));
if (process.argv[2] === undefined) {
  await chunks(import.meta.url, times.length);
  for (const f of files()) unlinkSync(path.join(DIR, f));
  for (const f of readdirSync(DIR)) if (f.startsWith('new-cand-')) renameSync(path.join(DIR, f), path.join(DIR, f.slice(4)));
  console.log('smoothed', times.length, 'frames'); process.exit();
}
const a = +process.argv[2], b = Math.min(times.length, +process.argv[3]), C = [];
for (const f of files()) for (const o of JSON.parse(readFileSync(path.join(DIR, f)))) C[o.i] = o.c;
p.seed(a + 7777 + 1000 * (+process.env.SEED || 0));
const PAD = 14, I = [], pool = [], strip = ({ q, x, y, s, e }) => ({ q, x, y, s, e });
const lo = Math.max(0, a - PAD), hi = Math.min(times.length, b + PAD);
for (let k = lo; k < hi; k++) { const im = ready(k); p.mask(im, p.locate(im)); I[k] = im; pool[k] = C[k].map(strip); }
const merge = (list, extra, max) => { const o = []; for (const c of [...list, ...extra].sort((u, v) => v.e - u.e)) if (o.every(d => Math.hypot(d.x - c.x, d.y - c.y) > 2.5 || p.symAngle(d.q, c.q) > 0.07)) o.push(c); return o.slice(0, max); };
for (let pass = 0; pass < 2; pass++) {
  const next = [];
  for (let k = lo; k < hi; k++) {
    const add = [];
    for (const d of [-6, -3, -1, 1, 3, 6]) for (const c of (pool[k + d] || []).slice(0, 2)) add.push(strip(p.refine(I[k], strip(c), 70, 0.35)));
    next[k] = merge(pool[k], add, 16);
  }
  for (let k = lo; k < hi; k++) pool[k] = next[k];
}
const t = new Float32Array(8), out = [];
for (let i = a; i < b; i++) out.push({ i, c: pool[i].map(P => { const cells = []; p.read(I[i], P, (f, k, L, A, B, het, wt) => { p.scores(L, A, B, t); cells.push([f * 9 + k, +wt.toFixed(2), +het.toFixed(0), Math.round(L), Math.round(A), Math.round(B)]); }); return { ...P, cells }; }) });
writeFileSync(path.join(DIR, `new-cand-${a}.json`), JSON.stringify(out));
