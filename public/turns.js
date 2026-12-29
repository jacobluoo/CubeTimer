// Which turns a solve keeps: those the trained model read, unless they were edited.
import { applyAll, isSolved } from './cube.js';
import { asHeld } from './held.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const asMade = (moves, seen) => (seen?.length && moves.length ? asHeld(moves, seen) : moves); // written the way the cube was held
const edited = s => !same(s.moves, s.detected.moves) && !same(s.moves, asMade(s.detected.moves, s.seen));

/** The turns as the model read them, or null. */
export const modelTurns = s => (s.readings?.model?.moves?.length ? asMade(s.readings.model.moves, s.seen) : null);

/** Keeps a reading of the model with a solve and uses its turns, unless yours are edited or already complete.
 *  seen: how the cube was held, for held.js. */
export function takeModel(solve, reading, seen) {
  const solves = isSolved(applyAll(Uint8Array.from(solve.startState), solve.moves.map(m => m.move))), keep = edited(solve) || !reading.moves.length || (!reading.joined && solves);
  solve.readings = { ...solve.readings, model: reading }; if (seen?.length) solve.seen = seen;
  if (keep) return;
  solve.detected = { moves: reading.moves, by: 'model' }; solve.moves = modelTurns(solve); solve.held = !!solve.seen?.length;
}
