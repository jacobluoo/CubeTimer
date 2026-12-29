// Which turns a solve keeps when the trained model has read it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAll, solved } from '../public/cube.js';
import { modelTurns, takeModel } from '../public/turns.js';

const list = text => text.split(' ').map((move, t) => ({ move, t })), names = ms => ms.map(m => m.move).join(' ');
const startState = Array.from(applyAll(solved(), ["U'", "R'"])); // R U solves it
const solve = (moves, extra = {}) => ({ startState, detected: { moves: list('F D') }, moves: list(moves), ...extra });
const read = (moves, joined = true) => ({ joined, moves: list(moves) });

test('turns: what the model read replaces the turns of the older tracking', () => {
  const s = solve('F D'); takeModel(s, read('R U')); assert.equal(names(s.moves), 'R U'); assert.equal(s.detected.by, 'model'); assert.equal(names(modelTurns(s)), 'R U');
});
test('turns: edits survive, and the turns of the model stay available', () => {
  const s = solve('F D L'); takeModel(s, read('R U')); assert.equal(names(s.moves), 'F D L'); assert.equal(names(modelTurns(s)), 'R U');
});
test('turns: an incomplete reading does not replace turns that solve the scramble', () => {
  const s = solve('R U', { detected: { moves: list('R U') } }); takeModel(s, read('R', false)); assert.equal(names(s.moves), 'R U');
});
test('turns: an incomplete reading is still better than turns that do not solve it; an empty one is not', () => {
  const s = solve('F D'); takeModel(s, read('R', false)); assert.equal(names(s.moves), 'R');
  const e = solve('F D'); takeModel(e, { joined: false, moves: [] }); assert.equal(names(e.moves), 'F D');
});
test('turns: reading a solve again replaces the first reading', () => { const s = solve('F D'); takeModel(s, read('R', false)); takeModel(s, read('R U')); assert.equal(names(s.moves), 'R U'); });
test('turns: without a reading there are none of the model', () => { assert.equal(modelTurns(solve('F D')), null); assert.equal(modelTurns(solve('F D', { readings: { model: { error: 'x' } } })), null); });
