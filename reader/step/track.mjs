// node reader/step/track.mjs <solve.json> out=<file> [rev=1] [frames=<how many>] [sec=<time allowed>] [beam=60] [seed=1] [blind=2]
// Step by step: follow the cube from a known state, one frame at a time. A guess is a cube state, a pose, and maybe one
// layer part-way through a turn. In every frame each guess moves a little, or starts, continues or finishes a turn,
// and is judged by how well the simulated cube matches the picture. Many guesses are kept, so a turn that was hidden
// or blurred can be settled by later frames.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, frame, times } from '../frames.mjs';
import { MOVES, solved } from '../../public/cube.js';
import { gains, indexed, learn, makeTable } from './paint.mjs';
import { rand, agreement, angleBetween, climb, match, nudge, prepare, tryTurn, qmul, seed, turnQ } from './render.mjs';

const opt = Object.fromEntries(process.argv.slice(3).map(a => { const i = a.indexOf('='), v = a.slice(i + 1); return [a.slice(0, i), v === '' || isNaN(v) ? v : +v]; }));
const REV = !!opt.rev, BEAM = opt.beam ?? 60, TEMPER = opt.temper ?? .35, TURN = opt.turn ?? 4.5, MARGIN = opt.margin ?? 22, HALF = Math.PI / 2;
const LEADS = opt.leads ?? 5;
seed(opt.seed ?? 1);

// Layers: axis*3 + 0,1,2. Turning a layer by q quarter turns (right-hand rule) gives a state with fixed centres; a
// middle layer therefore also turns the whole cube.
export const LAYERS = [];
for (let axis = 0; axis < 3; axis++) for (let l = -1; l < 2; l++) {
  const quarter = [];
  for (const q of [1, 2, 3]) {
    const want = q === 3 ? -1 : q, eq = (a, b) => Math.abs(Math.cos(a) - Math.cos(b)) + Math.abs(Math.sin(a) - Math.sin(b)) < 1e-6;
    const name = (letters, ang) => Object.keys(MOVES).find(m => letters.includes(m[0]) && !m.includes('w') && MOVES[m].axis === axis && eq(MOVES[m].angle, ang));
    if (l) { const m = Object.keys(MOVES).find(m => /^[URFDLB][2']?$/.test(m) && MOVES[m].axis === axis && MOVES[m].layers[0] === l && eq(MOVES[m].angle, want * HALF)); quarter[q] = { name: m, perm: MOVES[m].perm, rot: null }; continue; }
    const a = MOVES[name('MES', want * HALF)].perm, r = MOVES[name('xyz', -want * HALF)].perm; // slice, then turn the picture back
    quarter[q] = { name: name('MES', want * HALF), perm: Uint8Array.from({ length: 54 }, (_, i) => a[r[i]]), rot: turnQ(axis, want * HALF) };
  }
  LAYERS.push({ axis, l, quarter });
}
// Not a shift-and-xor generator: its numbers are linear in each other, so different cubes could share a hash.
const Z = new Int32Array(864); { let x = 88172645; for (let i = 0; i < 864; i++) { x = (x + 0x6d2b79f5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; Z[i] = t ^ (t >>> 14); } }
const hash = s => { let a = 0, b = 0; for (let i = 0; i < 54; i++) { const q = i * 8 + s[i]; a ^= Z[q]; b ^= Z[q + 432]; } return (a >>> 0) * 2097152 + (b >>> 11); };
const permute = (s, p) => { const o = new Uint8Array(54); for (let i = 0; i < 54; i++) o[i] = s[p[i]]; return o; };
const cache = new Map();
function turned(n, layer, q) { // state after q quarter turns, with its hash
  let m = cache.get(n.h); if (!m) cache.set(n.h, m = []);
  const k = layer * 4 + q; if (m[k]) return m[k];
  const s = permute(n.s, LAYERS[layer].quarter[q].perm); return m[k] = { s, h: hash(s) };
}
const turnPose = (p, rot) => { const q = qmul(p, rot); return [q[0], q[1], q[2], q[3], p[4], p[5], p[6]]; };

const spin = (p, axis, a) => turnPose(p, turnQ(axis, a)); // the whole cube, about one of its own axes
const STEPS = [.3, .6, .9, 1.2, HALF, 1.9, 2.3, 2.7, Math.PI].flatMap(a => [a, -a]);
const paint = (() => { const b = readFileSync(path.join(DIR, 'paint.bin')), f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); return Array.from({ length: 8 }, (_, c) => f.slice(c * 32768, (c + 1) * 32768)); })();
const ends = JSON.parse(readFileSync(path.join(DIR, 'ends.json'))), START = Uint8Array.from(JSON.parse(readFileSync(process.argv[2])).startState);
const SIZE = Math.sqrt(ends.start[6] * ends.end[6]);
let table = makeTable(paint);
const gain = gains(), N = times.length, order = Array.from({ length: N }, (_, i) => (REV ? N - 1 - i : i)).slice(0, opt.frames ?? N);

const s0 = REV ? solved() : START, p0 = REV ? ends.end : ends.start;
let id = 0;
const nodes = []; // every surviving guess, for tracing back
const node = (n, k) => { n.id = id++; n.k = k; nodes.push(n); return n; };
let beam = [node({ s: s0, h: hash(s0), layer: 0, a: 0, p: p0, v: null, score: 0, from: null, turns: [] }, order[0])];
const log = [];

/** How far a pose moved from `o`, as a penalty. Hands move the cube fast, but not that fast. */
const moved = (q, o, dt) => .5 * (angleBetween(q, o) / (.22 * dt)) ** 2 + .5 * ((q[4] - o[4]) ** 2 + (q[5] - o[5]) ** 2) / (9 * dt) ** 2 + .5 * (Math.log(q[6] / o[6]) / (.03 * dt)) ** 2 + .5 * (Math.log(q[6] / SIZE) / .1) ** 2;
const cap = v => Math.min(v, 6 + .15 * v);
function carry(p, from, to) { // apply the motion from -> to (both poses) to p
  const f = [from[0], -from[1], -from[2], -from[3]], d = qmul(to, f), q = qmul(d, p), n = Math.hypot(...q);
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n, p[4] + to[4] - from[4], p[5] + to[5] - from[5], p[6] * to[6] / from[6]];
}

// A still picture shows the same misleading reflection or finger again and again, so it counts for less than a new view.
function news(im, before, p) {
  let d = 0, n = 0; const r = p[6] * 2.3;
  if (before) for (let y = p[5] - r | 0; y < p[5] + r; y += 4) for (let x = p[4] - r | 0; x < p[4] + r; x += 4) { if (x < 0 || y < 0 || x >= 640 || y >= 360) continue; const a = im[y * 640 + x], b = before[y * 640 + x]; d += Math.min(12, Math.abs((a >> 10) - (b >> 10)) + Math.abs((a >> 5 & 31) - (b >> 5 & 31)) + Math.abs((a & 31) - (b & 31))); n++; }
  return n ? Math.min(1, Math.max(opt.still ?? .2, (d / n / (opt.news ?? 5)) ** 2)) : 1;
}
const views = new Map(); // recent frames, ready to compare
function view(step, p) {
  let v = views.get(step); if (v) return v;
  const k = order[step], f = frame(k), im = indexed(f, gain(f)); v = { im, fresh: step ? news(im, view(step - 1, p).im, p) : 1 };
  views.set(step, v); views.delete(step - 60); return v;
}
const keyOf = n => n.h * 32 + (n.a ? 1 + n.layer * 2 + (n.a > 0 ? 1 : 0) : 0);
const prune = (list, size) => { list.sort((a, b) => b.score - a.score); const front = list.length ? list[0].score : 0; return list.filter(n => n.score > front - MARGIN).slice(0, size); };
/** Move every guess on by one frame. */
function advance(beam, step) {
  const k = order[step], dt = Math.min(3, Math.max(1, Math.abs(times[k] - times[order[step - 1]]) / .066)), { im, fresh } = view(step, beam[0].p);
  const next = new Map(); let front = -1e9;
  const value = (s, layer, o) => (q, a) => TEMPER * match(im, table, s, q, layer, a, .85) - cap(moved(q, o, dt)) * .5;
  const offer = n => {
    const key = keyOf(n), old = next.get(key);
    if (!old || old.score < n.score) next.set(key, n); if (n.score > front) front = n.score;
  };
  const leaders = []; cache.clear();
  beam.forEach((n, rank) => {
    if (n.score < front - MARGIN - 25) return;
    // Leaders: the best guess for each clearly different pose. They search widely.
    const lead = leaders.length < LEADS && leaders.every(L => angleBetween(L.a, n.p) > .2 || Math.hypot(L.a[4] - n.p[4], L.a[5] - n.p[5]) > 7 || Math.abs(L.t - n.a) > .4 || (n.a && L.l !== n.layer));
    // 1. where did the cube go? The best guesses look hard; the others also try the motion the leaders found.
    const val = value(n.s, n.layer, n.p), starts = [n.p];
    if (n.v) starts.push(carry(n.p, n.v, n.p));
    for (const L of leaders) starts.push(carry(n.p, L.a, L.b));
    if (n.a) for (const d of [.5, -.5]) starts.push([n.p, n.a + d], [spin(n.p, LAYERS[n.layer].axis, -d), n.a + d], [spin(n.p, LAYERS[n.layer].axis, -2 * d), n.a + 2 * d]);
    if (lead) for (let axis = 0; axis < 3; axis++) for (const d of [.45, .9, -.45, -.9]) starts.push(spin(n.p, axis, d));
    let best = null; for (const s of starts) { const p = s.length === 2 ? s[0] : s, a = s.length === 2 ? s[1] : n.a, e = val(p, a); if (!best || e > best.e) best = { p, a, e }; }
    const hard = lead || rank < 4; let r;
    if (lead) for (let i = 0; i < 400; i++) { // the hands may have flicked the cube round
      const g = () => rand() + rand() + rand() - 1.5, w = 1.1, d = i % 3 ? 14 : 50, p = nudge(i & 1 ? best.p : n.p, g() * w, g() * w, g() * w, g() * d, g() * d, 1), e = val(p, best.a); if (e > best.e) best = { p, a: best.a, e };
    }
    if (hard) { r = climb(val, best.p, best.a, 160, 1.6, n.a ? .5 : 0); const r2 = climb(val, best.p, best.a, 160, .7, n.a ? .5 : 0); if (r2.e > r.e) r = r2; if (lead) leaders.push({ a: n.p, b: r.p, t: n.a, l: n.layer }); } else r = climb(val, best.p, best.a, 36, .7, n.a ? .5 : 0);
    const put = (st, layer, a, p, e, cost, turns) => offer({ s: st.s, h: st.h, layer, a, p, v: n.p, score: n.score + e * fresh - cost, e, from: n, turns });
    // 2. stay, or let the current turn run on or finish
    const cands = [];
    const consider = (layer, total, pose, base, cost, pre, wide, quick) => { // total: angle of the layer from the state `base`
      const q = Math.round(total / HALF), rest = total - q * HALF, qq = ((q % 4) + 4) % 4, small = Math.abs(rest) < .12, Lq = qq && LAYERS[layer].quarter[qq];
      const st = qq ? turned(base, layer, qq) : base, rot = Lq && Lq.rot; let p = rot ? turnPose(pose, rot) : pose, o = rot ? turnPose(n.p, rot) : n.p;
      if (wide) { p = spin(p, LAYERS[layer].axis, -total); o = spin(o, LAYERS[layer].axis, -total); }
      const c = cost + (wide ? 1 : 0) + (qq ? TURN + (Math.abs(q) > 1 ? 1 : 0) + (Lq.rot ? 1.5 : 0) : 0) + (small ? 0 : .8);
      cands.push({ st, layer, a: small ? 0 : rest, p, o, e: quick === undefined ? value(st.s, layer, o)(p, small ? 0 : rest) : TEMPER * tryTurn(layer, total, small ? 1 : .85) - quick, cost: c, turns: qq ? [...pre, Lq.name] : pre });
    };
    if (!n.a) put(n, 0, 0, r.p, r.e, 0, []); else { consider(n.layer, 0, r.p, n, 0, []); consider(n.layer, r.a, r.p, n, 0, []); for (const d of STEPS) if (Math.abs(d) < 2) consider(n.layer, r.a + d, r.p, n, Math.abs(d) > 1.6 ? 1.5 : 0, []); }
    // 3. start a new turn (from here, or right after finishing the current one)
    const bases = [[n, r.p, 0, []]];
    if (n.a) { const q = n.a > 0 ? 1 : 3, L = LAYERS[n.layer].quarter[q]; bases.push([turned(n, n.layer, q), L.rot ? turnPose(r.p, L.rot) : r.p, TURN + (L.rot ? 1.5 : 0) + 1, [L.name]]); }
    const save = n.p;
    for (const [b, p, c, pre] of bases) {
      n.p = b === n || p === r.p ? save : turnPose(save, LAYERS[n.layer].quarter[n.a > 0 ? 1 : 3].rot);
      const wides = [], quick = cap(moved(p, n.p, dt)) * .5; prepare(im, table, b.s, p);
      for (let layer = 0; layer < 9; layer++) { if (n.a && layer === n.layer) continue; for (const d of STEPS) { const far = Math.abs(d) > 1.6 ? 1 : 0; consider(layer, d, p, b, c + far, pre, false, quick); if (rank < 14 && layer % 3 !== 1 && !far) wides.push([layer, d]); } }
      for (const [layer, d] of wides) consider(layer, d, p, b, c, pre, true);
    }
    n.p = save;
    if (lead) { // a turn while the hands also move the cube
      for (let i = 0; i < 450; i++) {
        const g = () => rand() + rand() + rand() - 1.5, w = .8, d = (.25 + 1.4 * rand()) * (rand() < .5 ? 1 : -1);
        consider(rand() * 9 | 0, d, nudge(i & 1 ? r.p : n.p, g() * w, g() * w, g() * w, g() * 12, g() * 12, 1), n, 0, []);
      }
    }
    cands.sort((x, y) => y.e * fresh - y.cost - x.e * fresh + x.cost);
    const used = new Set(); let done = 0;
    for (const c of cands) {
      const got = n.score + c.e * fresh - c.cost; if (got < front - MARGIN) break;
      // Turns that nothing in the picture speaks for are only guessed from the best few, or they would crowd out the rest.
      if (rank >= (opt.blind ?? 2) && !n.a && (c.turns.length || c.a) && c.e < r.e + .4) continue;
      const key = c.st.h * 32 + (c.a ? 1 + c.layer * 2 + (c.a > 0 ? 1 : 0) : 0); if (used.has(key)) continue; used.add(key);
      const old = next.get(key); if (old && old.score > got + 4) continue;
      if (done++ < (hard ? 12 : 4)) { const x = climb(value(c.st.s, c.layer, c.o), c.p, c.a, hard ? 50 : 20, .6, c.a ? .4 : 0); if (Math.abs(x.a) <= .86) { c.p = x.p; c.a = x.a; c.e = x.e; } }
      put(c.st, c.layer, c.a, c.p, c.e, c.cost, c.turns);
    }
  });
  return prune([...next.values()], BEAM).map(n => node(n, k));
}
const fits = (n, step) => { const { im } = view(step, n.p); return agreement(im, table, n.s, n.p, n.layer, n.a); };
/** How well the best guess explained the frames since `step`, 0 to 1. */
function doubt(top, from, to) { let own = 0, seen = 0; for (let n = top, i = to; i > from && n; i--, n = n.from) { const g = fits(n, i); own += g.share * g.seen; seen += g.seen; } return seen ? 1 - own / seen : 1; }

// Work in short stretches. The search has luck in it, so each stretch is tried more than once, and a stretch that is
// poorly explained is tried again from further back. All tries are judged by the same score, so the best one shows.
const CHUNK = opt.chunk ?? 10, MOST = opt.tries ?? 4;
const T0 = Date.now(), SEC = opt.sec ?? 1e9; // time allowed: a busy computer gets fewer tries, not a longer wait
let past = beam, pastStep = 0, runs = 0;
for (let at = 0; at < order.length - 1;) {
  const to = Math.min(order.length - 1, at + CHUNK), pool = new Map(); let best = -1e9, calm = 0, tries = 0;
  while (tries < MOST) {
    const back = tries >= 2 && at > 0, began = Date.now(); let b = back ? past : beam;
    for (let step = back ? pastStep : at; step < to; step++) { b = advance(b, step + 1); runs++; }
    for (const n of b) { const key = keyOf(n), old = pool.get(key); if (!old || old.score < n.score) pool.set(key, n); }
    tries++; const gain = b[0].score - best; best = Math.max(best, b[0].score);
    const left = SEC * 1000 - (Date.now() - T0), need = (Date.now() - began) * (order.length - to) / CHUNK / (back ? 2 : 1);
    if (left < need * 1.7) break;
    calm = Math.abs(gain) < 4 ? calm + 1 : 0;
    if (tries >= 2 && calm && doubt([...pool.values()].sort((x, y) => y.score - x.score)[0], at, to) < .1 * calm) break;
  }
  past = beam; pastStep = at; beam = prune([...pool.values()], BEAM); at = to;
  const step = to, k = order[to], im = view(to, beam[0].p).im, fresh = view(to, beam[0].p).fresh;
  const top = beam[0]; { const g = agreement(im, table, top.s, top.p, top.layer, top.a); log.push({ k, fresh, e: match(im, table, top.s, top.p, top.layer, top.a, 1), share: g.share, seen: g.seen }); }
  // 4. keep learning the light: use what most guesses agreed on about a second ago
  if (step > 20) {
    let n = top; const trail = []; while (n && trail.length < 26) { trail.push(n); n = n.from; }
    for (const x of trail.slice(14)) { if (x.a || !x.from || x.from.a || x.from.h !== x.h ) continue; const m = indexed(...(f => [f, gain(f)])(frame(x.k))), g = agreement(m, table, x.s, x.p); if (g.share < .85 || g.seen < 12 * SIZE * SIZE / 1000) continue; learn(paint, m, x.s, x.p, .35, table); }
    table = makeTable(paint);
  }
  if (opt.verbose) console.log(tries, k, times[k].toFixed(1), 'n', beam.length, 'e', log.at(-1).e.toFixed(0), 'agree', log.slice(-10).map(x => x.share.toFixed(1).slice(-2)).join(''), 'new', log.slice(-10).map(x => (x.fresh * 9).toFixed(0)).join(''), 'score', top.score.toFixed(0), trail(top).map(x => x.turns.join(' ')).filter(Boolean).slice(-8).join(' '));
}
function trail(n) { const o = []; for (; n; n = n.from) o.unshift(n); return o; }
if (opt.out) {
  const keep = nodes.map(n => ({ id: n.id, from: n.from ? n.from.id : -1, k: n.k, s: n.s.join(''), turning: n.a ? 1 : 0, score: +n.score.toFixed(2), turns: n.turns }));
  writeFileSync(opt.out, JSON.stringify({ rev: REV, log, nodes: keep, best: trail(beam[0]).map(n => ({ id: n.id, k: n.k, p: n.p.map(v => +v.toFixed(4)), layer: n.layer, a: +n.a.toFixed(3), s: n.s.join(''), e: +(n.e ?? 0).toFixed(2), turns: n.turns })) }));
}
