// Hands-free timing: follows the scramble turn by turn, then notices the first turn of the solve.
// Both keep, for every position the cube could be in, how well all frames so far fit it when getting there costs something.
// A few misread frames cannot outweigh that cost; a real turn does so within a few frames.
import { FACE_MOVES, MOVES, applyAll, solved } from '../../public/cube.js';
import { DEFAULTS, ROT, sequences } from '../model/decode.mjs';

const KEEP = Math.log(1 - DEFAULTS.misread), LOST = Math.log(DEFAULTS.misread), GUESS = -Math.log(6), VISIBLE = 5;
const AT = ROT.map(r => [0, 1, 2, 3, 5, 6, 7, 8].map(j => r.indexOf(j)));
const logAdd = (a, b) => (a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));
/** How well a frame fits state(j), the colour of sticker j, compared with every face being misread (0). */
function fits(faces, state) {
  let sum = 0;
  for (const f of faces) {
    const o = f.centre * 9; let best = -Infinity;
    for (let k = 0; k < 4; k++) { let l = f.lp[k]; const at = AT[k]; for (let j = 0; j < 8; j++) l += f.L[at[j] * 6 + state[o + (j < 4 ? j : j + 1)]]; if (l > best) best = l; }
    const lost = LOST + f.seen * GUESS; sum += logAdd(best + KEEP, lost) - lost;
  }
  return sum;
}
/** Neighbouring frames repeat each other's mistakes, so a frame counts for the time since the one before. */
const weigher = () => { let last = null; return ({ t, share = 1 }) => { const w = Math.min(1, (last === null ? 0.05 : t - last) / DEFAULTS.correlation) * share; last = t; return w; }; };
const useful = r => r.faces.filter(f => f.seen >= VISIBLE);
const top = a => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };

const COST = { next: 1.5, skip: 3.5, wrong: 4.5, undo: 3, jump: 14 }, STEADY = 0.4, MARGIN = 1.4;
/** Feed it readings { t, faces, share }: { step: turns done, wrong: a turn that does not belong there or null, ready, seen }. */
export function followScramble(moves) {
  const n = moves.length, W = n + 1, id = (k, m) => W + k * 18 + m, states = [solved()], weigh = weigher();
  for (const m of moves) states.push(applyAll(states.at(-1), [m]));
  const half = (k, m) => k < n && (FACE_MOVES[m][0] === moves[k][0] && moves[k].endsWith('2')); // on the way to a half turn
  const early = (k, m) => k + 1 < n && FACE_MOVES[m] === moves[k + 1] && MOVES[moves[k]].axis === MOVES[moves[k + 1]].axis; // opposite faces, other order
  const off = []; // positions one turn away from the scramble
  for (let k = 0; k <= n; k++) for (let m = 0; m < 18; m++) if (k === n || FACE_MOVES[m] !== moves[k]) { off.push({ k, m, i: id(k, m), fine: half(k, m) || early(k, m) }); states[id(k, m)] = applyAll(states[k], [FACE_MOVES[m]]); }
  let score = new Float64Array(W + W * 18).fill(-Infinity), clean = new Uint8Array(score.length); score[0] = 0; clean[0] = 1;
  for (let k = 1; k <= n; k++) score[k] = -COST.jump;
  const faces = new Float64Array(6); let since = null, best = 0, wrongFrom = null, step = 0, wrong = null, ready = false;
  return r => {
    const list = useful(r); if (!list.length) return { step, wrong, ready, seen: false };
    const w = weigh(r), next = new Float64Array(score.length).fill(-Infinity), ok = new Uint8Array(score.length), jump = Math.max(...score) - COST.jump;
    const go = (to, from, cost) => { const s = score[from] - cost; if (s > next[to]) { next[to] = s; ok[to] = clean[from]; } };
    for (let k = 0; k <= n; k++) { next[k] = jump; go(k, k, 0); if (k) { go(k, k - 1, COST.next); go(k - 1, k, COST.undo); } if (k > 1) go(k, k - 2, COST.skip); }
    for (const { k, m, i, fine } of off) {
      go(i, i, 0); go(i, k, fine ? COST.next : COST.wrong); go(k, i, COST.undo);
      if (k < n && FACE_MOVES[m][0] === moves[k][0]) go(k + 1, i, COST.next); if (fine && !half(k, m)) go(k + 2, i, COST.next);
    }
    for (let i = 0; i < next.length; i++) if (next[i] > -Infinity) next[i] += w * fits(list, states[i]);
    score = next; clean = ok;
    const b = top(score), high = score[b]; for (let i = 0; i < score.length; i++) score[i] -= high;
    if (b !== best) { best = b; since = r.t; faces.fill(0); }
    since ??= r.t;
    let second = -Infinity; for (let i = 0; i < score.length; i++) if (i !== b && score[i] > second) second = score[i];
    const sure = -second >= MARGIN;
    if (b < W) { if (sure || b === step) { step = b; wrong = null; wrongFrom = null; } }
    else { const { k, m, fine } = off.find(x => x.i === b); if (fine) { if (sure) { step = k; wrong = null; } } else if (sure) { wrongFrom ??= r.t; if (r.t - wrongFrom >= STEADY) { step = k; wrong = FACE_MOVES[m]; } } }
    if (b === n) for (const f of list) if (fits([f], states[n]) > 4) faces[f.centre] += w;
    ready = b === n && sure && r.t - since >= STEADY && (!!clean[n] || faces.every(x => x > 0.1));
    return { step, wrong, ready, seen: true };
  };
}

const LEAVE = 2, AGAIN = 1.5, ENOUGH = 5, FRAMES = 3, ARM = 6, GAP = 0.25, AGREE = 1, ALONE = 2, LATE = 1;
// A turn changes at least two of the faces in view, glare or a finger often just one. So two faces must each speak for the turn
// by AGREE, unless the cube has looked turned for ALONE seconds: then one will do, for a cube held with one face in view.
// Turning the whole cube must not count. While it moves, the reader can take it to be held another way, and that looks like a
// middle layer turned. So a middle layer alone never starts the clock; the face turn after it does, timed from the middle layer.
// Nor does the clock count from more than LATE seconds before the cube last looked unturned.
/** Feed it readings: { armed: the scrambled cube has been seen, began: when the first turn started, or null }. */
export function firstTurn(start) {
  const one = sequences(1), two = sequences(2), S = Uint8Array.from(start), see = ({ p }) => Uint8Array.from(p, i => S[i]), A = one.map(see), B = two.map(see), from = two.map(q => q.ms[0]);
  const slices = new Set(one.filter(q => q.slices).map(q => q.p.join())), faceA = one.map(q => !q.slices), faceB = two.map(q => q.slices < 2 && !slices.has(q.p.join()));
  const a = new Float64Array(A.length).fill(-Infinity), b = new Float64Array(B.length).fill(-Infinity), blank = () => ({ left: null, first: null, frames: 0, fit: 0, by: new Float64Array(6) });
  const pa = A.map(blank), pb = B.map(blank), weigh = weigher(); let stay = 0, known = 0, seenFrom = null, lastStill = null, began = null;
  return r => {
    const armed = () => known >= ARM && r.t - seenFrom >= STEADY; if (began !== null) return { armed: true, began };
    const list = useful(r); if (!list.length) return { armed: armed(), began };
    const w = weigh(r), here = w * fits(list, S);
    if (!armed()) { // only a cube seen in the scrambled position can leave it
      let other = 0; for (const x of A) other = Math.max(other, w * fits(list, x));
      if (here > 0.02 && here >= other) { seenFrom ??= r.t; known += here; } else { known = Math.max(0, known - Math.max(1, other)); if (!known) seenFrom = null; }
      lastStill = r.t; return { armed: armed(), began };
    }
    const sides = [0, 1, 2, 3, 4, 5].map(c => ({ c, faces: list.filter(f => f.centre === c) })).filter(o => o.faces.length);
    for (const o of sides) o.here = w * fits(o.faces, S);
    const step = (score, path, i, prior, path0, x) => { // stay in this position, or arrive in it just now
      if (prior > score[i]) { score[i] = prior; path[i] = path0 ? { ...path0, by: path0.by.slice() } : { left: lastStill, first: r.t, frames: 0, fit: 0, by: new Float64Array(6) }; }
      const p = path[i]; p.frames++;
      for (const o of sides) { const f = w * fits(o.faces, x); score[i] += f; p.fit += f; p.by[o.c] += f - o.here; }
    };
    for (let i = 0; i < B.length; i++) step(b, pb, i, a[from[i]] - AGAIN, pa[from[i]], B[i]);
    for (let i = 0; i < A.length; i++) step(a, pa, i, stay - LEAVE, null, A[i]);
    stay += here;
    const i = top(a), j = top(b), [most, path, turned] = a[i] >= b[j] ? [a[i], pa[i], faceA[i]] : [b[j], pb[j], faceB[j]];
    const agreed = path.by.filter(v => v >= AGREE).length >= 2 || r.t - lastStill >= ALONE;
    if (most - stay >= ENOUGH && path.frames >= FRAMES && path.fit >= 3 && turned && agreed) { began = Math.max(path.left, path.first - GAP, lastStill - LATE); return { armed: true, began }; }
    if (stay >= most) lastStill = r.t;
    for (let k = 0; k < a.length; k++) a[k] -= stay; for (let k = 0; k < b.length; k++) b[k] -= stay; stay = 0;
    return { armed: true, began };
  };
}

const TAIL = 8, DOUBT = 60; // turns looked back over; how much better an earlier moment must fit
/** The time of the first frame that shows the cube after its last turn, or null. The search only knows that a turn was
 *  made somewhere between two frames it could read, so its own time can be too early. This lines the frames up with the
 *  positions of the last few turns, in order; unless an earlier frame fits clearly better, it takes the later one. */
export function solvedFrom(frames, start, moves, doubt = DOUBT) {
  if (!moves.length) return null;
  const n = Math.min(TAIL, moves.length), states = [applyAll(Uint8Array.from(start), moves.slice(0, -n).map(m => m.move))], from = (moves.at(-n - 1)?.t ?? -Infinity) - 0.5;
  for (const { move } of moves.slice(-n)) states.push(applyAll(states.at(-1), [move]));
  let score = states.slice(0, n).map((_, i) => (i ? -Infinity : 0)); const ends = []; // per frame: the fit if the last turn was done just before it
  for (const r of frames) {
    const faces = useful(r); if (r.t < from || !faces.length) continue;
    const last = fits(faces, states[n]); ends.push({ t: r.t, fit: Math.max(...score) }); for (const e of ends) e.fit += last;
    score = score.map((_, j) => Math.max(...score.slice(0, j + 1)) + fits(faces, states[j])); // stay, or come from an earlier position
  }
  const best = Math.max(...ends.map(e => e.fit)); return ends.findLast(e => e.fit >= best - doubt)?.t ?? null;
}
