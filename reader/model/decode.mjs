// Works out the turns from what the networks read, with one beam search from the scramble and one, in reverse, from the
// solved cube. The method (readings scored against cube states, misreadings with a fixed probability, no turn while
// nothing moved, joining across a gap) follows cubevision's crates/cube-decode (https://github.com/10FX/cubevision,
// Apache-2.0), written anew in JavaScript for this project's cube model, without its other parts.
//
// A reading is { t, moved, faces }: moved false means the picture did not change since the reading before; faces
// come from face() below: L[cell * 6 + colour] is the log-probability of that colour in that cell.
import { FACE_MOVES, MOVES, solved } from '../../public/cube.js';

export const DEFAULTS = { beam: 1000, deep: 64, cost: 1.8, slice: 2.2, misread: 0.5, correlation: 0.3, fresh: 0.5, minTurn: 0.07, bridge: 6 };
export const ROT = [[0, 1, 2, 3, 4, 5, 6, 7, 8], [6, 3, 0, 7, 4, 1, 8, 5, 2], [8, 7, 6, 5, 4, 3, 2, 1, 0], [2, 5, 8, 1, 4, 7, 0, 3, 6]];
const SLOTS = 16384, memory = Array.from({ length: 6 }, () => ({ key: new Int32Array(SLOTS), val: new Float64Array(SLOTS) }));

/** One face read: centre colour, 9 cells of 6 probabilities (null: hidden). `order`: how surely the cells come in our order. */
export function face(centre, cells, { order = 0.97 } = {}) {
  const L = new Float32Array(54); let seen = 0, best = 0;
  for (let i = 0; i < 9; i++) {
    if (i === 4 || !cells[i]) continue;
    seen++; const sum = cells[i].reduce((a, b) => a + b); let top = -99;
    for (let c = 0; c < 6; c++) { const l = Math.log(Math.max(1e-6, cells[i][c] / sum)); L[i * 6 + c] = l; top = Math.max(top, l); }
    best += top;
  }
  const lp = ROT.map((_, k) => Math.log(k ? (1 - order) / 3 : order)); // the four ways the cells can be turned
  return { centre, L, lp, seen, best: best + Math.max(...lp), top: cells.map(p => (p ? p.indexOf(Math.max(...p)) : -1)) };
}

// The hands' turns: 18 face turns, then 9 slices written as the two face turns that leave the centres in place.
export const TOKENS = FACE_MOVES.map(m => [m]);
for (const [a, b] of ['RL', 'UD', 'FB']) for (const s of ['', '2', "'"]) TOKENS.push([a + s, b + { '': "'", 2: '2', "'": '' }[s]]);
const compose = (p, q) => Uint8Array.from(q, i => p[i]), inverse = p => { const o = new Uint8Array(54); p.forEach((x, i) => { o[x] = i; }); return o; };
const TP = TOKENS.map(t => t.map(m => MOVES[m].perm).reduce(compose)), TAX = TOKENS.map(t => MOVES[t[0]].axis);
/** All sequences of n tokens worth trying: { p, ms, slices }. Turns of one axis in a row only as two opposite faces, in one order. */
const SEQ = [[{ p: Uint8Array.from({ length: 54 }, (_, i) => i), ms: [], slices: 0 }]];
export function sequences(n) {
  if (SEQ[n]) return SEQ[n];
  const out = [];
  for (const s of sequences(n - 1)) for (let t = 0; t < 27; t++) {
    const l = s.ms.at(-1);
    if (l !== undefined && TAX[l] === TAX[t] && (l >= 18 || t >= 18 || TOKENS[l][0][0] >= TOKENS[t][0][0] || TAX[s.ms.at(-2)] === TAX[t])) continue;
    out.push({ p: compose(s.p, TP[t]), ms: [...s.ms, t], slices: s.slices + (t >= 18) });
  }
  return SEQ[n] = out;
}
const BACK = []; const backs = n => BACK[n] ??= sequences(n).map(s => ({ ...s, p: inverse(s.p) }));

// Additive hash: exact in a double.
// Not a shift-and-xor generator: its numbers are linear in each other, so different cubes could share a hash.
const Z = new Float64Array(324); { let x = 88172645; const r = () => { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; }; for (let i = 0; i < 324; i++) Z[i] = (r() % 32768) * 4294967296 + r(); }
export const hash = s => { let h = 0; for (let i = 0; i < 54; i++) h += Z[i * 6 + s[i]]; return h; };
const logAdd = (a, b) => (a > b + 20 ? a : b > a + 20 ? b : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));

// The four stickers before a face's centre and the four after it each have 6^4 colourings, so what a reading says about
// every one of them, for each quarter turn, fits in two small tables: half[k * 1296 + colours].
function halves({ L, lp }) {
  const a = new Float64Array(5184), b = new Float64Array(5184);
  for (let k = 0; k < 4; k++) for (const [out, first] of [[a, 0], [b, 5]]) {
    const from = [0, 1, 2, 3].map(j => ROT[k].indexOf(first + j) * 6); let x = k * 1296;
    for (let c = 0; c < 6; c++) for (let d = 0; d < 6; d++) for (let e = 0; e < 6; e++) for (let f = 0; f < 6; f++) out[x++] = L[from[0] + c] + L[from[1] + d] + L[from[2] + e] + L[from[3] + f] + (first ? 0 : lp[k]);
  }
  return [a, b];
}
/** Log-likelihood of reading r if the cube were s seen through permutation p; gives up (-Infinity) below `need`. */
function likely(r, s, p, keep, lost, need) {
  let sum = 0;
  for (let j = 0; j < r.sides.length; j++) {
    if (sum + r.rest[j] <= need) return -Infinity;
    const { f, list } = r.sides[j], { key, val } = memory[f], o = f * 9;
    const x = ((s[p[o]] * 6 + s[p[o + 1]]) * 6 + s[p[o + 2]]) * 6 + s[p[o + 3]], y = ((s[p[o + 5]] * 6 + s[p[o + 6]]) * 6 + s[p[o + 7]]) * 6 + s[p[o + 8]];
    const k = x * 1296 + y, slot = Math.imul(k, 0x9e3779b1) >>> 18; // the same colours come up again and again, so remember them
    if (key[slot] !== k) {
      let all = 0;
      for (let i = 0; i < list.length; i++) {
        const { a, b } = list[i];
        all += logAdd(Math.max(a[x] + b[y], a[1296 + x] + b[1296 + y], a[2592 + x] + b[2592 + y], a[3888 + x] + b[3888 + y]) + keep, lost + list[i].seen * -1.791759469228055);
      }
      key[slot] = k; val[slot] = all;
    }
    sum += val[slot];
  }
  return sum;
}
const same = (a, b) => { // two readings that show the same view
  let n = 0, k = 0;
  for (const f of b.faces) { const g = a.faces.find(x => x.centre === f.centre); if (g) f.top.forEach((c, i) => { if (i !== 4 && c >= 0 && g.top[i] >= 0) { n++; if (c === g.top[i]) k++; } }); }
  return n >= 4 && k >= n / 2;
};

/** Adds to each reading its weight (neighbouring frames repeat each other's mistakes), turns that fit before it, and bounds. */
export function plan(readings, o = DEFAULTS) {
  const keep = Math.log(1 - o.misread), lost = Math.log(o.misread); let moved = false; const out = [];
  for (const r of readings) {
    moved ||= r.moved !== false; if (!r.faces.length) continue;
    const q = out.at(-1), dt = r.t - (q ? q.t : 0), rest = [0], sides = [0, 1, 2, 3, 4, 5].map(f => ({ f, list: r.faces.filter(x => x.centre === f) })).filter(x => x.list.length);
    for (const { list } of [...sides].reverse()) rest.unshift(list.reduce((a, f) => a + logAdd(f.best + keep, lost + f.seen * -1.791759469228055) + 1e-4, rest[0]));
    const share = r.share ?? 1, w = Math.min(1, (q ? dt : 0.07) / o.correlation) * share;
    out.push({ ...r, sides, rest, w: q && same(q, r) ? w : Math.max(w, o.fresh * share), fit: q && !moved ? 0 : Math.min(3, 1 + Math.floor(Math.max(0, dt) / o.minTurn + 0.1)) });
    moved = false;
  }
  return out;
}

/** The best states after each reading. Going back, readings run from the last to the first and turns are undone. */
export function pass(start, R, o = DEFAULTS, back = false) {
  const keep = Math.log(1 - o.misread), lost = Math.log(o.misread), steps = [], n = R.length, seqOf = back ? backs : sequences;
  let cur = [{ s: Uint8Array.from(start), score: 0, h: hash(start), from: null, ms: [] }];
  for (let i = 0; i < n; i++) {
    const r = R[back ? n - 1 - i : i], fit = back ? (i ? R[n - i].fit : 3) : r.fit, most = r.w * r.rest[0], found = new Map();
    for (const m of memory) m.key.fill(-1);
    for (const { list } of r.sides) for (const x of list) [x.a, x.b] = halves(x);
    // What each turn costs on top, if something else than the stickers speaks against it (learn/hints.mjs).
    const more = back ? (i ? R[n - i].extra : null) : r.extra;
    // Threshold: the score of the last state that would be kept, refreshed now and then.
    let floor = -Infinity, since = 0;
    const trim = () => { if (found.size < o.beam) return; const v = Float64Array.from(found.values(), x => x.score).sort(); floor = v[v.length - o.beam]; if (found.size > 3 * o.beam) for (const [k, x] of found) if (x.score < floor) found.delete(k); };
    for (let len = 0; len <= fit; len++) {
      const seqs = seqOf(len), dear = more && seqs.map(q => q.ms.reduce((s, m) => s + more[m], 0)), tries = len === 3 ? Math.min(o.deep, cur.length) : cur.length;
      for (let a = 0; a < tries; a++) {
        const c = cur[a], base = c.score - o.cost * len;
        if (base + most <= floor) break;
        for (let q = 0; q < seqs.length; q++) {
          const { p, slices } = seqs[q], b = base - o.slice * slices - (dear ? dear[q] : 0);
          if (b + most <= floor) continue;
          const l = likely(r, c.s, p, keep, lost, (floor - b) / r.w); if (l === -Infinity) continue;
          const score = b + r.w * l; if (score <= floor) continue;
          let h = 0; for (let k = 0; k < 54; k++) h += Z[k * 6 + c.s[p[k]]];
          const old = found.get(h); if (old && old.score >= score) continue;
          found.set(h, { p, score, h, own: r.w * l, from: c, ms: seqs[q].ms });
          if (++since >= o.beam) { since = 0; trim(); }
        }
      }
    }
    cur = [...found.values()].sort((x, y) => y.score - x.score).slice(0, o.beam);
    for (const x of cur) { const s = new Uint8Array(54), f = x.from.s; for (let k = 0; k < 54; k++) s[k] = f[x.p[k]]; x.s = s; x.p = null; }
    for (const { list } of r.sides) for (const x of list) x.a = x.b = null;
    steps.push(cur);
  }
  return steps; // steps[i][j]: { s, h, score, own, from, ms }
}

/** Turns of the path to a node, as [{ token, a, b }] in the order they were made (between times a and b). */
function path(R, steps, i, node, back) {
  const out = [], n = R.length, end = R[n - 1].t;
  for (; node && node.from; node = node.from, i--) {
    const k = back ? n - 1 - i : i, a = back ? R[k].t : k ? R[k - 1].t : 0, b = back ? (k + 1 < n ? R[k + 1].t : end + 0.1) : R[k].t;
    // Undone turns were tried as inverse(p) with ms in the order they were really made.
    if (node.ms.length) out.push(...(back ? node.ms : [...node.ms].reverse()).map((t, j, l) => ({ token: t, t: a + (b - a) * ((back ? j : l.length - 1 - j) + 1) / (l.length + 1) })));
  }
  return back ? out : out.reverse();
}
const plain = list => list.flatMap(({ token, t }) => TOKENS[token].map(move => ({ move, t })));

/** Turns of one axis in a row merged, those that undo each other dropped. */
export function tidy(moves) {
  for (;;) {
    const out = [];
    for (let i = 0, j; i < moves.length; i = j) {
      const ax = MOVES[moves[i].move].axis, net = new Map();
      for (j = i; j < moves.length && MOVES[moves[j].move].axis === ax; j++) { const { move, t } = moves[j], q = move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1; net.set(move[0], { q: ((net.get(move[0])?.q || 0) + q) % 4, t }); }
      if (j === i + 1) { out.push(moves[i]); continue; }
      out.push(...[...net].filter(([, x]) => x.q).map(([f, x]) => ({ move: f + ['', '', '2', "'"][x.q], t: x.t })).sort((a, b) => a.t - b.t));
    }
    if (out.length === moves.length) return out;
    moves = out;
  }
}

/** Joins the two passes: where they hold the same state, else across a gap of a few turns that has time for them. */
export function join(R, F, B, o = DEFAULTS) {
  const n = R.length, at = k => B[n - 1 - k]; let best = null;
  for (let k = 0; k < n; k++) {
    const m = new Map(at(k).map(x => [x.h, x]));
    for (const f of F[k]) { const b = m.get(f.h); if (b && (!best || f.score + b.score - f.own > best.v)) best = { v: f.score + b.score - f.own, k, f, b }; }
  }
  if (best) return { joined: true, how: 'met', score: best.v, meet: R[best.k].t, moves: tidy(plain([...path(R, F, best.k, best.f, false), ...path(R, B, n - 1 - best.k, best.b, true)])) };
  const v = k => F[k - 1][0].score + at(k)[0].score, gaps = [...Array(n - 1).keys()].map(k => k + 1);
  if (n < 2) return { joined: false, moves: [], start: [], end: [], startTo: R[0].t, endFrom: R[0].t };
  for (const k of gaps.map(k => [R[k].t - R[k - 1].t, k]).sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1])) {
    const most = Math.min(o.bridge, 1 + Math.floor((R[k].t - R[k - 1].t) / o.minTurn)), d1 = Math.min(3, most), d2 = most - d1, seen = new Map();
    const each = (list, seqs, fn) => list.slice(0, 16).forEach(x => { for (const q of seqs) { let h = 0; for (let i = 0; i < 54; i++) h += Z[i * 6 + x.s[q.p[i]]]; fn(h, x, q); } });
    for (let d = 0; d <= d1; d++) each(F[k - 1], sequences(d), (h, x, q) => { const s = x.score - o.cost * d - o.slice * q.slices; if (!(seen.get(h)?.s >= s)) seen.set(h, { s, x, q }); });
    for (let d = 0; d <= d2; d++) each(at(k), backs(d), (h, y, q) => { const a = seen.get(h); if (!a) return; const s = a.s + y.score - o.cost * d - o.slice * q.slices; if (!best || s > best.v) best = { v: s, k, f: a.x, b: y, ms: [...a.q.ms, ...q.ms] }; });
  }
  if (best) {
    const a = R[best.k - 1].t, b = R[best.k].t;
    return { joined: true, how: 'bridged', score: best.v, meet: a, moves: tidy(plain([...path(R, F, best.k - 1, best.f, false), ...best.ms.map((token, j) => ({ token, t: a + (b - a) * (j + 1) / (best.ms.length + 1) })), ...path(R, B, n - 1 - best.k, best.b, true)])) };
  }
  // Never met: each part only as far as the place where both together explain the readings best.
  const k = gaps.reduce((a, b) => (v(b) > v(a) ? b : a)), start = tidy(plain(path(R, F, k - 1, F[k - 1][0], false))), end = tidy(plain(path(R, B, n - 1 - k, at(k)[0], true)));
  return { joined: false, how: 'gap', score: v(k), moves: [...start, ...end], start, end, startTo: R[k - 1].t, endFrom: R[k].t };
}

export function decode(start, readings, o = DEFAULTS) { const R = plan(readings, o); return join(R, pass(start, R, o), pass(solved(), R, o, true), o); }
