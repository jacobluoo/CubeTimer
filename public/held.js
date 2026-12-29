// Writes turns the way the solver made them: whole-cube rotations (x y z), slices (M E S) and wide turns (Rw) put back.
//
// The readers name turns by centre colour (U = the white centre's face) and never see a rotation. The trained model also
// says how the cube is turned in the camera's picture. Here that becomes one of the 24 ways to hold a cube, as seen by a
// solver who faces the camera. The idea of snapping to 24 holds and matching changes of hold with turns comes from
// cubevision (https://github.com/10FX/cubevision, Apache-2.0); this works it out differently, in one search over
// frames and turns together, so a quick M2 is not mistaken for a misread frame.
//
// Matrices are rows of 9. An orientation takes the cube's own directions (x red, y white, z green) to where they point.
import { FACES, MOVES, NORMALS, rotate } from './cube.js';

const mul = (a, b) => a.map((_, k) => { const i = k - k % 3, j = k % 3; return a[i] * b[j] + a[i + 1] * b[3 + j] + a[i + 2] * b[6 + j]; });
const flip = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]]; // the inverse of a rotation
export const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, (a.reduce((s, v, i) => s + v * b[i], 0) - 1) / 2))) * 180 / Math.PI;
/** The rotation nearest to a matrix (Newton's iteration for the polar decomposition). */
export function nearest(m) {
  let x = [...m];
  for (let n = 0; n < 20; n++) {
    const [a, b, c, d, e, f, g, h, i] = x, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C || 1e-12;
    const inverted = [A, B, C, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d]; // already transposed
    x = x.map((v, k) => (v + inverted[k] / det) / 2);
  }
  return x;
}
const about = (axis, radians) => flip([[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap(v => rotate(v, axis, radians)));

// ---------- the 24 holds ----------
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1], KEY = m => m.map(Math.round).join(), matrix = move => about(MOVES[move].axis, MOVES[move].angle).map(Math.round);
const SPINS = ['x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2'];
/** Each hold: m, its matrix; how, the shortest rotations that reach it from white on top and green in front. */
export const HOLDS = [{ m: IDENTITY, how: [] }];
const at = new Map([[KEY(IDENTITY), 0]]);
for (let i = 0; i < HOLDS.length; i++) for (const s of SPINS) {
  const m = mul(matrix(s), HOLDS[i].m); if (at.has(KEY(m))) continue;
  at.set(KEY(m), HOLDS.length); HOLDS.push({ m, how: [...HOLDS[i].how, s] });
}
const after = SPINS.reduce((o, s) => ({ ...o, [s]: HOLDS.map(h => at.get(KEY(mul(matrix(s), h.m)))) }), {}); // after[spin][hold]
const change = HOLDS.map(a => HOLDS.map(b => HOLDS[at.get(KEY(mul(b.m, flip(a.m))))].how)); // rotations from hold a to hold b
const letter = HOLDS.map(h => NORMALS.map(n => { const p = [0, 3, 6].map(r => h.m[r] * n[0] + h.m[r + 1] * n[1] + h.m[r + 2] * n[2]); return FACES[NORMALS.findIndex(q => q.every((v, k) => v === Math.round(p[k])))]; }));

// ---------- turns ----------
const OTHER = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }, SUFFIX = ['', '', '2', "'"], SLICE = { L: 'M', D: 'E', F: 'S' };
const LIKE = { R: 'x', L: "x'", U: 'y', D: "y'", F: 'z', B: "z'" }; // the rotation that goes the way each face turns
const count = move => (move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1);
const like = (face, k) => (k === 2 ? LIKE[face][0] + '2' : k === 1 ? LIKE[face] : LIKE[OTHER[face]]);
export const isRotation = move => 'xyz'.includes(move[0]);

export const COSTS = {
  wrong: 10, // for each second in a hold the camera does not agree with
  spin: 3.5, // for each rotation, so that a short misreading is not one
  plain: { U: 0, R: 0, F: 0, L: 0.3, D: 0.6, B: 1.5 }, // awkward turns are rarer: Fw is far more common than B
  wide: { R: 1.2, F: 1.2, L: 1.5, U: 2, D: 2, B: 2.5 },
  pair: 2, // two opposite faces turned separately, when a slice would explain them
  rest: 1.5, // a slice with a turn left over
  together: 0.3, // seconds between opposite turns that may be one slice
};

/** Ways to make one or two turns (named by centre colour) while holding the cube in `hold`. */
function ways(turns, hold, o) {
  const named = turns.map(m => ({ face: letter[hold][FACES.indexOf(m.move[0])], k: count(m.move) }));
  const say = ({ face, k }) => face + SUFFIX[k];
  if (turns.length === 1) {
    const { face, k } = named[0], spin = like(OTHER[face], k);
    return [{ hold, cost: o.plain[face], say: [say(named[0])] }, { hold: after[spin][hold], cost: o.wide[OTHER[face]], say: [OTHER[face] + 'w' + SUFFIX[k]] }];
  }
  const [a, b] = SLICE[named[0].face] ? named : [named[1], named[0]], out = [{ hold, cost: (a.k + b.k) % 4 ? 0 : o.pair, say: named.map(say) }];
  for (let k = 1; k < 4; k++) { // a slice by k turns its own side back by k and the other side on by k
    const left = { face: a.face, k: (a.k + k) % 4 }, right = { face: b.face, k: (b.k + 4 - k) % 4 };
    if (left.k && right.k) continue;
    const rest = left.k ? left : right.k ? right : null; // an outer turn along the slice's own axis keeps its name
    out.push({ hold: after[like(a.face, k)][hold], cost: rest ? o.rest : 0, say: [...(rest ? [say(rest)] : []), SLICE[a.face] + SUFFIX[k]] });
  }
  return out;
}

/** Where the solver looks from: a solver facing the camera, who holds the cube a little below their eyes. */
const facing = (yaw, pitch) => mul(about(0, pitch * Math.PI / 180), about(1, Math.PI + yaw * Math.PI / 180));
const USUAL = facing(0, 30);
const closest = m => { let hold = 0, off = 999; HOLDS.forEach((h, i) => { const a = angle(h.m, m); if (a < off) { off = a; hold = i; } }); return { hold, off }; };
/** The fixed rotation from the solver's directions to the camera's, from all frames. */
export function viewpoint(seen) {
  let best = null; const some = seen.filter((_, i) => i % Math.ceil(seen.length / 150) === 0);
  for (const yaw of [-40, -20, 0, 20, 40]) for (const pitch of [10, 30, 50]) {
    let view = facing(yaw, pitch), off = 0;
    for (let n = 0; n < 6; n++) {
      const sum = Array(9).fill(0), back = flip(view); off = 0;
      for (const { m } of some) { const c = closest(mul(back, m)); off += Math.min(45, c.off); if (c.off < 40) mul(m, flip(HOLDS[c.hold].m)).forEach((v, i) => { sum[i] += v; }); }
      if (sum.every(v => !v)) break;
      view = nearest(sum);
    }
    if (!best || off < best.off - 1e-6) best = { off, view };
  }
  // The same fit in another hold is just as good, so take the one nearest to how people sit in front of a camera.
  return HOLDS.map(h => mul(best.view, h.m)).reduce((a, b) => (angle(b, USUAL) < angle(a, USUAL) ? b : a));
}

/**
 * moves: [{ move, t }], face turns named by centre colour. seen: [{ t, m }], how the cube was turned in the picture.
 * Returns the same turns as the solver made them, starting with the rotations from white on top and green in front.
 */
export function asHeld(moves, seen, o = {}) {
  o = { ...COSTS, ...o };
  if (!seen?.length) return moves;
  const back = flip(viewpoint(seen)), steps = [];
  for (let i = 0; i < moves.length; i++) {
    const a = moves[i], b = moves[i + 1], two = b && b.move[0] === OTHER[a.move[0]] && b.t - a.t <= o.together;
    steps.push({ t: a.t, turns: two ? [a, b] : [a] }); if (two) i++;
  }
  seen.forEach((f, i) => { const m = mul(back, f.m), dt = Math.min(0.15, i ? f.t - seen[i - 1].t : 0.07); steps.push({ t: f.t, wrong: HOLDS.map(h => o.wrong * dt * Math.min(1, (angle(h.m, m) / 45) ** 2)) }); });
  steps.sort((a, b) => a.t - b.t);
  let cost = HOLDS.map(() => 0); const trail = [];
  for (const s of steps) {
    const next = HOLDS.map(() => Infinity), from = [];
    const reach = (hold, c, a, say) => { if (c < next[hold]) { next[hold] = c; from[hold] = { hold: a, say }; } };
    for (let a = 0; a < 24; a++) {
      if (s.turns) for (const w of ways(s.turns, a, o)) reach(w.hold, cost[a] + w.cost, a, w.say);
      else for (let b = 0; b < 24; b++) reach(b, cost[a] + o.spin * change[a][b].length + s.wrong[b], a, change[a][b]);
    }
    cost = next; trail.push(from);
  }
  const out = []; let hold = cost.indexOf(Math.min(...cost));
  for (let i = steps.length - 1; i >= 0; i--) {
    const { hold: before, say } = trail[i][hold], { turns, t } = steps[i];
    out.unshift(...say.map((move, k) => ({ ...(turns ? turns[Math.min(k, turns.length - 1)] : {}), move, t: turns ? turns[Math.min(k, turns.length - 1)].t : t - 0.13 * (say.length - 1 - k) })));
    hold = before;
  }
  out.unshift(...HOLDS[hold].how.map(move => ({ move, t: 0 }))); // turned like this before the solve began
  return out;
}

/**
 * How far the cube was tilted away from its hold, so that the replay can move like the real cube. moves: from asHeld.
 * Returns a function of time that gives a matrix. Frames that do not fit the hold are left out as misread.
 */
export function tilts(moves, seen) {
  const back = flip(viewpoint(seen)), list = []; let hold = IDENTITY, next = 0;
  for (const { t, m } of seen) {
    for (; next < moves.length && moves[next].t <= t; next++) if (MOVES[moves[next].move].layers.includes(0)) hold = mul(matrix(moves[next].move), hold);
    const tilt = mul(mul(back, m), flip(hold)); if (angle(tilt, IDENTITY) < 50) list.push({ t, tilt });
  }
  return t => {
    const sum = IDENTITY.map(v => v * 0.2); // upright where nothing was seen
    for (const f of list) { const w = Math.exp(-(((f.t - t) / 0.12) ** 2)); if (w > 0.001) f.tilt.forEach((v, i) => { sum[i] += w * v; }); }
    return nearest(sum);
  };
}

/** Which hold (number in HOLDS) the cube is in from each time on, for turns from asHeld. */
export function holdsOf(moves) {
  const out = [{ t: -Infinity, hold: 0 }];
  for (const { move, t } of moves) if (MOVES[move].layers.includes(0)) out.push({ t, hold: at.get(KEY(mul(matrix(move), HOLDS[out.at(-1).hold].m))) });
  return out;
}
/** What the solver may call one turn, or one slice given as two turns, all named by centre colour. */
export const sayings = (moves, hold) => ways(moves.map(move => ({ move })), hold, COSTS).filter(w => w.say.length === 1).map(w => w.say[0]);
