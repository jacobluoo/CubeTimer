// Following the scramble and noticing the first turn, on made-up readings with misread, hidden and nonsense faces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAll, scramble, solved } from '../public/cube.js';
import { face } from '../reader/model/decode.mjs';
import { followScramble, firstTurn, solvedFrom } from '../reader/live/follow.mjs';
import { rng } from '../test-support/synthetic.js';

const VIEWS = [[0, 1, 2], [0, 2, 4], [0, 4, 5], [0, 5, 1], [3, 1, 2], [3, 4, 5]];
/** Frames from t0 to t1 of a cube on which `turns` [{ move, t }] are made (each takes 0.12 s, during which nothing is read). */
function* film(start, turns, t0, t1, { fps = 30, wrong = 0.06, hidden = 0.2, nonsense = 0.05, regrip = 2, random }) {
  let view = VIEWS[0], next = t0 + regrip;
  for (let k = 0; t0 + k / fps < t1; k++) {
    const t = t0 + k / fps, s = applyAll(start, turns.filter(m => m.t + 0.12 <= t).map(m => m.move)), moving = turns.some(m => t > m.t && t < m.t + 0.12);
    if (t > next) { view = VIEWS[Math.floor(random() * 6)]; next += regrip * (0.5 + random()); }
    const looks = moving ? [] : [0, 1, 2].flatMap(() => view.map(f => { const lost = random() < nonsense; return face(f, Array.from({ length: 9 }, (_, i) => {
      if (random() < hidden) return null;
      const c = lost || random() < wrong ? Math.floor(random() * 6) : s[f * 9 + i]; return Array.from({ length: 6 }, (_, j) => (j === c ? 0.8 : 0.04));
    })); }));
    yield { t, faces: looks, share: 3 ** -0.7 };
  }
}
const every = (moves, t0, gap) => moves.map((move, i) => ({ move, t: t0 + i * gap }));

test('follow: ticks off a scramble turn by turn and is ready only at the end', () => {
  for (const seed of [1, 2, 3]) {
    const random = rng(seed), moves = scramble(25, random), turns = every(moves, 1, 0.5), f = followScramble(moves); let ready = null, far = 0, wrong = 0;
    for (const r of film(solved(), turns, 0, 16, { random })) {
      const x = f(r), really = turns.filter(m => m.t <= r.t).length; far = Math.max(far, x.step - really); if (x.wrong) wrong++;
      if (r.t > 1.4 && r.t < 13) assert.ok(really - x.step <= 2, `at ${r.t.toFixed(2)}: step ${x.step}, really ${really}`);
      if (x.ready) ready ??= r.t;
    }
    assert.ok(far <= 0, 'never ahead'); assert.equal(wrong, 0); assert.ok(ready > turns.at(-1).t && ready < turns.at(-1).t + 1.5, `ready at ${ready}`);
  }
});
test('follow: names a wrong turn, and carries on once it is undone', () => {
  const random = rng(5), moves = "R U F2 L D' B U2 R'".split(' '), done = "R U F2 L' L L D' B U2 R'".split(' '), turns = every(done, 1, 1.2), f = followScramble(moves), seen = new Set(); let last;
  for (const r of film(solved(), turns, 0, 15, { random })) { last = f(r); if (last.wrong) seen.add(`${last.step}:${last.wrong}`); }
  assert.deepEqual([...seen], ["3:L'"]); assert.ok(last.ready);
});
test('follow: a half turn made in two quarters is not a mistake, nor are opposite faces in the other order', () => {
  const random = rng(6), f = followScramble("U2 R L F D2 B".split(' ')); let last, wrong = 0;
  for (const r of film(solved(), every("U U L R F D D B".split(' '), 1, 1.2), 0, 12, { random })) { last = f(r); wrong += !!last.wrong; }
  assert.equal(wrong, 0); assert.ok(last.ready);
});
test('follow: a cube scrambled beforehand counts only once all six faces were seen', () => {
  const random = rng(7), moves = scramble(25, random), f = followScramble(moves), s = applyAll(solved(), moves); let ready = null; const seen = new Set();
  for (const r of film(s, [], 0, 25, { random, regrip: 1 })) { r.faces.forEach(x => seen.add(x.centre)); if (f(r).ready) { ready = r.t; break; } }
  assert.ok(ready !== null); assert.equal(seen.size, 6);
});

test('first turn: is noticed quickly and timed from when it was made, for every kind of turn', () => {
  const late = [], off = [];
  ['U', "U'", 'U2', 'R', "R'", 'R2', 'F', "F'", 'F2', 'D', "D'", 'D2', 'L', "L'", 'L2', 'B', "B'", 'B2'].forEach((move, i) => {
    const random = rng(100 + i), s = applyAll(solved(), scramble(25, random)), at = 5 + random(), f = firstTurn(s); let began = null;
    for (const r of film(s, every([move, "R", "U'"], at, 0.3), 0, at + 3, { random })) { const x = f(r); if (x.began !== null) { began = x.began; late.push(r.t - at); break; } }
    assert.ok(began !== null, `${move} missed`); off.push(Math.abs(began - at)); assert.ok(Math.abs(began - at) < 0.2, `${move}: ${began} really ${at}`);
  });
  late.sort((a, b) => a - b); assert.ok(late[9] < 0.45, `usually noticed after ${late[9]}`);
});
test('first turn: ten minutes of turning the cube over in the hands never start the clock', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const random = rng(200 + seed), s = applyAll(solved(), scramble(25, random)), f = firstTurn(s); let armed = false;
    for (const r of film(s, [], 0, 120, { random, regrip: 1, fps: 15, wrong: 0.1, nonsense: 0.12 })) { const x = f(r); armed ||= x.armed; assert.equal(x.began, null, `false start at ${r.t}, seed ${seed}`); }
    assert.ok(armed);
  }
});
test('end: is the first frame that shows the last turn done, never earlier, also when hands hid the cube', () => {
  for (let seed = 1; seed <= 20; seed++) for (const hidden of [0, 0.4]) {
    const random = rng(300 + seed), moves = scramble(6, random), start = applyAll(solved(), moves.map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'")).reverse()), at = 3, turns = every(moves, at - 5 * 0.4, 0.4);
    const frames = [...film(start, turns, 0, 5, { random, regrip: 9 })].map(r => (r.t > at - 0.1 && r.t < at + 0.12 + hidden ? { ...r, faces: [] } : r));
    const got = solvedFrom(frames, start, moves.map((move, i) => ({ move, t: turns[i].t })));
    assert.ok(got >= at + 0.11 && got < at + 0.12 + hidden + 0.15, `seed ${seed}, hidden ${hidden}: ${got}`);
  }
});
test('end: is not too early when the search put the last turns too early', () => {
  const off = [];
  for (let seed = 1; seed <= 60; seed++) {
    const random = rng(700 + seed), moves = scramble(10, random), start = applyAll(solved(), moves.map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'")).reverse()), turns = every(moves, 1, 0.3), at = turns.at(-1).t;
    const frames = [...film(start, turns, 0, at + 1.5, { random, regrip: 9, wrong: 0.15, hidden: 0.35, nonsense: 0.2 })];
    off.push(solvedFrom(frames, start, turns.map((m, i) => (i > 6 ? { ...m, t: m.t - 0.8 + i * 0.01 } : m))) - (at + 0.12));
  }
  off.sort((a, b) => a - b); assert.ok(off[0] > -0.01 && off.at(-1) < 0.25, `from ${off[0].toFixed(2)} to ${off.at(-1).toFixed(2)} s`);
});
/** The same film, but from t0 to t1 one face looks as if `move` had been made (glare), and a hand covers the other face it would change. */
function* misled(start, move, side, covered, t0, t1, end, random) {
  const real = film(start, [], 0, end, { random, regrip: 99 }), other = film(applyAll(start, [move]), [], 0, end, { random, regrip: 99 });
  for (const r of real) { const o = other.next().value; yield r.t < t0 || r.t > t1 ? r : { ...r, faces: [...r.faces.filter(f => f.centre !== side && f.centre !== covered), ...o.faces.filter(f => f.centre === side)] }; }
}
test('first turn: one face misread the same way for a second does not start the clock', () => {
  for (const [i, [move, side, covered]] of [['D', 1, 2], ['D', 2, 1], ['L', 0, 2], ['L', 2, 0], ['B', 0, 1], ['B', 1, 0]].entries()) {
    const random = rng(400 + i), s = applyAll(solved(), scramble(25, random)), f = firstTurn(s);
    for (const r of misled(s, move, side, covered, 4, 5, 8, random)) assert.equal(f(r).began, null, `${move} on face ${side}: false start at ${r.t}`);
  }
});
test('first turn: is still noticed when only one face can be seen', () => {
  const random = rng(500), s = applyAll(solved(), scramble(25, random)), f = firstTurn(s); let began = null;
  for (const r of film(s, [{ move: 'U', t: 5 }], 0, 9, { random, regrip: 99 })) began = f({ ...r, faces: r.faces.filter(x => x.centre === 1) }).began;
  assert.ok(began !== null && Math.abs(began - 5) < 0.3, `began ${began}`);
});
const SLICES = [["R", "L'"], ["F'", 'B'], ['U', "D'"], ['R2', 'L2']];
test('first turn: turning the whole cube, misread as a turned middle layer, does not start the clock', () => {
  for (const [i, slice] of SLICES.entries()) { // the reader briefly takes the cube to be held another way, which looks like a slice
    const random = rng(600 + i), s = applyAll(solved(), scramble(25, random)), f = firstTurn(s), other = film(applyAll(s, slice), [], 0, 9, { random });
    for (const r of film(s, [], 0, 9, { random })) { const o = other.next().value; assert.equal(f(r.t > 4 && r.t < 4.5 ? o : r).began, null, `${slice} at ${r.t}`); }
  }
});
test('first turn: a solve that opens with a middle layer starts on the next face turn, timed from the middle layer', () => {
  for (const [i, slice] of SLICES.entries()) {
    const random = rng(620 + i), s = applyAll(solved(), scramble(25, random)), f = firstTurn(s), next = 'URF'[['U', 'R', 'F'].findIndex(x => !slice[0].startsWith(x) && !slice[1].startsWith(x))]; let began = null;
    for (const r of film(s, [...slice.map(move => ({ move, t: 5 })), { move: next, t: 5.3 }], 0, 7, { random })) began = f(r).began;
    assert.ok(began !== null && Math.abs(began - 5) < 0.2, `${slice}: ${began}`);
  }
});
test('first turn: time from before the turn is never counted, even with one face in view', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const random = rng(1999 + seed), s = applyAll(solved(), scramble(25, random)), at = 6 + random(), f = firstTurn(s); let began = null;
    for (const r of film(s, every(scramble(12, random), at, 0.3), 0, at + 4, { random })) began = f({ ...r, faces: r.faces.filter(x => x.centre === r.faces[0].centre) }).began;
    assert.ok(began === null || began > at - 1, `seed ${seed}: ${(began - at).toFixed(2)} s from the turn`);
  }
});
test('first turn: does not count before the scrambled cube itself was seen', () => {
  const random = rng(9), s = applyAll(solved(), scramble(25, random)), f = firstTurn(s);
  for (const r of film(solved(), [], 0, 10, { random })) { const x = f(r); assert.equal(x.began, null); assert.equal(x.armed, false); }
});
