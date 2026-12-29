import test from 'node:test';
import assert from 'node:assert/strict';
import { FACE_MOVES, MOVES, apply, applyAll, parse, scramble, solved } from '../public/cube.js';
import { crossHint, shortestCrosses } from '../public/cross.js';
import { steps } from '../public/steps.js';
import { rng } from '../test-support/synthetic.js';

const inv = ms => [...ms].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"));
const CROSS = [28, 30, 32, 34, 25, 16, 43, 52]; // the bottom edges: their bottom stickers and their side stickers
const crossed = s => CROSS.every(i => s[i] === s[Math.floor(i / 9) * 9 + 4]);
/** Whether the cross can be solved in at most n turns, by simply trying all of them. */
const within = (s, n, last = '') => crossed(s) || (n > 0 && FACE_MOVES.some(m => m[0] !== last && within(apply(s, m), n - 1, m[0])));

test('every way solves the cross, and all are equally short', () => {
  const random = rng(3); let most = 0;
  for (let k = 0; k < 200; k++) {
    const s = applyAll(solved(), scramble(25, random)), ways = shortestCrosses(s); most = Math.max(most, ways[0].length);
    assert.ok(ways.length); for (const w of ways) { assert.equal(w.length, ways[0].length); assert.ok(crossed(applyAll(s, w))); }
  }
  assert.ok(most >= 6 && most <= 8, `${most}`); // no cross needs more than 8 turns
});
test('nothing shorter exists', () => {
  const random = rng(5);
  for (let k = 0; k < 40; k++) {
    const s = applyAll(solved(), scramble(1 + k % 5, random)), n = shortestCrosses(s)[0].length;
    assert.ok(n <= 1 + k % 5); if (n) assert.ok(!within(s, n - 1));
  }
});
test('turns of opposite faces are listed in one order only', () => {
  for (const w of shortestCrosses(applyAll(solved(), ['R', 'L']))) w.forEach((m, i) => { if (i) assert.ok(MOVES[m].axis !== MOVES[w[i - 1]].axis || m[0] > w[i - 1][0]); });
});

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const hint = (...texts) => { const moves = texts.flatMap(parse), start = applyAll(solved(), inv(moves)); return crossHint(start, steps(start, moves)[0]); };
test('a wasteful cross gets a shorter one, held the way the solver began', () => {
  for (const hold of ['', 'x2', "z y'"]) { // the solve starts with these rotations
    const h = hint(hold, "R U U' R D R' F D' F2", "R U R'", T);
    assert.equal(h.spin, ''); assert.ok(h.moves.length < h.used, `${hold}: ${h.moves}`); assert.ok(crossed(applyAll(h.state, h.moves)));
  }
});
test('a cross that is not on the bottom gets a rotation first', () => {
  const h = hint("L F' U R", "x2", "R U R'", T); // made on top, then turned over
  assert.equal(h.spin, 'x2'); assert.ok(crossed(applyAll(h.state, h.moves)));
});
