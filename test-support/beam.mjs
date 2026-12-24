// Compares search sizes on one synthetic condition: node test-support/beam.mjs <hide> <turns/s>
import { solved, applyAll, scramble } from '../public/cube.js';
import { findFaces, lab, DEFAULT_COLOURS } from '../public/vision.js';
import { decode } from '../public/decoder.js';
import { film, rng } from './synthetic.js';
const [hide, tps] = process.argv.slice(2).map(Number), refs = DEFAULT_COLOURS.map(lab), out = {};
const inv = ms => [...ms].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"));
for (let k = 0; k < 4; k++) {
  const random = rng(50 + k), sol = scramble(40, random), start = applyAll(solved(), inv(sol)), seen = [];
  let t1 = 0;
  for (const f of film(start, sol, { tps, hide, random })) { t1 = f.t; if (f.data) for (const o of findFaces(f.data, f.w, f.h, refs)) seen.push({ t: f.t, ...o }); }
  for (const beam of [300, 1000, 3000]) {
    const b = Date.now(), r = decode(start, seen, { t1, beam }), o = out[beam] ??= { solved: 0, exact: 0, agree: [], secs: 0 };
    o.solved += r.solved; o.exact += r.moves.map(m => m.move).join() === sol.join(); o.agree.push(+r.agreement.toFixed(2)); o.secs += (Date.now() - b) / 4000;
  }
}
console.log(`hide ${hide}, ${tps} turns/s`, JSON.stringify(out));
