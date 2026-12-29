// The trained-model reader's search, on made-up readings (no video or model files needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FACE_MOVES, applyAll, canonical, isSolved, scramble, solved } from '../public/cube.js';
import { DEFAULTS, decode, face, sequences, tidy } from '../reader/model/decode.mjs';

const random = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const names = ms => ms.map(m => m.move);

/** A made-up solve: three faces seen per frame, some stickers misread, some hidden, some faces complete nonsense. */
function simulate(seed, { turns = 24, wrong = 0.1, hidden = 0.15, nonsense = 0.12, blind = null } = {}) {
  const r = random(seed), moves = scramble(turns, r), inv = m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'");
  const start = applyAll(solved(), moves.map(inv).reverse()), out = [], at = moves.map((_, i) => 0.6 + i * 0.4);
  for (let t = 0; t < 0.6 + turns * 0.4 + 0.5; t += 1 / 15) {
    const s = applyAll(start, moves.filter((_, i) => at[i] <= t)), view = t < 5 ? [0, 1, 2] : [0, 2, 4];
    if (blind && t > blind[0] && t < blind[1]) { out.push({ t, moved: true, faces: [] }); continue; }
    const faces = view.map(f => { const lost = r() < nonsense; return face(f, Array.from({ length: 9 }, (_, i) => {
      if (r() < hidden) return null;
      const c = lost || r() < wrong ? Math.floor(r() * 6) : s[f * 9 + i];
      return Array.from({ length: 6 }, (_, k) => (k === c ? 0.8 : 0.04));
    })); });
    out.push({ t, moved: true, faces });
  }
  return { start, moves, at, readings: out };
}
const small = { ...DEFAULTS, beam: 200, deep: 10 };

test('finds the turns through misread, hidden and nonsense faces', () => {
  const s = simulate(7), r = decode(s.start, s.readings, small);
  assert.ok(r.joined); assert.ok(isSolved(applyAll(s.start, names(r.moves))));
  assert.equal(canonical(names(r.moves)), canonical(s.moves));
  r.moves.forEach((m, i) => assert.ok(Math.abs(m.t - s.at[i]) < 0.6, `${m.move} at ${m.t}, really ${s.at[i]}`));
});

test('joins across a short stretch nobody saw', () => {
  const s = simulate(11, { blind: [4.1, 5.3] }), r = decode(s.start, s.readings, small);
  assert.ok(r.joined); assert.equal(canonical(names(r.moves)), canonical(s.moves));
});

test('reports a gap instead of inventing turns when too much is unseen', () => {
  const s = simulate(5, { turns: 30, blind: [3.1, 9.3] }), r = decode(s.start, s.readings, small);
  assert.equal(r.joined, false); assert.ok(r.startTo < r.endFrom);
  assert.deepEqual(names(r.start).slice(0, 5), s.moves.slice(0, 5)); assert.deepEqual(names(r.end).slice(-5), s.moves.slice(-5));
  assert.deepEqual(r.moves, [...r.start, ...r.end]);
});

test('no turn while the picture stays still', () => {
  const s = simulate(3, { turns: 6 }); s.readings.forEach((x, i) => { if (i) x.moved = false; });
  const r = decode(s.start, s.readings, small), t1 = s.readings.at(-1).t;
  assert.ok(!r.joined && r.moves.every(m => m.t <= s.readings[0].t || m.t >= t1), 'turns only before the first frame or after the last');
});

test('tidy merges and cancels turns of one axis', () => {
  const m = text => text.split(' ').map((move, t) => ({ move, t }));
  assert.deepEqual(names(tidy(m("U R L' R' L U2 F"))), ["U'", 'F']);
  assert.deepEqual(names(tidy(m('R L R'))).sort(), ['L', 'R2']);
  assert.equal(sequences(1).length, FACE_MOVES.length + 9);
});
