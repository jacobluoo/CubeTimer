import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAll, isSolved, parse, scramble, solved } from '../public/cube.js';
import { shortestCrosses } from '../public/cross.js';
import { OLLS } from '../public/olls.js';
import { PLLS, ollCase, steps, topSolved } from '../public/steps.js';
import { ollHint, pairHint, pairWays, pllHint, stateBefore } from '../public/suggest.js';
import { rng } from '../test-support/synthetic.js';

const inv = ms => [...ms].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"));
const right = (s, pos) => pos.every(i => s[i] === s[Math.floor(i / 9) * 9 + 4]);
const CROSS = [28, 30, 32, 34, 25, 16, 43, 52], SLOTS = [[29, 26, 15, 23, 12], [27, 24, 44, 21, 41], [33, 42, 53, 39, 50], [35, 17, 51, 14, 48]];
const slots = s => (right(s, CROSS) ? SLOTS.filter(k => right(s, k)).length : -1);
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const solve = (...texts) => { const moves = texts.flatMap(parse), start = applyAll(solved(), inv(moves)); return { start, list: steps(start, moves) }; };
const phase = ({ start, list }, name) => { const own = list.filter(s => s.phase === name); return [stateBefore(start, list, own[0]), own]; };

test('all 57 OLLs are there, each a different case, and each turns the whole top', () => {
  const seen = new Set();
  for (const [n, text] of Object.entries(OLLS)) { const s = applyAll(solved(), inv(parse(text))); assert.equal(ollCase(s), n); assert.ok(topSolved(applyAll(s, parse(text)))); seen.add(ollCase(s)); }
  assert.equal(seen.size, 57);
});
test('random cubes: cross, then pairs, then OLL and PLL can all be finished with suggestions', () => {
  const random = rng(8), lengths = [];
  for (let k = 0; k < 25; k++) {
    let s = applyAll(solved(), scramble(25, random)); s = applyAll(s, shortestCrosses(s)[0]);
    for (let had = slots(s); had < 4; had = slots(s)) {
      const ways = pairWays(s); assert.equal(ways.length, 4 - had);
      for (const w of ways) assert.ok(slots(applyAll(s, [...w.spin, ...w.moves])) > had, w.moves.join(' ')); // now and then two at once
      const w = ways.at(-1); lengths.push(w.moves.length); s = applyAll(s, [...w.spin, ...w.moves]);
    }
    const two = { colour: s[31], name: '', turns: [{ move: 'R' }] }, oll = ollHint(s, [two, two]);
    if (oll) s = applyAll(s, oll.moves); assert.ok(topSolved(s));
    const pll = pllHint(s, [two, two]); s = applyAll(s, pll ? pll.moves : []);
    assert.ok(['', 'U', 'U2', "U'"].some(m => isSolved(applyAll(s, m ? [m] : [])))); // no PLL left: at most a turn of the top
  }
  assert.ok(Math.max(...lengths) <= 12, `${Math.max(...lengths)}`);
});
test('known pairs get the usual inserts', () => {
  for (const text of ["R U R'", "R U' R'", "F' U' F", "U R U' R'", "R' F R F'", "U' R U' R' U R U R'", "R U R' U' R U R' U' R U R'"]) {
    const s = applyAll(solved(), inv(parse(text))), [w] = pairWays(s); assert.ok(w.moves.length <= parse(text).length, `${text}: ${w.moves.join(' ')}`);
  }
});
test('a wasteful pair gets a shorter insert, a good one gets none', () => {
  const bad = solve("U2 U2 R U R'", T), [before, own] = phase(bad, 'F2L'), h = pairHint(before, own[0]);
  assert.deepEqual([h.kind, h.used, h.moves.join(' ')], ['pair', 5, "R U R'"]); assert.equal(slots(applyAll(h.state, h.moves)), 4);
  const good = solve("R U R'", T); assert.equal(pairHint(...((b, o) => [b, o[0]])(...phase(good, 'F2L'))), null);
});
test('two-look OLL gets one algorithm; one-look gets none', () => {
  const [before, own] = phase(solve("F R U R' U' F'", "U R U R' U R U2 R'", T), 'OLL'), h = ollHint(before, own);
  assert.equal(h.kind, 'one'); assert.equal(h.used, 14); assert.ok(topSolved(applyAll(h.state, h.moves)));
  assert.equal(ollHint(...phase(solve(OLLS[33], T), 'OLL')), null);
});
test('two PLLs get one; one PLL gets none; works in any hold', () => {
  for (const hold of ['', 'x2', "z y"]) {
    const [before, own] = phase(solve(hold, OLLS[27], T, `U ${PLLS['U perm (a)']}`), 'PLL'), h = pllHint(before, own);
    assert.equal(own.length, 2); assert.equal(h.kind, 'one'); assert.ok(isSolved(applyAll(h.state, h.moves)));
  }
  assert.equal(pllHint(...phase(solve(OLLS[27], `U ${T} U2`), 'PLL')), null);
});
