// node reader/search.mjs <solve.json> [rev=1] [sec=200]
// Works out the turns from the evidence, forwards from the scramble, or backwards from solved with rev=1.
// Each node is a cube state held for a while. Its successors are the states a few turns away that explain
// the next several clear frames together. All nodes are kept, so a wrong path never blocks an older, better one.
import { readFileSync, writeFileSync } from 'node:fs';
import * as p from './pose.mjs';
import { FRAMES, U } from './evidence.mjs';
import { times } from './frames.mjs';
import { FACE_MOVES, MOVES as MV, applyAll, solved, isSolved, parse } from '../public/cube.js';

const solve = JSON.parse(readFileSync(process.argv[2])), START = Array.isArray(solve.startState) ? Uint8Array.from(solve.startState) : applyAll(solved(), parse(solve.scramble));
const opt = Object.fromEntries(process.argv.slice(3).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]).map(([k, v]) => [k, isNaN(v) ? v : +v]));
const NF = opt.nf ?? 0.6, HIT = opt.hit ?? 0.76, MINU = 8, MARGIN = opt.margin ?? 8, LOOK = opt.look ?? 8, WIDE = opt.wide ?? 14, REV = !!opt.rev, SEC = opt.sec ?? 200;
const LAST = FRAMES.length - 1, at = k => (REV ? LAST - k : k);
if (REV) { FRAMES.reverse(); U.reverse(); }

// Moves: 18 face turns, then 9 slices. A slice keeps the corners still and moves the centres; it is stored as a
// centre-fixed state plus a change of orientation.
const M = FACE_MOVES.map(name => ({ name, perm: MV[name].perm, ax: 'URFDLB'.indexOf(name[0]), rot: null, cost: opt.mc ?? 2 }));
for (const [sl, ro, axis] of [['M', 'x', 1], ['E', 'y', 0], ['S', 'z', 2]]) for (const suf of ['', '2', "'"]) {
  const a = MV[sl + suf].perm;
  for (const rs of ['', '2', "'"]) {
    const m = MV[ro + rs], c = Uint8Array.from({ length: 54 }, (_, i) => a[m.perm[i]]);
    if (![4, 13, 22, 31, 40, 49].every(i => c[i] === i)) continue;
    const v = [0, 0, 0]; v[m.axis] = -m.angle;
    M.push({ name: sl + suf, perm: c, ax: 6 + axis, rot: p.rotvec(...v), cost: sl === 'M' ? 3 : 5 });
  }
}
// Not a shift-and-xor generator: its numbers are linear in each other, so both halves of the hash would clash together.
const Z = new Int32Array(864); { let x = 88172645; for (let i = 0; i < 864; i++) { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; Z[i] = t ^ (t >>> 14); } }
const hash = s => { let a = 0, b = 0; for (let i = 0; i < 54; i++) { const q = i * 8 + s[i]; a ^= Z[q]; b ^= Z[q + 432]; } return (a >>> 0) * 2097152 + (b >>> 11); };
const turn = (s, m, out = new Uint8Array(54)) => { const P = m.perm; for (let i = 0; i < 54; i++) out[i] = s[P[i]]; return out; };

const CLEAR = []; for (let k = 0; k < U.length; k++) if (U[k] >= MINU) CLEAR.push(k);
const nextClear = k => { let a = 0, b = CLEAR.length; while (a < b) { const m = (a + b) >> 1; if (CLEAR[m] < k) a = m + 1; else b = m; } return a; };

// Fits of frame k in order of promise, given that the cube was last seen at orientation Q, dt frames ago.
let memo = new Map();
function options(k, Q, dt) {
  let m = memo.get(Q); if (!m) memo.set(Q, m = new Map());
  let L = m.get(k); if (L) return L; L = [];
  for (const r of FRAMES[k]) for (const o of r.o) {
    const turnBy = Q ? p.angle(Q, o.Q) : 0;
    if (dt <= 6 && turnBy > 0.45 + 0.13 * dt) continue; // it cannot spin that fast
    const pen = Math.min(dt <= 6 ? 3 : 0.8, (turnBy / (0.35 + 0.12 * Math.min(8, dt))) ** 2);
    if (r.ub - pen > NF * U[k]) L.push({ r, f: o.f, Q: o.Q, pen, ub: r.ub - pen });
  }
  L.sort((a, b) => b.ub - a.ub); m.set(k, L); return L;
}
let bestQ;
function fit(s, L, need) {
  let b = need; bestQ = null;
  for (const x of L) {
    if (x.ub <= b) break;
    const { T, R, n } = x.r, f = x.f, lim = b + x.pen; let t = x.r.base, i = 0;
    for (; i < n; i++) { if (t + R[i] <= lim) break; t += T[i * 6 + s[f[i]]]; }
    if (i === n && t > lim) { b = t - x.pen; bestQ = x.Q; }
  }
  return bestQ ? b : -1;
}
/** Follow a state from clear frame index c: gain per frame, until it has not been seen for `patience` clear frames. */
function hold(s, c, Q, k0, max = 999, patience = 7) {
  const g = []; let miss = 0, last = -1, sum = 0;
  for (let i = c; i < CLEAR.length && i - c < max && miss < patience; i++) {
    const k = CLEAR[i], u = U[k], v = fit(s, options(k, Q, k - k0), (miss > 6 ? HIT + 0.04 : NF) * u);
    if (v > 0) { sum += v - NF * u; Q = bestQ; k0 = k; last = i; miss = 0; g.push({ i, k, sum, r: v / u, Q }); } else { miss++; g.push({ i, k, sum, r: 0, Q }); }
  }
  return { g: g.slice(0, last - c + 1), sum, last };
}
const excess = (turns, dt) => Math.max(0, turns - 1 - 0.7 * dt) * 2.5; // more than about 10 turns a second

const s0 = REV ? solved() : START, T0 = Date.now();
const nodes = [], best = new Map(), front = new Float64Array(CLEAR.length).fill(-1e9);
function add(n) {
  const old = best.get(n.h);
  if (old && old.score >= n.score && Math.abs(old.c - n.c) < 12) return null;
  n.run = hold(n.s, n.c, n.Q, n.k0, 999, n.from ? 24 : 40);
  if (!n.run.g.length) return null;
  best.set(n.h, n); nodes.push(n); n.total = n.score + n.run.sum;
  for (const x of n.run.g) front[x.i] = Math.max(front[x.i], n.score + x.sum);
  return n;
}
add({ s: s0, h: hash(s0), c: 0, Q: null, k0: 0, score: 0, ms: [], from: null });

function expand(n) {
  const { g, last } = n.run, lastK = CLEAR[last];
  // Clear frames the state does not explain, inside its run as well as after it. Neighbouring frames nearly always
  // show the same thing, so every other one is enough.
  const seen = new Map(g.map(x => [x.i, x])), inside = [], after = []; let q = g[0], since = 0, inGap = 0, gapNo = 0;
  for (let i = n.c + 1; i < CLEAR.length && after.length < WIDE; i++) {
    const x = seen.get(i);
    if (x && x.r) { q = x; since = 0; if (x.r >= HIT && inGap) { inGap = 0; gapNo++; } if (x.r >= 0.8) continue; }
    if (++since > 24) { if (i > last) break; continue; }
    const list = i > last ? after : inside;
    if (list.length && i - list.at(-1).i < 2 && !(x && !x.r && since === 1)) continue;
    if (i <= last && inGap >= 6) continue;
    inGap++; list.push({ i, k: CLEAR[i], q, gap: gapNo, need: HIT * U[CLEAR[i]] });
  }
  // The first few frames of every gap get a turn, so poor frames cannot crowd out the place where a turn shows.
  const targets = [...inside.slice(0, WIDE), ...after];
  const found = new Map(), buf = new Uint8Array(54), seenS = new Set([n.h]);
  let layer = [{ s: n.s, ms: [], cost: 0, rot: null }], strong = 0;
  const lastAx = n.ms.length ? M[n.ms.at(-1)].ax : -1;
  const spun = new Map(), spin = (Q, rot, key) => { if (!Q) return null; let m = spun.get(Q); if (!m) spun.set(Q, m = {}); return m[key] ??= p.qmul(Q, rot); };
  const maxD = n.maxD;
  for (let d = 1; d <= maxD; d++) {
    if (d >= 4 && strong) break;
    const nx = [], nm = d <= 2 ? 27 : 18;
    for (const e of layer) for (let mi = 0; mi < nm; mi++) {
      const m = M[mi], f = e.ms.length ? M[e.ms.at(-1)].ax : lastAx;
      if (m.ax === f || (m.ax % 3 === f % 3 && m.ax < f)) continue;
      const deeper = d < maxD, s = turn(e.s, m, deeper ? undefined : buf); let h = -1;
      if (deeper) { h = hash(s); if (seenS.has(h)) continue; seenS.add(h); }
      const cost = e.cost + m.cost, rot = m.rot ? (e.rot ? { q: p.qmul(e.rot.q, m.rot), key: e.rot.key + mi } : { q: m.rot, key: '' + mi }) : e.rot;
      for (const t of targets) {
        const Q = rot ? spin(t.q.Q, rot.q, rot.key) : t.q.Q, v = fit(s, options(t.k, Q, t.k - t.q.k), t.need);
        if (v < 0) continue;
        const look = hold(s, t.i, Q, t.q.k, LOOK, 3);
        const val = n.score + t.q.sum + look.sum - cost - excess(d, t.k - t.q.k);
        if (h < 0) h = hash(s);
        const hits = look.g.filter(x => x.r >= HIT).length, key = h + '@' + t.gap, old = found.get(key);
        if (hits >= 3 && d <= 3) strong = Math.max(strong, hits);
        if (!old || val > old.val) found.set(key, { gap: t.gap, s: s === buf ? s.slice() : s, h, c: t.i, Q, k0: t.q.k, score: n.score + t.q.sum - cost - excess(d, t.k - t.q.k), val, ms: e.ms.concat(mi), from: n, hits });
      }
      if (deeper) nx.push({ s, ms: e.ms.concat(mi), cost, rot });
    }
    layer = nx;
  }
  // A state may appear in several gaps (undoing and redoing a turn), and later gaps score more simply by being later,
  // so each gap keeps its own best candidates.
  const taken = {};
  for (const c of [...found.values()].sort((a, b) => b.val - a.val)) if ((taken[c.gap] = (taken[c.gap] || 0) + 1) <= (opt.kids ?? 15)) add(c);
}
const doneD = 3;
// force="U L' U'|D'" scores a given path, one held state per group: tells a search failure from a scoring failure.
if (opt.force) {
  let n = nodes[0];
  for (const grp of String(opt.force).split('|')) {
    const ms = grp.trim().split(/\s+/).map(x => M.findIndex(m => m.name === x)); let s = n.s, cost = 0, rot = null;
    for (const i of ms) { s = turn(s, M[i]); cost += M[i].cost; if (M[i].rot) rot = rot ? p.qmul(rot, M[i].rot) : M[i].rot; }
    let bestC = null, sum = 0, q = n.run.g[0];
    for (let i = n.c + 1, away = 0; i < CLEAR.length && away < 30; i++, away++) {
      const x = n.run.g.find(y => y.i === i); if (x && x.r) { q = x; away = 0; }
      const Q = rot && q.Q ? p.qmul(q.Q, rot) : q.Q, k = CLEAR[i], v = fit(s, options(k, Q, k - q.k), HIT * U[k]); if (v < 0) continue;
      const look = hold(s, i, Q, q.k, LOOK, 3), score = n.score + q.sum - cost - excess(ms.length, k - q.k);
      if (!bestC || score + look.sum > bestC.val) bestC = { s, h: hash(s), c: i, Q, k0: q.k, score, val: score + look.sum, ms, from: n };
    }
    if (!bestC) { console.log('no clear frame shows', grp); break; }
    best.delete(bestC.h); n = add(bestC) || n;
    console.log(grp.padEnd(16), 'frames', at(CLEAR[n.c]), '-', at(CLEAR[n.run.last]), 'total', n.total.toFixed(1), n.run.g.slice(0, 14).map(x => x.r.toFixed(2)).join(' '));
  }
  process.exit();
}
let work = 0, deepest = 0;
while (Date.now() - T0 < SEC * 1000) {
  // Earliest unexpanded node that is close to the best known explanation at that time.
  let pick = null;
  for (const n of nodes) {
    if (n.done) continue;
    let gap = 1e9; for (const x of n.run.g) if (x.r) gap = Math.min(gap, front[x.i] - n.score - x.sum);
    if (gap > MARGIN) continue;
    if (!pick || n.c < pick.c || (n.c === pick.c && n.total > pick.total)) pick = n;
  }
  if (!pick) { // stuck: go deeper from the best saved states
    const top = nodes.filter(n => (n.depth ?? 0) < (opt.depth ?? 5)).sort((a, b) => b.total - a.total).slice(0, 1)[0];
    if (!top || work > 400) break;
    top.done = false; top.maxD = (top.depth ?? 3) + 1; top.done = true; expand(top); top.depth = top.maxD; work++; memo = new Map(); continue;
  }
  pick.done = true; deepest = Math.max(deepest, CLEAR[pick.c]); pick.maxD = pick.depth = doneD; expand(pick); work++; if (work % 20 === 0) memo = new Map();
}
const chain = n => { const P = []; for (; n; n = n.from) P.unshift(n); return P; };
const inv = m => m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'";
const show = n => {
  const P = chain(n).filter(x => x.from).map(x => ({ ms: x.ms.map(i => M[i].name), k: at(CLEAR[x.c]), hits: x.run.g.filter(y => y.r >= HIT).length }));
  if (REV) { P.reverse(); for (const x of P) x.ms = x.ms.map(inv).reverse(); }
  return P.map(x => `${x.ms.join(' ')}@${x.k}(${x.hits})`).join(' | ');
};
const rank = [...nodes].sort((a, b) => b.total - a.total);
console.log(`${((Date.now() - T0) / 1000).toFixed(0)}s, ${nodes.length} states, ${work} expanded, reached frame ${at(deepest)}`);
for (const n of rank.slice(0, opt.top ?? 2)) console.log(n.total.toFixed(1), 'to frame', at(CLEAR[n.run.last]), isSolved(n.s) && !REV ? 'SOLVED' : '', '\n  ', show(n));
if (opt.out) writeFileSync(opt.out, JSON.stringify(nodes.map((n, i) => ({ s: [...n.s], total: n.total, score: n.score, from: nodes.indexOf(n.from), ms: n.ms.map(i => M[i].name), a: at(CLEAR[n.c]), b: at(CLEAR[n.run.last]) }))));

// json=<file>: the best path and every state found, for joining the two directions. Slices are written as two face
// turns, because the app keeps the centres fixed.
if (opt.json) {
  const plain = M.map(m => {
    if (!m.rot) return [m.name];
    for (const a of FACE_MOVES) for (const b of FACE_MOVES) if (MV[a].perm.every((_, i) => MV[a].perm[MV[b].perm[i]] === m.perm[i])) return [a, b];
    throw new Error('no face turns for ' + m.name);
  });
  const steps = n => {
    const P = chain(n).filter(x => x.from).map(x => {
      const ms = x.ms.flatMap(i => plain[i]), t0 = times[at(x.k0)], t1 = times[at(CLEAR[x.c])], a = Math.min(t0, t1), b = Math.max(t0, t1);
      return (REV ? ms.map(inv).reverse() : ms).map((move, i) => ({ move, t: a + (b - a) * (i + 1) / (ms.length + 1) }));
    });
    return (REV ? P.reverse() : P).flat();
  };
  const top = rank.slice(0, 300).map(n => ({ state: n.s.join(''), total: n.total, score: n.score, a: times[at(CLEAR[n.c])], b: times[at(CLEAR[n.run.last])], moves: steps(n) }));
  writeFileSync(opt.json, JSON.stringify(top));
}
