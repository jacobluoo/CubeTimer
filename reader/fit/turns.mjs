// node reader/fit/turns.mjs <solve.json> <out.json>   Works out the turns from the fitted frames: follows the cube
// forwards from the scramble and backwards from solved (see beam.mjs), and joins the two where they agree.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR, times } from '../frames.mjs';
import * as p from '../pose.mjs';
import { M, follow, path as steps } from './beam.mjs';
import { meet, sure, tidy } from './meet.mjs';
import { spread } from './workers.mjs';
import { FACE_MOVES, MOVES as MV, applyAll, isSolved, solved } from '../../public/cube.js';

// Each direction is followed twice with different settings; chance finds differ, real ones do not.
const WAYS = [{ cost: 2 }, { cost: 3, spread: 30, redo: 6 }];
const JOBS = { async follow({ rev, n, start, opt }) {
  const { FRAMES, U, refit } = await import('../evidence.mjs'); p.seed((rev ? 7 : 3) + 20 * n + 1000 * (+process.env.SEED || 0));
  return follow({ frames: FRAMES, U, start: Uint8Array.from(start), rev, refit, opt });
} };

// The app keeps the centres fixed, so a slice is written as two face turns.
const plain = Object.fromEntries(M.map(m => {
  if (!m.rot) return [m.name, [m.name]];
  for (const a of FACE_MOVES) for (const b of FACE_MOVES) if (MV[a].perm.every((_, i) => MV[a].perm[MV[b].perm[i]] === m.perm[i])) return [m.name, [a, b]];
  throw new Error('no face turns for ' + m.name);
}));
const timed = steps => tidy(steps.flatMap(({ ms, k0, k }) => { const all = ms.flatMap(m => plain[m]), a = times[k0], b = times[k]; return all.map((move, i) => ({ move, t: a + (b - a) * (i + 1) / (all.length + 1) })); }));

if (process.env.CUBE_READER_JOBS) await spread.work(JOBS);
else if (process.argv[2]) {
  const start = Uint8Array.from(JSON.parse(readFileSync(process.argv[2])).startState), opt = Object.fromEntries(process.argv.slice(4).map(a => a.split('=')).map(([k, v]) => [k, +v]));
  const cal = path.join(DIR, 'fit.json'), endSeen = !existsSync(cal) || JSON.parse(readFileSync(cal)).end.length > 0;
  const [F, F2, B, B2] = await spread(import.meta.url, [false, ...(endSeen ? [true] : [])].flatMap(rev => WAYS.map((way, n) => ({ do: 'follow', rev, n, start: rev ? solved() : start, opt: { until: Math.ceil(times.length * (endSeen ? 0.6 : 1)), ...way, ...opt } }))));
  const met = B && (meet(F, B, start) || meet(F2, B2, start)), f = sure(F, F2, false, start), b = B ? sure(B, B2, true, solved()) : { steps: [], k: times.length - 1 };
  if (met && !isSolved(applyAll(start, timed(met).map(m => m.move)))) throw new Error('the joined turns do not solve the cube');
  if (!met && f.k >= b.k) { // both claim the middle but they disagree there, so neither is believed there
    const [lo, hi] = [b.k, f.k]; f.steps = f.steps.filter(x => x.k <= lo); b.steps = b.steps.filter(x => x.k0 >= hi); f.k = lo; b.k = hi;
  }
  const list = met || [...f.steps, ...b.steps], split = met ? timed(met) : null, show = s => s.map(x => x.ms.join(' ') + '@' + x.k).join(' | ') || '(none)';
  if (met) console.log('joined:', show(met)); else console.log(`start to frame ${f.k}: ${show(f.steps)}\nend from frame ${b.k}: ${show(b.steps)}`);
  const all = r => steps(r, r.end[0].node, r === B || r === B2); console.log('all the way, forwards:', F.end[0].score.toFixed(0), show(all(F)), '\n  and again:', show(all(F2)));
  if (B) console.log('all the way, backwards:', B.end[0].score.toFixed(0), show(all(B)), '\n  and again:', show(all(B2)));
  const fit = r => { const out = []; for (let i = 0; i < r.proof.length; i += 15) { const v = r.proof.slice(i, i + 15).filter(x => x !== null); out.push(v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) : '-'); } return out.join(' '); };
  console.log('share of the evidence explained, per 15 frames from each end:', [F, F2, B, B2].filter(Boolean).map(r => '\n  ' + fit(r)).join(''));
  writeFileSync(process.argv[3], JSON.stringify({ joined: !!met, moves: split || timed(list), start: met ? split : timed(f.steps), end: met ? [] : timed(b.steps), startTo: times[f.k], endFrom: times[b.k] }));
}
