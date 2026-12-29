// node reader/learn/train.mjs   Learns from all recordings. Always judged on recordings the network was not trained on,
// and only used for reading solves (use: true) if it made the reader better on those.
import { canonical, solved } from '../../public/cube.js';
import { DEFAULTS, join, pass, plan, tidy } from '../model/decode.mjs';
import { orientations, readings } from '../model/readings.mjs';
import { addHints } from './hints.mjs';
import { mark, plainTurns } from './known.mjs';
import { ALGS } from '../../public/algs.js';
import { chance, examples, score, toJSON, train } from './motion.mjs';
import { list, load, saveModel } from './store.mjs';

export const NEEDED = 6, FOLDS = 3;
const ids = list().slice(-80).map(t => t.id), takes = ids.map(load);
if (takes.length < NEEDED) { saveModel({ use: false, stats: { takes: takes.length, needed: NEEDED } }); process.exit(); }

const quick = { ...DEFAULTS, beam: 250, deep: 8 }, ways = [], sum = { exact: 0, layer: 0, of: 0 };
const names = ms => canonical(tidy(ms).map(m => m.move)).split(' ').filter(Boolean);
for (let f = 0; f < FOLDS; f++) {
  const net = train(examples(takes.filter((_, i) => i % FOLDS !== f)));
  takes.forEach((t, i) => { if (i % FOLDS !== f) return; const s = score(net, t); for (const k in sum) sum[k] += s[k]; if (i >= takes.length - 6) ways.push({ t, net }); });
}
// Read the newest recordings with and without it. Slow practice is easy to read, so parts of the video are hidden, more
// and more of it until the reader alone makes mistakes: only then can there be something to gain.
const seen = ways.map(({ t }) => orientations(t.raw, t.times, 3)), truth = ways.map(({ t }) => { const alg = ALGS.find(a => a.id === t.alg); return names(plainTurns(Array.from({ length: alg.times }, () => alg.moves).flat(), t.hold).map((move, i) => ({ move, t: i }))); });
const real = truth.reduce((n, t) => n + t.length, 0);
function read(share, on) {
  const random = chance(3); let good = 0;
  ways.forEach(({ t, net }, i) => {
    const hidden = Array.from({ length: Math.ceil(t.times.at(-1) / 0.4) + 1 }, () => random() < share), P = plan(readings(t.raw, t.times, 3).filter(r => !hidden[Math.floor(r.t / 0.4)] || r.t < 0.3), quick);
    if (on) addHints(P, net, t, seen[i]);
    const m = mark(names(join(P, pass(solved(), P, quick), pass(solved(), P, quick, true), quick).moves), truth[i]); good += m.right - m.extra;
  });
  return good;
}
let without, share; for (share of [0.5, 0.7, 0.85]) { without = read(share, false); if (without < 0.9 * real) break; }
const withIt = read(share, true);
const turns = {}; for (const t of takes) for (const m of t.turns) turns[m.move] = (turns[m.move] || 0) + 1;
saveModel({ use: withIt > without, stats: { takes: takes.length, needed: NEEDED, turns, ...sum, common: Math.max(...Object.values(turns)), hard: { without, with: withIt, of: real } }, net: toJSON(train(examples(takes))) });
