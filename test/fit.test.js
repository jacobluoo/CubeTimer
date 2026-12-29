import test from 'node:test';
import assert from 'node:assert/strict';
import { follow, hash, path } from '../reader/fit/beam.mjs';
import { meet, sure, tidy } from '../reader/fit/meet.mjs';
import { llr, palette } from '../reader/colour.mjs';
import { explain, HOLDS, PRIOR } from '../reader/fit/known.mjs';
import * as p from '../reader/pose.mjs';
import { applyAll, isSolved, parse, solved } from '../public/cube.js';

// Made-up evidence: three clean faces of a cube held still, one turn every three frames.
const FACES = [0, 1, 2].flatMap(f => [...Array(9)].map((_, i) => f * 9 + i));
function view(state) {
  const n = FACES.length, T = new Float32Array(n * 6).fill(-1), R = new Float64Array(n + 1); FACES.forEach((s, i) => { T[i * 6 + state[s]] = 1; });
  for (let i = n - 1; i >= 0; i--) R[i] = R[i + 1] + 1;
  return { n, T, R, base: 0, ub: n, x: 0, y: 0, s: 28, o: HOLDS.map(({ g, perm }) => ({ Q: g, f: Uint8Array.from(FACES, s => perm[s]) })) };
}
const turns = parse("R U F' R2 U' F"), start = applyAll(solved(), [...turns].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'")));
const frames = [...Array(turns.length + 1)].flatMap((_, i) => { const s = applyAll(start, turns.slice(0, i)); return [view(s), view(s), view(s)].map(v => [v]); }), U = frames.map(() => 27);
const run = (rev, extra) => follow({ frames, U, start: rev ? solved() : start, rev, opt: { width: 200, one: 60, ...extra } });
const names = steps => steps.flatMap(s => s.ms).join(' ');

test('fit: follows the turns forwards and backwards', () => {
  for (const rev of [false, true]) { const r = run(rev); assert.equal(names(path(r, r.end[0].node, rev)), turns.join(' ')); }
});
test('fit: joins two partial runs into turns that solve the cube', () => {
  const met = meet(run(false, { until: 13 }), run(true, { until: 13 }), start);
  assert.ok(met); assert.ok(isSolved(applyAll(start, met.flatMap(s => s.ms))));
});
test('fit: keeps only what a second run agrees with', () => {
  const a = run(false), same = sure(a, run(false, { cost: 3 }), false, start); assert.equal(names(same.steps), turns.join(' '));
  const cut = sure(a, run(false, { until: 8 }), false, start); assert.equal(names(cut.steps), "R U"); assert.ok(cut.k < 9);
});
test('fit: a video keeps its own colours, and the default colours are unchanged', () => {
  const best = v => v.indexOf(Math.max(...v));
  assert.equal(best(llr(98, -1, 3, 0)), 0); assert.equal(best(llr(57, 29, 11, 0)), 1);
  const means = PRIOR.map(P => P.slice(0, 3)); means[4] = [66, 34, 40]; // a deep orange
  const mix = palette({ start: [{ means, p: 1 }], end: [] })(0);
  means.forEach((m, k) => assert.equal(best(llr(...m, 0, { mix })), k));
});
test('fit: the right cube explains the colours better than another one', () => {
  const s = applyAll(solved(), parse("R U2 F' L D B2 R' U")), other = applyAll(s, parse("L2 D' F R")), cells = [...FACES].map(at => ({ at, x: PRIOR[s[HOLDS[5].perm[at]]].slice(0, 3), w: 1 }));
  assert.ok(explain(cells, s, HOLDS[5].perm).score > 1.5 * Math.max(...HOLDS.map(h => explain(cells, other, h.perm).score)));
});
test('fit: hash tells cubes apart', () => assert.notEqual(hash(start), hash(solved())));
test('fit: tidies turns of one axis', () => {
  const at = (s, gap = 0.1) => parse(s).map((move, i) => ({ move, t: i * gap })), show = r => r.map(m => m.move).join(' ');
  assert.equal(show(tidy(at("R U D U D' R"))), 'R U2 R'); assert.equal(show(tidy(at("B' F' B F U"))), 'U'); assert.equal(show(tidy(at('U U', 1))), 'U U');
});
