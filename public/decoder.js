// Turns noisy face sightings into moves: a beam search over legal cube states that starts
// at the known scramble and prefers sequences which end solved.
// Sightings are matched by centre colour in any rotation, so it does not matter how the cube
// is held. Slices therefore come out as two face turns, and rotations are not reported.
import { FACE_MOVES, apply, solved } from './cube.js';
import { mismatches } from './vision.js';

// Two independent 32-bit Zobrist hashes: one picks the table slot, both identify the state.
let seed = 12345;
function rnd() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
}
const Z1 = Int32Array.from({ length: 54 * 8 }, rnd), Z2 = Int32Array.from({ length: 54 * 8 }, rnd);
let h1 = 0, h2 = 0;
function hash(s) { // sets h1 and h2
  let a = 0, b = 0;
  for (let i = 0; i < 54; i++) { const k = i * 8 + s[i]; a ^= Z1[k]; b ^= Z2[k]; }
  h1 = a; h2 = b;
}
const key = s => { hash(s); return (h1 >>> 0) * 2 ** 20 + (h2 >>> 12); };
const SIZE = 1 << 18, table = new Int32Array(SIZE); // entry number + 1, or 0 when empty

const inverse = m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'");
let endings;
function buildEndings(depth = 4) { // states within `depth` moves of solved -> moves to finish
  endings = new Map([[key(solved()), []]]);
  let layer = [{ s: solved(), path: [] }];
  for (let d = 0; d < depth; d++) {
    const next = [];
    for (const { s, path } of layer) for (const m of FACE_MOVES) {
      const t = apply(s, m), h = key(t);
      if (endings.has(h)) continue;
      const p = [inverse(m), ...path];
      endings.set(h, p); next.push({ s: t, path: p });
    }
    layer = next;
  }
}

function merge(sightings) { // identical readings are scored once, with a count
  const by = new Map();
  for (const o of sightings) {
    const k = o.face + o.grid.join('');
    if (by.has(k)) by.get(k).count++; else by.set(k, { ...o, count: 1 });
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

/** sightings: [{ t (seconds), face, grid }]. Returns { moves: [{move, t}], solved, agreement }. */
export function decode(start, sightings, { t0 = 0, t1, beam = 1000, slot = 0.05, moveCost = 3.2, missCost = 1.6, onProgress } = {}) {
  if (!endings) buildEndings();
  const steps = Math.max(1, Math.ceil((t1 - t0) / slot)), bySlot = Array.from({ length: steps }, () => []);
  for (const o of sightings) {
    const k = Math.floor((o.t - t0) / slot);
    if (k >= 0 && k < steps) bySlot[k].push(o);
  }
  let hyps = [{ s: start, cost: 0, node: null }];
  for (let k = 0; k < steps; k++) {
    const seen = merge(bySlot[k]), best = [], weight = missCost / Math.sqrt(bySlot[k].length || 1);
    let limit = Infinity;
    const add = (s, cost, node, move) => {
      for (const o of seen) {
        cost += weight * o.count * Math.min(5, mismatches(s, o.face, o.grid));
        if (cost > limit) return;
      }
      hash(s);
      let at = h1 & (SIZE - 1);
      for (; table[at]; at = (at + 1) & (SIZE - 1)) {
        const old = best[table[at] - 1];
        if (old.h1 !== h1 || old.h2 !== h2) continue;
        if (cost < old.cost) { old.cost = cost; old.node = node; old.move = move; }
        return;
      }
      best.push({ s, cost, node, move, h1, h2, at });
      table[at] = best.length;
    };
    for (const p of hyps) add(p.s, p.cost, p.node, null);
    // The unmoved states alone may fill the beam; anything already costlier cannot survive.
    limit = hyps.length < beam ? Infinity : best.reduce((m, p) => Math.max(m, p.cost), 0);
    for (const p of hyps) { // sorted by cost
      if (p.cost + moveCost > limit) break;
      const last = p.node?.move;
      for (const m of FACE_MOVES) if (!last || last[0] !== m[0]) add(apply(p.s, m), p.cost + moveCost, p.node, m);
    }
    for (const p of best) table[p.at] = 0;
    hyps = best.sort((a, b) => a.cost - b.cost).slice(0, beam);
    const t = t0 + (k + 0.5) * slot;
    for (const p of hyps) if (p.move) { p.node = { move: p.move, t, prev: p.node }; p.move = null; }
    if (onProgress && k % 20 === 0) onProgress(k / steps);
  }

  let win = null;
  for (const p of hyps) {
    const tail = endings.get(key(p.s));
    if (!tail) continue;
    const cost = p.cost + tail.length * moveCost * 1.5;
    if (!win || cost < win.cost) win = { ...p, cost, tail };
  }
  const chosen = win || { ...hyps[0], tail: [] }, moves = [];
  for (let n = chosen.node; n; n = n.prev) moves.unshift({ move: n.move, t: n.t });
  const from = moves.at(-1)?.t ?? t0;
  chosen.tail.forEach((move, i) => moves.push({ move, t: from + (t1 - from) * (i + 1) / (chosen.tail.length + 1), guessed: true }));
  return { moves, solved: !!win, agreement: agreement(start, moves, sightings) };
}

/** Quick search first; a wider one only if the quick result looks weak. */
export function decodeWithRetry(start, sightings, options) {
  const quick = decode(start, sightings, options);
  if (quick.solved && quick.agreement >= 0.9) return quick;
  const wide = decode(start, sightings, { ...options, beam: 4000 });
  const better = wide.solved !== quick.solved ? wide.solved : wide.agreement >= quick.agreement;
  return better ? wide : quick;
}

/** Share of sightings (0-1) that fit the moves, with at most one misread sticker. */
export function agreement(start, moves, sightings) {
  let s = start, i = 0, ok = 0;
  for (const o of sightings) {
    while (i < moves.length && moves[i].t <= o.t) s = apply(s, moves[i++].move);
    if (mismatches(s, o.face, o.grid) <= 1) ok++;
  }
  return sightings.length ? ok / sightings.length : 0;
}
