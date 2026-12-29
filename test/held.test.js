// Whole-cube rotations, slices and wide turns put back from how the cube was seen (made-up orientations, no video).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FACES, MOVES, applyAll, isSolved, parse, rotate, scramble, solved } from '../public/cube.js';
import { HOLDS, angle, asHeld, isRotation, nearest, tilts } from '../public/held.js';

const random = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const spin = (m, axis, a) => { const c = [0, 1, 2].map(j => rotate([m[j], m[3 + j], m[6 + j]], axis, a)); return [0, 1, 2].flatMap(r => c.map(v => v[r])); };
/** Films `text` being done: the turns as a reader names them (by centre colour) and how the cube is turned in each frame. */
function film(text, { yaw = 25, pitch = 35, noise = 12, slip = null, every = 0.4, seed = 3 } = {}) {
  const r = random(seed), moves = [], seen = []; let m = [1, 0, 0, 0, 1, 0, 0, 0, 1], t = 0;
  const film = until => { for (; t < until; t += 1 / 15) {
    let x = m; if (slip && t > slip[0] && t < slip[1]) x = spin(x, 1, Math.PI / 2);
    x = spin(spin(x, 1, Math.PI + yaw * Math.PI / 180), 0, pitch * Math.PI / 180);
    for (const a of [0, 1, 2]) x = spin(x, a, (r() - 0.5) * 2 * noise * Math.PI / 180);
    seen.push({ t, m: x });
  } };
  film(0.8);
  for (const name of parse(text)) {
    const { axis, layers, angle } = MOVES[name], centre = p => FACES[[[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]].findIndex(n => [0, 1, 2].every(k => Math.round(m[k * 3] * n[0] + m[k * 3 + 1] * n[1] + m[k * 3 + 2] * n[2]) === p[k]))];
    const core = layers.includes(0); // the centres go along, so the outer layers left behind seem to turn the other way
    for (const side of [1, -1]) if (layers.includes(side) !== core) {
      const p = [0, 0, 0]; p[axis] = side; const q = Math.round((core ? -angle : angle) * -side / (Math.PI / 2)); moves.push({ move: centre(p) + ['', '', '2', "'"][(q + 4) % 4], t });
    }
    if (core) m = spin(m, axis, angle);
    film(t + every);
  }
  return { moves, seen };
}
const text = ms => ms.map(m => m.move).join(' ');
const same = (a, b) => isSolved(applyAll(applyAll(solved(), a), b.map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] + m.slice(1, -1) : m + "'")).reverse()));

test('there are 24 holds, each reached by at most two rotations', () => {
  assert.equal(HOLDS.length, 24); assert.ok(HOLDS.every(h => h.how.length <= 2));
});

test('puts rotations, slices and wide turns back', () => {
  for (const want of ["R U R' y' R U' R' U F", "R U M2 U M2 U2 M2 U M2", "R' U M U2 M' U R", "U Fw R U R' U' Fw' U R", "x' R U' R D2 R' U R x U R U'", "R U2 Rw U R' U' Rw' F R"]) {
    const { moves, seen } = film(want, { every: 0.7 }), got = asHeld(moves, seen);
    assert.equal(text(got), want);
  }
});

test('starts in the hold the solve began in', () => {
  const { moves, seen } = film("x2 y R U R' U' F"), late = seen.filter(f => f.t > 1.7).map(f => ({ ...f, t: f.t - 1.7 }));
  const got = asHeld(moves.map(m => ({ ...m, t: m.t - 1.7 })), late), n = got.findIndex(m => !isRotation(m.move));
  assert.equal(text(got.slice(n)), "R U R' U' F"); assert.ok(got.slice(0, n).every(m => m.t === 0));
  assert.ok(same(got.slice(0, n).map(m => m.move).concat('R'), ['x2', 'y', 'R']));
});

test('ignores a short misreading of the orientation', () => {
  const want = "R U R' U' F' U F R", { moves, seen } = film(want, { slip: [2, 2.4] });
  assert.equal(text(asHeld(moves, seen)), want);
});

test('never changes what the turns do to the cube, whatever was seen', () => {
  const r = random(9);
  for (let n = 0; n < 5; n++) {
    const names = scramble(30, r), moves = names.map((move, i) => ({ move, t: 0.5 + i * 0.2 }));
    const seen = Array.from({ length: 100 }, (_, i) => ({ t: i / 15, m: nearest(Array.from({ length: 9 }, () => r() - 0.5)) })); // nonsense
    const inverse = [...names].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"));
    assert.ok(isSolved(applyAll(applyAll(solved(), inverse), asHeld(moves, seen).map(m => m.move))));
  }
});

test('without orientations the turns stay as they are', () => {
  const moves = [{ move: 'R', t: 1 }]; assert.equal(asHeld(moves, undefined), moves); assert.equal(asHeld(moves, []), moves);
});

test('the replay leans the way the cube did, and stays upright where nothing fits', () => {
  const { moves, seen } = film("R U R' y U F U'", { noise: 0 }), upright = [1, 0, 0, 0, 1, 0, 0, 0, 1], got = asHeld(moves, seen);
  const leaning = seen.map(f => ({ ...f, m: f.t > 2.4 ? spin(f.m, 2, 0.4) : f.m })), at = tilts(got, leaning); // rolls 23 degrees near the end
  const change = angle(at(1), at(3)); assert.ok(change > 15 && change < 30, `leaned ${change}`);
  assert.ok(angle(tilts(got, seen)(99), upright) < 1);
});
