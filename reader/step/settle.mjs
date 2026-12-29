// node reader/step/settle.mjs <solve.json> <out.json> <run.json ...>   Turns the forward and backward runs into an answer.
// Joined: some guess of a forward run and some guess of a backward run are the same cube at the same moment. There are
// 4e19 cube states, so that does not happen by accident. Otherwise each end is reported only as far as separate runs,
// which search with different luck, agree on it.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FACE_MOVES, MOVES, applyAll, isSolved } from '../../public/cube.js';

const inv = m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'");
const FIXED = [4, 13, 22, 31, 40, 49];
const plain = new Map(FACE_MOVES.map(m => [m, [m]])); // slices as two face turns, because the app keeps the centres fixed
for (const m of ['M', 'E', 'S'].flatMap(s => [s, s + '2', s + "'"])) {
  const a = MOVES[m].perm, axis = MOVES[m].axis;
  for (const r of ['x', 'y', 'z'].flatMap(s => [s, s + '2', s + "'"])) {
    const c = Uint8Array.from({ length: 54 }, (_, i) => a[MOVES[r].perm[i]]); if (MOVES[r].axis !== axis || !FIXED.every(i => c[i] === i)) continue;
    for (const x of FACE_MOVES) for (const y of FACE_MOVES) if (x < y && MOVES[x].axis === axis && MOVES[y].axis === axis && c.every((v, i) => v === MOVES[x].perm[MOVES[y].perm[i]])) plain.set(m, [x, y]);
  }
}
/** Add up turns of one layer that belong together (F F = F2, B F B' = F), so false starts disappear. */
export function tidy(moves, within = .7) {
  const out = [], n = m => (m.endsWith('2') ? 2 : m.endsWith("'") ? 3 : 1);
  for (const m of moves) {
    let j = out.length - 1; while (j >= 0 && out[j].move[0] !== m.move[0] && MOVES[out[j].move].axis === MOVES[m.move].axis) j--;
    if (j < 0 || out[j].move[0] !== m.move[0] || m.t - out[j].t > within) { out.push({ ...m }); continue; }
    const q = (n(out[j].move) + n(m.move)) % 4; if (q) out[j] = { move: m.move[0] + ['', '', '2', "'"][q], t: m.t }; else out.splice(j, 1);
  }
  return out.sort((a, b) => a.t - b.t);
}
export function settle(runs, times) {
  const list = runs.map(r => ({ ...r, by: new Map(r.nodes.map(n => [n.id, n])) })), F = list.filter(r => !r.rev), B = list.filter(r => r.rev);
  const path = (r, id) => { const o = []; for (let n = r.by.get(id); n; n = r.by.get(n.from)) o.unshift(n); return o; };
  const moves = (r, ns) => { // in the order they happened
    const o = ns.flatMap(n => { const ms = n.turns.flatMap(m => plain.get(m)); return (r.rev ? ms.map(inv).reverse() : ms).map((move, i) => ({ move, t: times[n.k] + i * .001 })); });
    return r.rev ? o.sort((a, b) => a.t - b.t) : o;
  };
  // 1. do the two directions meet?
  let best = null;
  for (const b of B) {
    const at = new Map(); for (const n of b.nodes) if (!n.turning) { const key = n.k + n.s, o = at.get(key); if (!o || o.score < n.score) at.set(key, n); }
    for (const f of F) for (const n of f.nodes) { if (n.turning) continue; const m = at.get(n.k + n.s); if (m && (!best || n.score + m.score > best.v)) best = { v: n.score + m.score, f, b, n, m }; }
  }
  if (best) {
    const start = moves(best.f, path(best.f, best.n.id)), end = moves(best.b, path(best.b, best.m.id)), t = times[best.n.k];
    return { joined: true, moves: tidy([...start, ...end]), start: tidy(start), end: tidy(end), startTo: t, endFrom: t, score: best.v };
  }
  // 2. no: keep only what two runs of the same direction agree on
  const agreed = (R, first) => {
    if (R.length < 2) return { ns: [], r: null, to: first }; // a single run cannot be checked, so it only counts if it joins
    const main = [...R].sort((x, y) => top(y) - top(x))[0], other = R.filter(r => r !== main).map(r => r.best), ns = main.best;
    let last = 0;
    for (let i = 0, wrong = 0; i < ns.length && wrong < 24; i++) { const ok = other.some(o => [-3, -2, -1, 0, 1, 2, 3].some(d => o[i + d]?.s === ns[i].s)); if (ok) { last = i; wrong = 0; } else wrong++; }
    return { r: main, ns: ns.slice(0, last + 1), to: ns[last].k };
  };
  const top = r => r.by.get(r.best.at(-1).id).score;
  const f = agreed(F, 0), b = agreed(B, times.length - 1);
  let start = f.r ? tidy(moves(f.r, f.ns)) : [], end = b.r ? tidy(moves(b.r, b.ns)) : [], startTo = times[f.to], endFrom = times[b.to];
  if (startTo > endFrom) { const cut = (startTo + endFrom) / 2; start = start.filter(m => m.t < cut); end = end.filter(m => m.t >= cut); startTo = endFrom = cut; } // they overlap but disagree, so at least one is wrong there
  return { joined: false, moves: [...start, ...end], start, end, startTo, endFrom };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { times } = await import('../frames.mjs'), [solve, out, ...files] = process.argv.slice(2), first = JSON.parse(readFileSync(solve)).startState;
  const r = settle(files.map(f => JSON.parse(readFileSync(f))), times);
  if (r.joined && !isSolved(applyAll(Uint8Array.from(first), r.moves.map(m => m.move)))) throw new Error('the joined turns do not solve the cube');
  writeFileSync(out, JSON.stringify(r));
}
