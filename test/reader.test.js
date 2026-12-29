import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from '../reader/join.mjs';

const n = (state, total, a, b, moves) => ({ state, total, score: total, a, b, moves: moves.map(([move, t]) => ({ move, t })) });
test('new reader: joins the two directions at a shared state', () => {
  const r = join([n('X', 9, 1, 2, [['R', 0.5]]), n('Y', 5, 3, 4, [['R', 0.5], ['U', 2.5]])], [n('Q', 8, 9, 7, [['F', 9.5]]), n('Y', 4, 4.2, 3.1, [['F', 5]])]);
  assert.ok(r.joined); assert.equal(r.moves.map(m => m.move).join(' '), 'R U F');
});
test('new reader: keeps a gap when they do not meet', () => {
  const r = join([n('X', 9, 1, 2, [['R', 0.5]])], [n('Q', 8, 9, 7, [['F', 9.5]])]);
  assert.ok(!r.joined); assert.deepEqual([r.startTo, r.endFrom], [2, 7]);
});
test('new reader: overlapping disagreeing paths are cut in the middle', () => {
  const r = join([n('X', 9, 1, 8, [['R', 1], ['U', 7]])], [n('Q', 8, 9, 2, [['L', 3], ['F', 9]])]);
  assert.equal(r.moves.map(m => m.move).join(' '), 'R F');
});
