// A small network that learns what turns look like: a few small grey pictures of the cube around one moment in, the
// turn as the solver would call it out. It trains in seconds on this computer, from the Learn tab's recordings.
export const NONE = 'none', OFFSETS = [-0.27, -0.2, -0.13, -0.067, 0, 0.067, 0.13, 0.2], SIDE = 12, INPUT = OFFSETS.length * SIDE * SIDE, HIDDEN = 48;
/** The turn as seen in a mirror. */
export const mirrored = m => {
  const n = m.replace(/^[RL]/, c => (c === 'R' ? 'L' : 'R')); // M is the same in the mirror, all others go the other way round
  return m === NONE || m[0] === 'M' || m.endsWith('2') ? n : m.endsWith("'") ? n.slice(0, -1) : n + "'";
};
/** pictures: 24 x 24 bytes per frame. The changes between moments, then the middle picture. */
export function look({ pictures, times }, t, { mirror = false, dx = 0, dy = 0 } = {}) {
  const small = OFFSETS.map(o => {
    let i = 0; for (let j = 1; j < times.length; j++) if (Math.abs(times[j] - t - o) < Math.abs(times[i] - t - o)) i = j;
    const p = new Float32Array(SIDE * SIDE);
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) p[(y >> 1) * SIDE + (x >> 1)] += pictures[i * 576 + Math.min(23, Math.max(0, y + dy)) * 24 + Math.min(23, Math.max(0, (mirror ? 23 - x : x) + dx))] / 1020;
    return p;
  });
  const out = new Float32Array(INPUT); let o = 0;
  for (let k = 1; k < small.length; k++) for (let q = 0; q < SIDE * SIDE; q++) out[o++] = 3 * (small[k][q] - small[k - 1][q]);
  for (let q = 0; q < SIDE * SIDE; q++) out[o++] = small[4][q] - 0.5;
  return out;
}
export const chance = (seed = 5) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** takes: [{ pictures, times, turns: [{ move, t }] }] to training examples, moved about a little and mirrored. */
export function examples(takes, { copies = 4, random = chance() } = {}) {
  const X = [], Y = [];
  for (const take of takes) {
    const all = [...take.turns];
    for (let t = take.times[0] + 0.3; t < take.times.at(-1); t += 0.2) if (!take.turns.some(m => Math.abs(m.t - t) < 0.17)) all.push({ move: NONE, t });
    for (const { move, t } of all) for (let k = 0; k < copies; k++) {
      const mirror = k % 2 === 1; X.push(look(take, t + (random() - 0.5) * 0.06, { mirror, dx: Math.round((random() - 0.5) * 4), dy: Math.round((random() - 0.5) * 4) }));
      Y.push(mirror ? mirrored(move) : move);
    }
  }
  return { X, Y };
}

/** net: { classes, w1, b1, w2, b2 } */
function forward(net, x) {
  const C = net.classes.length, a = new Float32Array(HIDDEN), z = new Float32Array(C);
  for (let j = 0; j < HIDDEN; j++) { let s = net.b1[j]; const o = j * INPUT; for (let i = 0; i < INPUT; i++) s += x[i] * net.w1[o + i]; a[j] = s > 0 ? s : 0; }
  for (let c = 0; c < C; c++) { let s = net.b2[c]; for (let j = 0; j < HIDDEN; j++) s += a[j] * net.w2[c * HIDDEN + j]; z[c] = s; }
  const most = Math.max(...z); let sum = 0; for (let c = 0; c < C; c++) sum += z[c] = Math.exp(z[c] - most); for (let c = 0; c < C; c++) z[c] /= sum;
  return { a, z };
}
/** { turn: probability } for one moment. */
export const guess = (net, x) => { const { z } = forward(net, x); return Object.fromEntries(net.classes.map((c, i) => [c, z[i]])); };

// With many recordings, fewer rounds: about ten seconds of work either way.
export function train({ X, Y }, { rounds = Math.max(2, Math.min(10, Math.round(40000 / X.length))), random = chance(9) } = {}) {
  const classes = [...new Set(Y)].sort(), y = Y.map(c => classes.indexOf(c)), C = classes.length, fill = (n, s) => Float32Array.from({ length: n }, () => (random() - 0.5) * s);
  const net = { classes, w1: fill(INPUT * HIDDEN, 2 / Math.sqrt(INPUT)), b1: new Float32Array(HIDDEN), w2: fill(HIDDEN * C, 0.3), b2: new Float32Array(C) };
  const P = [net.w1, net.b1, net.w2, net.b2], M = P.map(p => new Float32Array(p.length)), V = P.map(p => new Float32Array(p.length)), G = P.map(p => new Float32Array(p.length)), order = X.map((_, i) => i); let n = 0;
  for (let r = 0; r < rounds; r++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (let s = 0; s < order.length; s += 32) {
      const batch = order.slice(s, s + 32); G.forEach(g => g.fill(0));
      for (const i of batch) {
        const x = X[i], { a, z } = forward(net, x), da = new Float32Array(HIDDEN); z[y[i]] -= 1;
        for (let c = 0; c < C; c++) { G[3][c] += z[c]; for (let j = 0; j < HIDDEN; j++) { G[2][c * HIDDEN + j] += z[c] * a[j]; da[j] += z[c] * net.w2[c * HIDDEN + j]; } }
        for (let j = 0; j < HIDDEN; j++) if (a[j] > 0) { G[1][j] += da[j]; const o = j * INPUT; for (let q = 0; q < INPUT; q++) G[0][o + q] += da[j] * x[q]; }
      }
      n++; const rate = 0.0015 * Math.sqrt(1 - 0.999 ** n) / (1 - 0.9 ** n);
      P.forEach((p, k) => { const m = M[k], v = V[k], g = G[k], decay = k % 2 ? 0 : 0.02; for (let i = 0; i < p.length; i++) { const d = g[i] / batch.length; m[i] = 0.9 * m[i] + 0.1 * d; v[i] = 0.999 * v[i] + 0.001 * d * d; p[i] -= rate * (m[i] / (Math.sqrt(v[i]) + 1e-8) + decay * p[i]); } });
    }
  }
  return net;
}
const pack = f => Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64'), unpack = s => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
export const toJSON = net => ({ classes: net.classes, input: INPUT, w1: pack(net.w1), b1: pack(net.b1), w2: pack(net.w2), b2: pack(net.b2) });
export const fromJSON = j => (j.input === INPUT ? { classes: j.classes, w1: unpack(j.w1), b1: unpack(j.b1), w2: unpack(j.w2), b2: unpack(j.b2) } : null);

/** Share of turns named exactly and share where the layer is right, always over real turns only. */
export function score(net, take) {
  let exact = 0, layer = 0;
  for (const { move, t } of take.turns) {
    const p = guess(net, look(take, t)); delete p[NONE]; const best = Object.keys(p).reduce((a, b) => (p[b] > p[a] ? b : a)), bare = m => m.replace(/['2]/, '');
    exact += best === move; layer += bare(best) === bare(move);
  }
  return { exact, layer, of: take.turns.length };
}
