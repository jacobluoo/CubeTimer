// node reader/step/calibrate.mjs <solve.json>   Finds the cube at both ends of the video and measures its colours there.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, frame, times } from '../frames.mjs';
import { solved } from '../../public/cube.js';
import { empty, gains, indexed, learn, makeTable } from './paint.mjs';
import { find, where } from './find.mjs';
import { climb, match } from './render.mjs';

const start = Uint8Array.from(JSON.parse(readFileSync(process.argv[2])).startState), gain = gains(), hist = empty();
const load = k => { const f = frame(k); return { k, im: indexed(f, gain(f)), at: where(f) }; };
const follow = (list, state, table, p, size) => list.map(f => { const r = climb(q => match(f.im, table, state, q) - 3 * (Math.log(q[6] / (size || p[6])) / .04) ** 2, p, 0, 250, .7); p = r.p; return r; });
function settle(ks, state, sizes, size) {
  const list = ks.map(load), own = empty(); let table = makeTable(hist), best = null;
  for (const f of list.slice(0, 4)) for (const r of find(f.im, table, state, f.at, sizes, { top: 3 })) {
    // A right pose also explains the neighbouring frames, as the cube is held still at both ends.
    const total = follow(list, state, table, r.p, size).reduce((s, x) => s + x.e, 0); if (!best || total > best.total) best = { total, p: r.p };
  }
  let poses;
  for (let round = 0; round < 3; round++) {
    poses = follow(list, state, table, best.p, size); own.forEach(h => h.fill(0)); list.forEach((f, i) => learn(own, f.im, state, poses[i].p, 1, table));
    table = makeTable(hist.map((h, c) => h.map((v, i) => v + own[c][i])), { own: .8 }); best.p = poses[0].p;
  }
  hist.forEach((h, c) => h.forEach((v, i) => { h[i] = v + own[c][i]; }));
  return { p: poses[0].p, e: poses.map(x => x.e) };
}
const N = times.length, a = settle([0, 1, 2, 3], start, [20, 52]), b = settle([1, 2, 3, 4].map(i => N - i), solved(), [a.p[6] * .7, a.p[6] * 1.45], a.p[6]);
console.log('start', a.e.map(v => v.toFixed(1)).join(' '), 'size', a.p[6].toFixed(1), ' end', b.e.map(v => v.toFixed(1)).join(' '), 'size', b.p[6].toFixed(1));
const flat = new Float32Array(8 * 32768); hist.forEach((h, c) => flat.set(h, c * 32768));
writeFileSync(path.join(DIR, 'paint.bin'), Buffer.from(flat.buffer)); writeFileSync(path.join(DIR, 'ends.json'), JSON.stringify({ start: a.p, end: b.p, startE: a.e, endE: b.e }));
