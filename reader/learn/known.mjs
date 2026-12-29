// Lines up a recording with the turns that were really made. The Learn tab says which algorithm to do, so only the
// moment of each turn has to be found, and whether that algorithm was done at all.
import { FACE_MOVES, applyAll, solved } from '../../public/cube.js';
import { HOLDS, isRotation } from '../../public/held.js';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const home = s => { // the same cube with white on top and green in front
  for (const { how } of HOLDS) { const t = applyAll(s, how); if ([0, 1, 2, 3, 4, 5].every(f => t[f * 9 + 4] === f)) return t; }
};
/** The cube before the first turn and after each one, named by centre colour, if the algorithm is begun in `hold`. */
export function states(moves, hold = 0) {
  let s = applyAll(solved(), HOLDS[hold].how); const out = [home(s)];
  for (const m of moves) { s = applyAll(s, [m]); out.push(home(s)); }
  return out;
}
/** The same turns as face turns named by centre colour, which is what the readers give. */
export function plainTurns(moves, hold = 0) {
  const all = states(moves, hold), out = [];
  for (let i = 1; i < all.length; i++) {
    if (same(all[i - 1], all[i])) continue; // a rotation
    const one = FACE_MOVES.find(m => same(applyAll(all[i - 1], [m]), all[i])); if (one) { out.push(one); continue; }
    out.push(...['RL', 'UD', 'FB'].flatMap(([a, b]) => ['', '2', "'"].map((s, k) => [a + s, b + ["'", '2', ''][k]])).find(p => same(applyAll(all[i - 1], p), all[i])));
  }
  return out;
}

const LOST = Math.log(0.5), GUESS = -Math.log(6);
function fits(reading, s) { // log-likelihood of one frame's faces; each face may be complete nonsense
  let sum = 0;
  for (const f of reading.faces) {
    let best = -Infinity; const o = f.centre * 9;
    for (let k = 0; k < 4; k++) { let l = f.lp[k]; for (let i = 0; i < 9; i++) if (i !== 4 && f.top[i] >= 0) l += f.L[i * 6 + s[o + ROT[k][i]]]; if (l > best) best = l; }
    const a = LOST + best, b = LOST + f.seen * GUESS; sum += Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));
  }
  return sum;
}
const ROT = [[0, 1, 2, 3, 4, 5, 6, 7, 8], [6, 3, 0, 7, 4, 1, 8, 5, 2], [8, 7, 6, 5, 4, 3, 2, 1, 0], [2, 5, 8, 1, 4, 7, 0, 3, 6]];

/** When each turn was made. Returns { score, times }, times[i] for moves[i]. */
export function align(readings, moves, hold = 0) {
  const S = states(moves, hold), n = S.length, R = readings.filter(r => r.faces.length);
  // Repeats come back to the same cube, and rotations do not change it: work each different cube out once.
  const ids = new Map(), id = S.map(s => { const k = s.join(''); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); }), kinds = [...ids.keys()].map(k => [...k].map(Number));
  let cur = S.map((_, k) => (k ? -Infinity : 0)); const trail = [];
  for (const r of R) {
    const fit = kinds.map(s => 0.3 * (r.share ?? 1) * fits(r, s)), next = new Array(n), from = new Int32Array(n);
    for (let k = 0; k < n; k++) {
      let best = -Infinity;
      for (let d = 0; d <= 3 && d <= k; d++) { const v = cur[k - d] - (d > 1 ? 1.5 * (d - 1) : 0); if (v > best) { best = v; from[k] = k - d; } }
      next[k] = best + fit[id[k]];
    }
    cur = next; trail.push(from);
  }
  const at = new Array(n - 1).fill(0); let k = n - 1;
  for (let i = R.length - 1; i >= 0; i--) {
    const p = trail[i][k], a = i ? R[i - 1].t : 0, b = R[i].t;
    for (let j = p; j < k; j++) at[j] = a + (b - a) * (j - p + 0.5) / (k - p); // moves[j] leads from cube j to cube j + 1
    k = p;
  }
  return { score: cur[n - 1], times: at };
}

/** Whether `alg` ({ id, moves, times }) is what was done, compared with the others, from any hold. */
export function check(readings, alg, others) {
  const used = readings.filter(r => r.faces.length), few = used.filter((_, i) => i % Math.ceil(used.length / 150) === 0);
  const done = (a, times = a.times) => Array.from({ length: times }, () => a.moves).flat();
  const best = (a, holds) => holds.map(hold => ({ hold, score: align(few, done(a), hold).score })).reduce((x, y) => (y.score > x.score ? y : x));
  const mine = best(alg, HOLDS.map((_, i) => i)), still = align(few, [], mine.hold).score;
  let other = null; for (const a of others) if (a.id !== alg.id) { const b = best(a, [mine.hold]); if (!other || b.score > other.score) other = { ...b, id: a.id }; }
  return { ...align(used, done(alg), mine.hold), hold: mine.hold, moves: done(alg), gain: (mine.score - still) / few.length, other: other && other.score > mine.score + 3 ? other.id : null };
}

/** How many of the real turns are in what was read, in the right order, and how many were read in all. */
export function mark(read, real) {
  const L = new Array(read.length + 1).fill(0);
  for (const r of real) { let diagonal = 0; for (let j = 1; j <= read.length; j++) { const up = L[j]; L[j] = read[j - 1] === r ? diagonal + 1 : Math.max(L[j], L[j - 1]); diagonal = up; } }
  return { right: L[read.length], of: real.length, extra: read.length - L[read.length] };
}
export const onlyTurns = (moves, times) => moves.map((move, i) => ({ move, t: times[i] })).filter(m => !isRotation(m.move));
