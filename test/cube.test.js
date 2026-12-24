import test from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, parse, isSolved, FACE_MOVES, apply, stages, scramble } from '../public/cube.js';

const inv = ms => [...ms].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"));
const str = s => [...s].map(i => 'URFDLB'[i]).join('');

test('known facelet string (Kociemba superflip)', () => {
  const s = applyAll(solved(), parse("U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2"));
  assert.equal(str(s), 'UBULURUFURURFRBRDRFUFLFRFDFDFDLDRDBDLULBLFLDLBUBRBLBDB');
});
test('turn direction', () => { // R brings front stickers up; U brings right stickers to front
  assert.equal(str(apply(solved(), 'R')).slice(0, 9), 'UUFUUFUUF');
  assert.equal(str(apply(solved(), 'U')).slice(18, 27), 'RRRFFFFFF');
});
test('orders and identities', () => {
  for (const m of FACE_MOVES) assert.ok(isSolved(applyAll(solved(), [m, m, m, m])));
  assert.ok(isSolved(applyAll(solved(), Array(6).fill(parse("R U R' U'")).flat())));
  assert.deepEqual(applyAll(solved(), parse("r")), applyAll(solved(), parse('L x')));
  assert.deepEqual(applyAll(solved(), parse('M')), applyAll(solved(), parse("R L' x'")));
});
test('CFOP stages, including through rotations', () => {
  const oll = parse("F R U R' U' F'"), pll = parse("R U R' U' R' F R2 U' R' U' R U R' F'");
  const solve = [...parse('y'), ...oll, ...pll], start = applyAll(solved(), inv([...oll, ...pll]));
  const st = stages(applyAll(start, parse("y'")), solve);
  assert.deepEqual(st.map(s => s[0]), ['Cross', 'F2L', 'OLL', 'PLL']);
  assert.equal(st[3][2], solve.length);
  assert.equal(st[2][2], 1 + oll.length);
  assert.equal(stages(applyAll(solved(), scramble()), []), null);
});
