// The live reader's own process: keeps the networks loaded, on the graphics card if that works, and reads frames as they
// come. Its own process, so that a graphics driver that crashes does not take the web server with it.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadFast } from '../model/nn.mjs';
import { looker, recordSize, SIZES } from '../model/looker.mjs';
import { readings } from '../model/readings.mjs';
import { solvedWatcher, views } from './solved.mjs';
import { firstTurn, followScramble } from './follow.mjs';

const W = 640, H = 360, BYTES = W * H * 4, BEFORE = 0.5; // seconds kept from before the first turn
const net = loadFast(SIZES.length); net.catch(() => {}); // reported to whoever asks first
let solve = null, lastFind = null;
const boxOf = ({ x, y, w, h }) => ({ x, y, w, h });
/** One frame from before the solve: follow the scramble, then wait for the first turn. */
function before(r) {
  solve.says = solve.follow(r);
  if (solve.phase === 'scramble' && solve.says.ready) { solve.phase = 'ready'; solve.follow = firstTurn(solve.start); solve.says = { armed: false }; }
  else if (solve.phase === 'ready' && solve.says.began !== null) { solve.phase = 'solving'; solve.began = solve.says.began; solve.says = {}; }
  // Scrambling and inspecting can take minutes, but only the last moments belong to the solve.
  const from = (solve.began ?? r.t - 2) - BEFORE; let n = 0; while (solve.times[n] < from) n++;
  for (const list of [solve.times, solve.records, solve.pictures]) list.splice(0, n);
}
const jobs = {
  warm: async () => { const { device, ms, why } = await net; return { device, ms, why }; },
  find: async ({ data, need }) => { const b = await (await net).detect(data, W, H, lastFind); lastFind = b && b.score >= need ? b : null; return { box: lastFind && boxOf(lastFind), score: b?.score ?? 0 }; },
  start: async ({ start, moves, ready, need }) => {
    solve = { look: looker(await net, W, H), watch: solvedWatcher(), records: [], pictures: [], times: [], solved: null, ms: 0, count: 0, start, need, box: null,
      phase: moves ? 'scramble' : ready ? 'ready' : 'solving', began: moves || ready ? null : 0, follow: moves ? followScramble(moves) : ready ? firstTurn(start) : null, says: {} };
    return {};
  },
  frames: async ({ times, data }) => {
    for (let i = 0; i < times.length; i++) {
      const t0 = performance.now(), { record, picture, box } = await solve.look(data.subarray(i * BYTES, (i + 1) * BYTES), solve.phase === 'solving' ? undefined : solve.need); solve.box = box && boxOf(box);
      solve.records.push(record); solve.pictures.push(picture); solve.times.push(times[i]); solve.ms += performance.now() - t0; solve.count++;
      if (solve.phase === 'solving') solve.solved ??= solve.watch({ t: times[i], looks: views(record, SIZES.length) });
      else before(readings(record, [times[i]], SIZES.length)[0]);
    }
    return { solved: solve.solved, began: solve.began, phase: solve.phase, box: solve.box, ...solve.says };
  },
  finish: async ({ dir, until }) => {
    const kept = solve.times.filter(t => t <= until).length; for (const list of [solve.times, solve.records, solve.pictures]) list.length = kept;
    const { records, pictures, ms, count, began } = solve, times = solve.times.map(t => t - began), REC = recordSize(SIZES.length), raw = new Float32Array(records.length * REC); solve = null;
    records.forEach((r, i) => raw.set(r, i * REC));
    writeFileSync(path.join(dir, 'raw.f32'), new Uint8Array(raw.buffer)); writeFileSync(path.join(dir, 'pictures.u8'), Buffer.concat(pictures)); writeFileSync(path.join(dir, 'times.json'), JSON.stringify(times));
    return { frames: times.length, perFrame: count ? Math.round(10 * ms / count) / 10 : 0 };
  },
};
let turn = Promise.resolve(); // one job after another, in the order they came
process.on('message', ({ n, job, ...args }) => { turn = turn.then(() => jobs[job](args)).then(result => process.send({ n, result }), e => process.send({ n, error: e.message })); });
process.on('disconnect', () => process.exit());
