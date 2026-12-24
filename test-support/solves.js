import test from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, scramble, isSolved, canonical } from '../public/cube.js';
import { createFinder, lab, DEFAULT_COLOURS } from '../public/vision.js';
import { decodeWithRetry } from '../public/decoder.js';
import { film, rng } from './synthetic.js';

const refs = DEFAULT_COLOURS.map(lab);
const inv = ms => [...ms].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"));

/** Decodes one synthetic solve. Unless `mustMatch`, only logs how well it did. */
export const solveTest = (name, k, opts, mustMatch) => test(`synthetic solve: ${name} #${k}`, () => {
  const random = rng(10 + k), sol = scramble(45, random), start = applyAll(solved(), inv(sol)), seen = [];
  const find = createFinder();
  let t1 = 0;
  for (const f of film(start, sol, { ...opts, random })) {
    t1 = f.t;
    if (f.data) for (const o of find(f.data, f.w, f.h, refs)) seen.push({ t: f.t, ...o });
  }
  const began = Date.now(), r = decodeWithRetry(start, seen, { t1 }), got = r.moves.map(m => m.move);
  const exact = canonical(got) === canonical(sol);
  console.log(`${name} #${k}: solved ${r.solved}, agreement ${r.agreement.toFixed(2)}, exact ${exact}, moves ${got.length}/45, decode ${Date.now() - began}ms for ${t1.toFixed(1)}s`);
  if (r.solved) assert.ok(isSolved(applyAll(start, got)));
  if (mustMatch) assert.ok(exact);
});
