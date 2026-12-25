// Puts the runs of beam.mjs together: joins a forward and a backward run, or says how much of each to believe.
import { M, hash, path as steps, turn } from './beam.mjs';

/** The cube at a node, from the turns that lead there. */
const cubeAt = (run, start) => { const memo = new Map([[0, start]]); return n => { const wait = []; let i = n; for (; !memo.has(i); i = run.nodes[i].from) wait.push(i); let s = memo.get(i); for (const j of wait.reverse()) { for (const m of run.nodes[j].ms) s = turn(s, m); memo.set(j, s); } return s; }; };

/** Best place where a forward cube and a backward cube are the same, or one or two unseen turns apart. */
export function meet(F, B, start) {
  let best = null; const cube = cubeAt(F, start), t1 = new Uint8Array(54), t2 = new Uint8Array(54);
  let f = null, kf = -1;
  for (let k = 0; k < F.trace.length; k++) {
    if (F.trace[k]) { f = F.trace[k]; kf = k; }
    let j = k + 1; while (j < B.trace.length && !B.trace[j]) j++;
    const b = B.trace[j]; if (!f || !b) continue;
    const back = new Map(); b.h.forEach((h, i) => back.set(h, i));
    const top = f.score[0] + b.score[0]; if (best && top <= best.total) continue; // cannot be beaten here
    const check = (h, i, ms, cost) => { const q = back.get(h); if (q === undefined) return; const total = f.score[i] + b.score[q] - cost; if (!best || total > best.total) best = { total, a: f.node[i], b: b.node[q], ms: [...ms], k0: kf, k: j }; };
    for (let i = 0; i < f.h.length; i++) {
      check(f.h[i], i, [], 0); if (i >= 60) continue;
      const s = cube(f.node[i]);
      for (let m = 0; m < M.length; m++) { turn(s, m, t1); check(hash(t1), i, [m], 3); for (let n = 0; n < M.length; n++) if (M[n].ax !== M[m].ax) check(hash(turn(t1, n, t2)), i, [m, n], 6); }
    }
  }
  return best && [...steps(F, best.a, false), ...(best.ms.length ? [{ ms: best.ms.map(i => M[i].name), k0: best.k0, k: best.k }] : []), ...steps(B, best.b, true)];
}

/** The part of a one-way run that is worth believing: as far as a second run, with other settings, came to the same
 *  cubes at about the same time, and the video still agrees. Returns { steps, k } with k the last frame covered. */
export function sure(run, other, rev, start) {
  const line = r => { const l = []; for (let n = r.end[0].node; n >= 0; n = r.nodes[n].from) l.unshift(n); return l; };
  const mine = line(run), theirs = line(other), len = run.trace.length, order = k => (rev ? len - 1 - k : k), seen = (r, l, i) => (i < l.length ? order(r.nodes[l[i]].k) : r.proof.length);
  const cube = cubeAt(run, start), cube2 = cubeAt(other, start), H = mine.map(n => hash(cube(n))), H2 = theirs.map(n => hash(cube2(n)));
  let last = 0, until = 0, from = 0;
  for (let i = 0; i < mine.length; i++) {
    const j = H2.findIndex((h, j) => j >= from && h === H[i] && Math.abs(seen(run, mine, i) - seen(other, theirs, j)) <= 12); if (j < 0) { if (i - last > 3) break; continue; }
    last = i; from = j; until = Math.min(seen(run, mine, i + 1), seen(other, theirs, j + 1)) - 1;
  }
  // How much of each frame's evidence the line explains, averaged over the latest 15 useful frames. Once that is low the line is lost, and
  // a later good patch proves nothing.
  let end = 0; const recent = [];
  for (let i = 0; i <= until; i++) { const g = run.proof[i] ?? null; if (g === null) continue; recent.push(g); if (recent.length > 15) recent.shift(); const mean = recent.reduce((x, y) => x + y, 0) / recent.length; if (recent.length === 15 && mean < 0.5) break; if (mean >= 0.6 && g >= 0.5) end = i; }
  while (last > 0 && seen(run, mine, last) > end) last--;
  return { steps: steps(run, mine[last], rev), k: order(end) };
}

/** Adds up turns of the same or opposite faces that follow each other within 0.4 s: U U is U2, and U D' D is U. */
export function tidy(moves) {
  const out = []; let run = [];
  const flush = () => {
    for (const face of new Set(run.map(m => m.move[0]))) {
      const mine = run.filter(m => m.move[0] === face), n = mine.reduce((s, { move }) => s + (move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1), 0) % 4;
      if (n) out.push({ move: face + ['', '', '2', "'"][n], t: mine.at(-1).t });
    }
    run = [];
  };
  for (const m of moves) { const ax = 'URFDLB'.indexOf(m.move[0]) % 3; if (run.length && ('URFDLB'.indexOf(run[0].move[0]) % 3 !== ax || m.t - run.at(-1).t > 0.4)) flush(); run.push(m); }
  flush(); return out;
}
