// Works out the turns by following many possible cubes through the video at once. At every frame each cube either
// stays as it is, or is replaced by cubes one to three turns away that explain that frame clearly better. Run forwards
// from the scramble or backwards from solved; meet() then looks for a cube that both directions reach at the same time.
import * as p from '../pose.mjs';
import { FACE_MOVES, MOVES as MV, applyAll, scramble, solved } from '../../public/cube.js';

// 18 face turns, then 9 slices. A slice keeps the corners still and moves the centres; it is stored as a centre-fixed
// state plus a change of orientation.
export const M = FACE_MOVES.map(name => ({ name, perm: MV[name].perm, ax: 'URFDLB'.indexOf(name[0]), rot: null, cost: 0, moving: Uint8Array.from(MV[name].perm, (v, i) => +(v !== i)) }));
for (const [sl, ro, axis] of [['M', 'x', 1], ['E', 'y', 0], ['S', 'z', 2]]) for (const suf of ['', '2', "'"]) for (const rs of ['', '2', "'"]) {
  const a = MV[sl + suf].perm, m = MV[ro + rs], c = Uint8Array.from({ length: 54 }, (_, i) => a[m.perm[i]]);
  if (![4, 13, 22, 31, 40, 49].every(i => c[i] === i)) continue;
  const v = [0, 0, 0]; v[m.axis] = -m.angle;
  M.push({ name: sl + suf, perm: c, ax: 6 + axis, rot: p.rotvec(...v), cost: sl === 'M' ? 1 : 3, moving: Uint8Array.from(a, (v, i) => +(v !== i)) });
}
// Not a shift-and-xor generator: its numbers are linear in each other, so both halves of the hash would clash together.
const Z = new Int32Array(864); { let x = 88172645; for (let i = 0; i < 864; i++) { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; Z[i] = t ^ (t >>> 14); } }
export const hash = s => { let a = 0, b = 0; for (let i = 0; i < 54; i++) { const q = i * 8 + s[i]; a ^= Z[q]; b ^= Z[q + 432]; } return (a >>> 0) * 2097152 + (b >>> 11); };
export const turn = (s, m, out = new Uint8Array(54)) => { const P = M[m].perm; for (let i = 0; i < 54; i++) out[i] = s[P[i]]; return out; };
// Runs of up to three turns, leaving out ones that repeat a face or list opposite faces in both orders.
const next = f => M.map((_, i) => i).filter(i => f < 0 || (M[i].ax !== f && !(M[i].ax % 3 === f % 3 && M[i].ax < f)));
const NEXT = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map(next);

/** For each frame, the score that nine in ten unrelated cubes stay below: anything under this says nothing. */
function luck(frames) {
  const any = Array.from({ length: 50 }, () => applyAll(solved(), scramble(25, p.random)));
  return frames.map(F => {
    const v = any.map(s => { let m = 0; for (const r of F) for (const { f } of r.o) { let t = r.base, i = 0; for (; i < r.n; i++) { if (t + r.R[i] <= m) break; t += r.T[i * 6 + s[f[i]]]; } if (i === r.n && t > m) m = t; } return m; });
    return v.sort((a, b) => a - b)[45];
  });
}

export function follow({ frames, U, start, rev = false, refit = null, opt = {} }) {
  const { width = 800, cost = 2, two = 100, three = 6, gain = 1, spread = 40, one = 200, mid = 1, h1 = 1.6, h2 = 2.6, h3 = 3.6, redo = 10 } = opt, need = [0, h1, h2, h3];
  const chance = luck(frames);
  const N = opt.until ?? frames.length, at = k => (rev ? frames.length - 1 - k : k);
  let memo = new Map(), spun = new Map();
  // Fits of frame k in order of promise, given that the cube was last seen at orientation Q, dt frames ago.
  const options = (k, Q, dt) => {
    let L = memo.get(Q); if (L) return L; L = [];
    for (const r of frames[at(k)]) for (const o of r.o) {
      const by = Q ? p.angle(Q, o.Q) : 0;
      if (Q && dt <= 6 && by > 0.45 + 0.13 * dt) continue; // it cannot spin that fast
      const pen = Q ? Math.min(dt <= 6 ? 3 : 0.8, (by / (0.35 + 0.12 * Math.min(8, dt))) ** 2) : 0;
      if (r.ub - pen > chance[at(k)]) L.push({ r, f: o.f, Q: o.Q, pen, ub: r.ub - pen, P: r });
    }
    L.sort((a, b) => b.ub - a.ub); memo.set(Q, L); return L;
  };
  let bestQ, bestP;
  // moving: pieces of a layer in mid turn, which say nothing.
  const fit = (s, L, need, moving) => {
    let b = need; bestQ = null;
    for (const x of L) {
      if (x.ub <= b) break;
      const { T, R, n } = x.r, f = x.f, lim = b + x.pen; let t = x.r.base, i = 0;
      if (moving) for (; i < n; i++) { if (t + R[i] <= lim) break; if (!moving[f[i]]) t += T[i * 6 + s[f[i]]]; }
      else for (; i < n; i++) { if (t + R[i] <= lim) break; t += T[i * 6 + s[f[i]]]; }
      if (i === n && t > lim) { b = t - x.pen; bestQ = x.Q; bestP = x.P; }
    }
    return b;
  };
  const spin = (Q, m) => { if (!Q || !M[m].rot) return Q; let a = spun.get(Q); if (!a) spun.set(Q, a = {}); return a[m] ??= p.qmul(Q, M[m].rot); };
  const nodes = [{ from: -1, ms: [], k0: 0, k: 0 }], trace = []; let seen = 0;
  let beam = [{ s: start, h: hash(start), Q: null, k: 0, score: 0, node: 0 }], buf = [0, 1, 2, 3].map(() => new Uint8Array(54));
  for (let k = 0; k < N; k++) {
    const u = U[at(k)], fl = chance[at(k)]; if (u - fl < 1.5) { trace.push(null); continue; }
    memo = new Map(); const out = new Map(); let lead = -1e9; seen++;
    const put = (h, item) => { const old = out.get(h); if (!old || old.score < item.score) { out.set(h, item); if (item.score > lead) lead = item.score; } };
    // Fit this frame again for the likeliest cubes, starting from where each was last seen.
    if (refit && k > 0) beam.slice(0, redo).forEach(b => {
      if (!b.P || k - b.k > 12) return;
      const v = fit(b.s, options(k, b.Q, k - b.k), 0); if (bestQ && v > u - 0.7) return;
      const r = refit(at(k), b.s, bestQ && v > fl + 0.2 * (u - fl) ? { q: bestQ, x: bestP.x, y: bestP.y, s: bestP.s } : { q: b.Q, x: b.P.x, y: b.P.y, s: b.P.s }, 80, Math.min(1.6, 0.7 + 0.2 * (k - b.k)));
      if (r) { frames[at(k)].push(r); memo = new Map(); }
    });
    for (const b of beam) {
      const v = fit(b.s, options(k, b.Q, k - b.k), fl); b.v = v;
      const c = bestQ ? { ...b, Q: bestQ, P: bestP, k, score: b.score + v - fl } : { ...b }; b.next = c; put(b.h, c);
    }
    // Three turns at once are only tried when nothing likely explains the frame.
    const known = beam.some(b => b.v > fl + 0.75 * (u - fl) && b.next.score > lead - 12);
    if (k > 0) beam.forEach((b, rank) => {
      if (rank >= one || b.v > u - 0.7) return;
      const dt = k - b.k, base = b.score - fl;
      const add = (s, Q, ms, c) => {
        // A state that would be dropped anyway is not worth scoring in full.
        const pay = c + Math.max(0, ms.length - 1 - 0.7 * dt) * 2.5, v = fit(s, options(k, Q, dt), Math.max(fl + need[ms.length], b.v + gain, lead - spread - base + pay));
        if (!bestQ) return;
        const h = hash(s), score = base + v - pay, old = out.get(h); if (old && old.score >= score) return;
        put(h, { s: s.slice(), h, Q: bestQ, P: bestP, k, score, node: nodes.push({ from: b.node, ms: ms.slice(), k0: b.k, k }) - 1 });
      };
      const again = b.deep === seen - 1; if (!again) b.next.deep = seen; // neighbouring frames show nearly the same, so look far every other time
      const deep = again ? 1 : !known && rank < three && b.v < u - 3 ? 3 : rank < two && b.v < u - 2 ? 2 : 1;
      // A frame may catch the turn half way: the rest of the cube still shows, in the old state and the new one alike.
      if (mid) for (let m = 0; m < M.length; m++) {
        const pay = cost + M[m].cost, v = fit(b.s, options(k, b.Q, dt), Math.max(fl + mid, b.v + 0.8 * gain, lead - spread - base + pay), M[m].moving);
        if (!bestQ) continue;
        const s = turn(b.s, m), h = hash(s), score = base + v - pay, old = out.get(h); if (old && old.score >= score) continue;
        put(h, { s, h, Q: spin(bestQ, m), P: bestP, k, score, node: nodes.push({ from: b.node, ms: [m], k0: b.k, k }) - 1 });
      }
      const go = (s, Q, ax, ms, c) => {
        for (const m of NEXT[ax + 1]) { const t = turn(s, m, buf[ms.length]), q = spin(Q, m), cc = c + cost + M[m].cost; ms.push(m); add(t, q, ms, cc); if (ms.length < deep) go(t, q, M[m].ax, ms, cc); ms.pop(); }
      };
      go(b.s, b.Q, -1, [], 0); // the same face may turn again: a half turn is often done in two steps
    });
    beam = [...out.values()].filter(b => b.score > lead - spread).sort((a, b) => b.score - a.score).slice(0, width);
    if (k % 8 === 0) spun = new Map();
    trace.push({ h: Float64Array.from(beam, b => b.h), score: Float32Array.from(beam, b => b.score), node: Int32Array.from(beam, b => b.node), seen: Int32Array.from(beam, b => b.k) });
  }
  // How much of what each frame could show is explained by the winning line of turns, in the order followed.
  const line = []; for (let n = beam[0].node; n >= 0; n = nodes[n].from) line.unshift(n);
  const proof = []; let s = start, j = 0;
  for (let k = 0; k < N; k++) {
    while (j + 1 < line.length && nodes[line[j + 1]].k <= k) { for (const m of nodes[line[++j]].ms) s = turn(s, m); }
    const u = U[at(k)], fl = chance[at(k)]; if (u - fl < 1.5) { proof.push(null); continue; }
    let m = 0; for (const r of frames[at(k)]) for (const { f } of r.o) { let t = r.base, i = 0; for (; i < r.n; i++) { if (t + r.R[i] <= m) break; t += r.T[i * 6 + s[f[i]]]; } if (i === r.n && t > m) m = t; }
    proof.push(Math.max(0, (m - fl) / (u - fl)));
  }
  while (trace.length < frames.length) trace.push(null);
  if (rev) trace.reverse();
  // Frames counted in video order from here on.
  return { proof, nodes: nodes.map(n => ({ ...n, k0: at(n.k0), k: at(n.k) })), trace, end: beam.slice(0, 200).map(b => ({ s: b.s, score: b.score, node: b.node })) };
}
export const inverse = m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'");
/** Turns that lead to a node, in video order: [{ ms: names, k0, k }]. */
export function path(run, node, rev) {
  const out = []; for (let n = node; n > 0; n = run.nodes[n].from) { const x = run.nodes[n]; out.unshift({ ms: x.ms.map(i => M[i].name), k0: x.k0, k: x.k }); }
  return rev ? out.reverse().map(x => ({ ms: x.ms.map(inverse).reverse(), k0: x.k, k: x.k0 })) : out;
}
