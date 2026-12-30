// Splits a solve into its steps: cross, each pair, and every algorithm of the last layer.
// It looks at what is solved after each turn, not at which turns were made, so any algorithm works. Lists only give names.
import { FACE_MOVES, NORMALS, STICKERS, apply, applyAll, isSolved, parse, solved } from './cube.js';
import { ALGS } from './algs.js';
import { OLLS } from './olls.js';

// ---------- what is solved, for a cross on each of the six faces ----------
const all = STICKERS.map((_, i) => i), dot = (a, b) => a.reduce((t, v, k) => t + v * b[k], 0);
const zeros = p => p.filter(v => v === 0).length;
const parts = NORMALS.map(n => ({
  cross: all.filter(i => dot(STICKERS[i].pos, n) === 1 && zeros(STICKERS[i].pos) === 1),
  // A slot is a corner beside the cross and the edge above it.
  slots: [...new Set(all.map(i => STICKERS[i].pos).filter(p => dot(p, n) === 1 && !zeros(p)).map(p => p.join()))].map(k => {
    const corner = k.split(',').map(Number), edge = corner.map((v, i) => (n[i] ? 0 : v)).join();
    return all.filter(i => [k, edge].includes(STICKERS[i].pos.join()));
  }),
  top: all.filter(i => dot(STICKERS[i].n, n) === -1),
}));
const right = (s, list) => list.every(i => s[i] === s[Math.floor(i / 9) * 9 + 4]);
const faceOf = (s, colour) => NORMALS.findIndex((_, f) => s[f * 9 + 4] === colour);
const crossDone = (s, colour) => right(s, parts[faceOf(s, colour)].cross);
/** How many pairs are in place; 0 while the cross is broken. */
const pairs = (s, colour) => (crossDone(s, colour) ? parts[faceOf(s, colour)].slots.filter(p => right(s, p)).length : 0);
const topDone = (s, colour) => right(s, parts[faceOf(s, colour)].top);

// ---------- names ----------
const SPINS = [[], ['x'], ["x'"], ['x2'], ['z'], ["z'"]], AUF = [[], ['U'], ['U2'], ["U'"]], Y = [[], ['y'], ['y2'], ["y'"]];
/** The same state, held with the cross at the bottom. */
export const crossDown = (s, colour) => SPINS.map(m => applyAll(s, m)).find(t => t[31] === colour);
/** What turns do to the last layer, the same from every side and with any turn of the top before or after. face: where the cross is. */
function effect(moves, face = 3) {
  const hold = SPINS.find(m => faceOf(applyAll(solved(), m), 3) === face);
  let least = null;
  for (const before of AUF) {
    const s = crossDown(applyAll(solved(), [...before, ...hold, ...moves]), 3);
    for (const after of AUF) for (const y of Y) {
      const t = applyAll(s, [...after, ...y]), text = [...t].map(c => faceOf(t, c)).join('');
      if (!least || text < least) least = text;
    }
  }
  return least;
}
/** Which last-layer stickers show the top colour, the same from every side. */
function pattern(state, colour, only = () => true) {
  const s = crossDown(state, colour);
  return AUF.map(m => applyAll(s, m)).map(t => all.filter(i => t[i] === t[4] && only(i)).join()).sort()[0];
}
const isEdge = i => zeros(STICKERS[i].pos) === 1;
const undo = moves => [...moves].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m.slice(0, -1) : m + "'"));

/** The 21 ways to have only the positions of the last layer wrong. test/steps.test.js checks that they all differ. */
export const PLLS = {
  ...Object.fromEntries(ALGS.filter(a => a.group === 'Last layer: move the pieces' && !a.name.includes(',')).map(a => [a.name, a.text])),
  'E perm': "x' R U' R' D R U R' D' R U R' D R U' R' D' x", 'F perm': "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
  'G perm (a)': "R2 U R' U R' U' R U' R2 U' D R' U R D'", 'G perm (b)': "R' U' R U D' R2 U R' U R U' R U' R2 D",
  'G perm (c)': "R2 U' R U' R U R' U R2 U D' R U' R' D", 'G perm (d)': "R U R' U' D R2 U' R U' R' U R' U R2 D'",
  'N perm (a)': "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", 'N perm (b)': "R' U R U' R' F' U' F R U R' F R' F' R U' R",
  'R perm (a)': "R U' R' U' R U R D R' U' R D' R' U2 R'", 'R perm (b)': "R2 F R U R U' R' F' R U2 R' U2 R", 'V perm': "R' U R' U' y R' F' R2 U' R' U R' F R F",
};
const pllNames = new Map(Object.entries(PLLS).map(([name, text]) => [effect(parse(text)), name]));
const turning = ALGS.filter(a => a.group === 'Last layer: turn the pieces'), EDGES = ['Line', 'L shape'];
const before = a => applyAll(solved(), undo(a.moves)); // the position that an algorithm solves
const ollNames = new Map(turning.map(a => [effect(a.moves), a.name]));
const cornerNames = new Map(turning.filter(a => !EDGES.includes(a.name)).map(a => [pattern(before(a), 3), a.name]));
const edgeNames = new Map(turning.filter(a => EDGES.includes(a.name)).map(a => [pattern(before(a), 3, isEdge), a.name]));

const cases = new Map(Object.entries(OLLS).map(([n, text]) => [pattern(applyAll(solved(), undo(parse(text))), 3), n]));
/** The usual number of the OLL to do, from any hold with the cross on the bottom, or undefined. */
export const ollCase = state => cases.get(pattern(state, state[31]));
export const topSolved = state => pairs(state, state[31]) === 4 && topDone(state, state[31]);

function ollName(a, b, moves, colour) {
  const known = ollNames.get(effect(moves, faceOf(a, colour))) || (topDone(b, colour) && cornerNames.get(pattern(a, colour)));
  if (known) return known;
  const was = pattern(a, colour, isEdge), is = pattern(b, colour, isEdge), flat = pattern(solved(), 3, isEdge);
  return (!topDone(b, colour) && was !== flat && is === flat && edgeNames.get(was)) || (topDone(b, colour) && cases.has(pattern(a, colour)) ? `OLL ${cases.get(pattern(a, colour))}` : 'OLL');
}

// ---------- the steps ----------
/** Splits turns ({ move, ... }) at the moments when something is finished between two turns. Returns [{ phase, name, from, to }]. */
function split(states, turns, colour) {
  const out = [], add = (phase, name, from, to) => out.push({ phase, name, from, to });
  const cross = states.findIndex(s => crossDone(s, colour));
  let done = pairs(states[cross], colour), at = cross;
  const list = (a, b) => (a === b ? `${a}` : b === a + 1 ? `${a}+${b}` : `${a}–${b}`);
  add('Cross', done ? `Cross + pair${done > 1 ? 's' : ''} ${list(1, done)}` : 'Cross', 0, cross);
  while (done < 4) {
    const to = states.findIndex((s, i) => i > at && pairs(s, colour) > done), n = pairs(states[to], colour);
    add('F2L', `Pair${n > done + 1 ? 's' : ''} ${list(done + 1, n)}`, at, to); done = n; at = to;
  }

  // An algorithm runs from one moment when the first two layers are whole to the next. A single turn between two
  // such moments only turns the top or the whole cube: it belongs to the algorithm after it, or to the last one.
  let from = at, last = at, flat = topDone(states[at], colour);
  if (flat) add('OLL', 'Skipped', at, at);
  for (let i = at + 1; i < states.length; i++) {
    if (pairs(states[i], colour) < 4) continue;
    // Once the top is one colour, it must be so again: Y perm goes through a moment with whole layers.
    if (flat && !topDone(states[i], colour)) continue;
    if (i > last + 1) {
      const a = states[last], names = turns.slice(last, i).map(m => m.move);
      if (flat) add('PLL', pllNames.get(effect(names, faceOf(a, colour))) || 'No change', from, i);
      else { add('OLL', ollName(a, states[i], names, colour), from, i); flat = topDone(states[i], colour); }
      from = i;
    }
    last = i;
  }
  if (out.at(-1).phase !== 'PLL') add('PLL', 'Skipped', from, turns.length);
  else out.at(-1).to = turns.length;
  return out;
}

const run = (start, turns) => { const states = [start]; for (const { move } of turns) states.push(apply(states.at(-1), move)); return states; };
const HALVES = { '': [['2', "'"], ["'", '2']], 2: [['', ''], ["'", "'"]], "'": [['2', ''], ['', '2']] };
const ALGORITHM = 6; // the fewest turns of a last-layer algorithm

/**
 * When one step ends with a turn of the face that the next one starts with, the two turns are read as one (R R as R2), or
 * not at all (R' R). Then the step ends in the middle of a turn, or one turn away from what was made. This finds such a
 * moment in a step and returns the turns with the two put back, or null.
 */
function apart(states, turns, colour, { phase, from, to }) {
  if (phase !== 'F2L' && phase !== 'OLL') return null;
  const first = states[from], had = pairs(first, colour), pair = phase === 'F2L', nothing = effect([]);
  if (!pair && topDone(first, colour)) return null;
  const long = list => list.filter(m => !'xyz'.includes(m.move[0])).length >= ALGORITHM;
  /** Whether a step ends in state s, when it is made of the turns `a` and the turns `b` follow. */
  const ends = (s, a, b, made) => {
    const n = pairs(s, colour);
    if (pair && made && n > had && n < 4) return b.length > 2;
    if (n < 4 || (!pair && (!topDone(s, colour) || !long(a))) || !long(b)) return false;
    const rest = b.map(m => m.move), whole = pairs(states[to], colour) === 4; // what follows must be an algorithm by itself
    return !whole || effect(rest, faceOf(s, colour)) !== nothing;
  };
  const places = []; // [state, turns before it, turns after it]
  for (let i = from; i < to; i++) {
    const turn = turns[i], { move } = turn, before = turns.slice(from, i), after = turns.slice(i + 1, to);
    if (i > from) places.push([states[i], before, [turn, ...after], false]);
    if (turn.half || turn.unseen || !'URFDLB'.includes(move[0]) || move[1] === 'w') continue;
    for (const [p, q] of HALVES[move.slice(1)]) {
      const one = { ...turn, move: move[0] + p, half: 1 }, two = { ...turn, move: move[0] + q, half: 2 };
      places.push([apply(states[i], one.move), [...before, one], [two, ...after], true]);
    }
  }
  const put = (a, b) => [...turns.slice(0, from), ...a, ...b, ...turns.slice(to)];
  for (const [s, a, b, made] of places) if (made && ends(s, a, b, true)) return put(a, b);
  for (const [s, a, b] of places) for (const move of FACE_MOVES) {
    const x = [...a, { move, i: a.at(-1).i, unseen: true }], y = [{ move: undo([move])[0], i: a.at(-1).i, unseen: true }, ...b];
    if (ends(apply(s, move), x, y, false)) return put(x, y);
  }
  return null;
}

/**
 * start: the state before the solve; moves: names of the turns. Returns null if the turns do not solve the cube, or
 * [{ phase, name, colour, from, to, turns }]. colour: of the cross. The step runs from before turn `from` to before turn `to`; 3.5 is halfway through turn 3.
 * turns: [{ move, i, half, unseen }], where i is the turn's place in moves. half: 1 or 2 for a turn shared by two steps.
 * unseen: a turn that the next step took back at once, so that neither is in moves. A step with no turns was skipped.
 */
export function steps(start, moves) {
  let turns = moves.map((move, i) => ({ move, i })), states = run(start, turns);
  if (!moves.length || !isSolved(states.at(-1))) return null;
  // The cross is tracked by its centre colour, so rotations do not matter: the colour whose first two layers are done first.
  const f2lAt = c => states.findIndex(s => pairs(s, c) === 4);
  const colour = [0, 1, 2, 3, 4, 5].reduce((b, c) => (f2lAt(c) < f2lAt(b) ? c : b), 3);
  let list = split(states, turns, colour);
  for (let n = 0; n < 8; n++) { // no solve has more places to split than this
    let next = null; for (const step of list) if ((next = apart(states, turns, colour, step))) break;
    if (!next) break;
    turns = next; states = run(start, turns); list = split(states, turns, colour);
  }
  const place = p => { const t = turns.slice(0, p).findLast(m => !m.unseen); return !t ? 0 : t.half === 1 ? t.i + 0.5 : t.i + 1; };
  return list.map(({ phase, name, from, to }) => ({ phase, name, colour, from: place(from), to: place(to), turns: turns.slice(from, to) }));
}
