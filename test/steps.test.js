import test from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, parse, scramble } from '../public/cube.js';
import { ALGS } from '../public/algs.js';
import { PLLS, steps } from '../public/steps.js';

const inv = ms => [...ms].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"));
/** Steps of a solve made of these parts, as [phase, name, turns]. */
const split = (...texts) => splitMoves(texts.flatMap(parse));
const splitMoves = moves => {
  const start = applyAll(solved(), inv(moves));
  const st = steps(start, moves);
  assert.equal(st[0].from, 0); assert.equal(st.at(-1).to, moves.length);
  st.forEach((s, i) => { if (i) assert.equal(s.from, st[i - 1].to); }); // no turn is lost or counted twice
  return st.map(s => [s.phase, s.name, s.turns.map(m => (m.unseen ? `(${m.move})` : m.move)).join(' ')]);
};
const lastLayer = (...texts) => split(...texts).filter(s => s[0] === 'OLL' || s[0] === 'PLL');
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";

test('turns that do not solve the cube have no steps', () => {
  assert.equal(steps(applyAll(solved(), scramble()), []), null);
  assert.equal(steps(applyAll(solved(), ['R']), ['R']), null);
});
test('cross, four pairs, two-look OLL and PLL, with rotations between', () => {
  const parts = ["R' D F2 L D'", "y U R U' R'", "U' L' U L", "y' U2 R U R'", "U L' U' L", "F R U R' U' F'", "U R U R' U R U2 R'", `U' ${T} U`];
  const st = split(...parts);
  assert.deepEqual(st.slice(-3), [['OLL', 'Line', parts[5]], ['OLL', 'Sune', parts[6]], ['PLL', 'T perm', parts[7]]]);
  assert.equal(st[0][0], 'Cross'); assert.ok(st.slice(1, -3).every(s => s[0] === 'F2L'));
});
test('a pair ends when the next slot is solved', () => {
  const pairs = ["R U R'", "U' L' U' L", "y2 U R U R'", "U L' U' L"];
  assert.deepEqual(split(...pairs, T).filter(s => s[0] === 'F2L'), pairs.map((p, i) => ['F2L', `Pair ${i + 1}`, parse(p).join(' ')]));
});
test('all 21 PLLs are one algorithm with their own name, from every side and in every hold', () => {
  assert.equal(Object.keys(PLLS).length, 21);
  for (const [name, text] of Object.entries(PLLS)) for (const pre of ['', 'U', "y U'", 'y2', 'x2', 'z U', "x'"])
    assert.deepEqual(lastLayer(pre, text, 'U').map(s => s.slice(0, 2)), [['OLL', 'Skipped'], ['PLL', name]], `${pre} ${name}`);
});
test('G perms: (a) undoes (b), (c) undoes (d)', () => {
  for (const [p, q] of ['ab', 'ba', 'cd', 'dc']) assert.equal(lastLayer(inv(parse(PLLS[`G perm (${p})`])).join(' '))[1][1], `G perm (${q})`);
});
test('other algorithms for the same PLL get the same name', () => {
  assert.equal(lastLayer("R U' R U R U R U' R' U' R2")[1][1], 'U perm (a)');
  assert.equal(lastLayer("M2 U2 M U M2 U M2 U M")[1][1], 'Z perm');
});
test('the OLLs on the Learn tab are named', () => {
  for (const a of ALGS.filter(a => a.group === 'Last layer: turn the pieces'))
    for (const pre of ['', 'U', "y'"]) assert.deepEqual(lastLayer(pre, a.text, T)[0].slice(0, 2), ['OLL', a.name]);
});
test('a skipped PLL keeps the last turn of the top', () =>
  assert.deepEqual(lastLayer("R U R' U R U2 R'", 'U'), [['OLL', 'Sune', "R U R' U R U2 R'"], ['PLL', 'Skipped', 'U']]));

/** Turns of the same face after each other become one, or none, as the reader sees them. */
const merge = moves => moves.reduce((out, m) => {
  const p = out.at(-1), n = x => (x.endsWith('2') ? 2 : x.endsWith("'") ? 3 : 1);
  if (!p || p[0] !== m[0] || p.includes('w') !== m.includes('w')) return [...out, m];
  const k = (n(p) + n(m)) % 4, base = m.replace(/[2']/g, ''); return [...out.slice(0, -1), ...(k ? [base + ['', '', '2', "'"][k]] : [])];
}, []);
test('a real solve: Pi shape and T perm share an R2', () => {
  const st = splitMoves(parse("U2 R U2 R2 U' R2 U' R2 U2 R2 U R' U' R' F R2 U' R' U' R U R' F' U")).slice(-2);
  assert.deepEqual(st, [['OLL', 'Pi shape', "U2 R U2 R2 U' R2 U' R2 U2 R"], ['PLL', 'T perm', `${T} U`]]);
});
test('turns that cancel between two algorithms', () =>
  assert.deepEqual(splitMoves(merge(parse(`R U R' U R U2 R' ${T}`))).slice(-2), [['OLL', 'Sune', "R U R' U R U2 (R')"], ['PLL', 'T perm', `(R) ${T.slice(2)}`]]));
test('every OLL on the Learn tab before every PLL, with the turns between them run together', () => {
  const wrong = [];
  for (const a of ALGS.filter(a => a.group === 'Last layer: turn the pieces')) for (const [name, text] of Object.entries(PLLS)) {
    if (a.text.endsWith("U' R'") && text.startsWith('R U ')) continue; // two turns on each side cancel: too little is left to tell
    const got = splitMoves(merge([...a.moves, ...parse(text)])).slice(-2).map(s => s[1]);
    if (got[0] !== a.name || got[1] !== name) wrong.push(`${a.name} + ${name}: ${got}`);
  }
  assert.deepEqual(wrong, []);
});
test('the last pair and the algorithm after it run together', () => {
  const st = splitMoves(merge(parse(`U R U2 R' R U R' U R U2 R' U ${T}`)));
  assert.deepEqual(st.slice(-3).map(s => s.slice(0, 2)), [['F2L', 'Pair 4'], ['OLL', 'Sune'], ['PLL', 'T perm']]);
});
test('one-look OLLs stay in one piece', () => {
  for (const text of ["R U R' U R U' R' U' R' F R F'", "F R U R' U' R U R' U' F'", "R U2 R2 F R F' U2 R' F R F'", "R U R' U' R' F R2 U R' U' F'", "Rw U R' U R U2 Rw'", "Rw' U' R U' R' U2 Rw",
    "R U R' U R' F R F' U2 R' F R F'", "R U R2 U' R' F R U R U' F'", "R' U' R' F R F' U R", "F U R U' R2 F' R U R U' R'", "R U2 R' U' R U R' U' R U' R'", "R' F R U R' F' R F U' F'", "Rw U Rw' R U R' U' Rw U' Rw'"]) {
    const st = lastLayer(text).filter(s => s[2].length > 2); assert.equal(st.length, 1, `${text}: ${JSON.stringify(st)}`);
  }
});
test('steps that do not run together are left as they were made', () => {
  const pairs = ["U R U' R'", "R U R'", "U' R U2 R' U R U' R'", "R U' R' U R U' R' U2 R U' R'", "R U R' U' R U R' U' R U R'", "y U' L' U L", "R' F R F' U R U' R'", "R U2 R' U' R U R'"];
  for (const pair of pairs) for (const a of ALGS.filter(a => a.group === 'Last layer: turn the pieces')) for (const text of Object.values(PLLS)) {
    const moves = [pair, 'U', a.text, 'U', text].flatMap(parse), st = steps(applyAll(solved(), inv(moves)), moves);
    if (merge(moves).length !== moves.length) continue;
    assert.ok(st.every(s => s.turns.every(m => !m.half && !m.unseen)), `${pair} | ${a.name} | ${text}`);
  }
});
