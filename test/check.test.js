import test from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, apply, parse, scramble, FACE_MOVES } from '../public/cube.js';
import { ScrambleCheck, isLegal, assemble, diagnose } from '../public/check.js';
import { ROTATIONS } from '../public/vision.js';
import { rng } from '../test-support/synthetic.js';

const random = rng(4), scr = scramble(25, random), want = applyAll(solved(), scr);
// Readings indexed by centre colour, each face in a random rotation, as the camera gives them.
const grids = s => { const g = []; for (let f = 0; f < 6; f++) { const r = ROTATIONS[Math.floor(random() * 4)]; g[s[f * 9 + 4]] = r.map(i => s[f * 9 + i]); } return g; };
const show = (c, s, times, faces = [0, 1, 2, 3, 4, 5]) => { const g = grids(s); for (let k = 0; k < times; k++) for (const f of faces) c.add(f, g[f]); };

test('correct scramble passes however each face is turned', () => { for (let i = 0; i < 5; i++) { const c = new ScrambleCheck(scr); show(c, want, 2); assert.ok(c.ok); } });
test('faces seen while scrambling do not leave a stale result', () => {
  const c = new ScrambleCheck(scr);
  let s = solved();
  for (const m of scr) { show(c, s, 10, [0, 1, 2]); s = apply(s, m); }
  show(c, s, 5); assert.ok(c.ok);
});
test('one to three misread stickers do not fail a correct scramble', () => {
  for (let n = 1; n <= 3; n++) { const g = grids(want); for (let k = 0; k < n; k++) g[k][0] = (g[k][0] + 1) % 6; assert.equal(diagnose(scr, g).kind, 'ok'); }
});
test('a wrong turn is named', () => {
  const inv = m => (m.endsWith('2') ? m[0] : m.endsWith("'") ? m[0] : m + "'");
  for (const i of [0, 7, 24]) {
    const bad = scr.with(i, inv(scr[i])), d = diagnose(scr, grids(applyAll(solved(), bad)));
    assert.equal(d.kind, 'mistake'); assert.match(d.text, new RegExp(`turn ${i + 1} `));
  }
});
test('wrong starting grip is named', () => {
  const d = diagnose(scr, grids(applyAll(solved(), ['x2', ...scr])));
  assert.equal(d.kind, 'mistake'); assert.match(d.text, /yellow on top/);
});
test('mirrored camera is recognised', () => assert.equal(diagnose(scr, grids(want).map(g => [2, 1, 0, 5, 4, 3, 8, 7, 6].map(i => g[i]))).kind, 'mirrored'));
test('an unrelated scramble is recognised as a real but different cube', () => {
  const other = applyAll(solved(), scramble(25, random)), d = diagnose(scr, grids(other));
  assert.equal(d.kind, 'different'); assert.deepEqual(d.state, other);
});
test('red read as orange is blamed on the camera', () => {
  const d = diagnose(scr, grids(want).map((g, f) => g.map((c, i) => (i !== 4 && c === 1 ? 4 : c))));
  assert.equal(d.kind, 'misread'); assert.match(d.text, /orange/);
});
test('legality', () => {
  let s = solved(); for (let i = 0; i < 200; i++) { s = apply(s, FACE_MOVES[Math.floor(random() * 18)]); assert.ok(isLegal(s)); }
  const flipped = s.slice(); [flipped[7], flipped[19]] = [flipped[19], flipped[7]]; assert.ok(!isLegal(flipped)); // UF edge flipped
  assert.ok(assemble(grids(s)).some(t => t.join() === s.join()));
});
test('a face still in view is read again after the cube changes', () => {
  const c = new ScrambleCheck(scr), g = grids(apply(want, 'R'));
  show(c, solved(), 10); for (let k = 0; k < 10; k++) for (let f = 0; f < 6; f++) c.add(f, g[f]);
  assert.equal(c.seen, 6);
});
