// Finds the shortest ways to solve the cross, and the one of them that is easiest to turn.
import { FACE_MOVES, MOVES, STICKERS, apply } from './cube.js';
import { COSTS, isRotation } from './held.js';

// Only the four cross edges matter. Each is followed by its sticker of the cross colour, so 24 places each: a
// position is a number of four digits in base 24. Turns are of faces, so the centres stay where they are.
const isEdge = i => STICKERS[i].pos.filter(v => v === 0).length === 1;
const EDGES = STICKERS.map((_, i) => i).filter(isEdge), DIGIT = new Map(EDGES.map((s, d) => [s, d]));
const partner = i => EDGES.find(j => j !== i && STICKERS[j].pos.join() === STICKERS[i].pos.join());
const DOWN = EDGES.filter(i => i >= 27 && i < 36), SIDES = DOWN.map(i => Math.floor(partner(i) / 9)); // cross on the bottom
const TURNS = FACE_MOVES.map(move => { const to = []; MOVES[move].perm.forEach((was, now) => { if (DIGIT.has(was)) to[DIGIT.get(was)] = DIGIT.get(now); }); return { move, to }; });
const pack = d => ((d[0] * 24 + d[1]) * 24 + d[2]) * 24 + d[3];
const unpack = n => [Math.floor(n / 13824), Math.floor(n / 576) % 24, Math.floor(n / 24) % 24, n % 24];
const turned = (n, { to }) => pack(unpack(n).map(d => to[d]));

let table; // how many turns each position is from a solved cross; made once, when first needed
function distances() {
  if (table) return table;
  table = new Uint8Array(24 ** 4).fill(255);
  let edge = [pack(DOWN.map(i => DIGIT.get(i)))]; table[edge[0]] = 0;
  for (let far = 1; edge.length; far++) {
    const next = [];
    for (const n of edge) for (const t of TURNS) { const m = turned(n, t); if (table[m] === 255) { table[m] = far; next.push(m); } }
    edge = next;
  }
  return table;
}

const effort = moves => moves.reduce((sum, m) => sum + 1 + COSTS.plain[m[0]] + (m.endsWith('2') ? 0.3 : 0), 0);

/** All shortest ways to solve the cross on the bottom of this state, easiest first. R L and L R count as one way. */
export function shortestCrosses(state) {
  const far = distances(), colour = state[31], out = [];
  const start = pack(SIDES.map(f => DIGIT.get(EDGES.find(i => state[i] === colour && state[partner(i)] === state[f * 9 + 4]))));
  (function go(n, moves) {
    if (!far[n]) { out.push(moves); return; }
    for (const t of TURNS) {
      const last = moves.at(-1), m = turned(n, t);
      if (far[m] < far[n] && !(last && MOVES[last].axis === MOVES[t.move].axis && t.move[0] < last[0])) go(m, [...moves, t.move]);
    }
  })(start, []);
  return out.map(moves => ({ moves, cost: effort(moves) })).sort((a, b) => a.cost - b.cost).map(w => w.moves);
}

/**
 * What to say about a cross. start: the state before the solve; step: the Cross step from steps.js.
 * Returns null if there was nothing to solve, or { spin, state, moves, used }: hold the cube as the solver did when they
 * began, do `spin` if the cross is not on the bottom then, and `moves` solve it from `state`. used: the solver's own number of turns.
 */
export function crossHint(start, step) {
  const own = step.turns.filter(m => !m.unseen).map(m => m.move), used = own.filter(m => !isRotation(m)).length;
  if (!used) return null;
  const held = own.slice(0, own.findIndex(m => !isRotation(m))).reduce(apply, start);
  const spin = ['', 'x', "x'", 'x2', 'z', "z'"].find(m => (m ? apply(held, m) : held)[31] === step.colour);
  const state = spin ? apply(held, spin) : held;
  return { spin, state, moves: shortestCrosses(state)[0], used };
}
