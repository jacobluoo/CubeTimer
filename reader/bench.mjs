// node reader/bench.mjs <version> <solve.json> <frames folder>   Runs one version on frames saved by extract.mjs.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runVersion } from './read.mjs';
import { applyAll, isSolved, parse, solved } from '../public/cube.js';

const [id, file, frames] = process.argv.slice(2), d = JSON.parse(readFileSync(file)), start = d.startState || Array.from(applyAll(solved(), parse(d.scramble)));
const work = mkdtempSync(path.join(tmpdir(), 'cube-bench-')), t0 = Date.now(), list = ms => ms.map(m => m.move).join(' ') || '(none)';
try {
  const r = await runVersion(id, { frames, work, start, stage: s => console.error(`${((Date.now() - t0) / 1000).toFixed(0)}s ${s}`) });
  console.log(`${id}: ${((Date.now() - t0) / 1000).toFixed(0)}s, joined ${r.joined}, ${r.moves.length} turns, solves the scramble: ${isSolved(applyAll(Uint8Array.from(start), r.moves.map(m => m.move)))}`);
  console.log(r.joined ? list(r.moves) : `start to ${r.startTo.toFixed(1)} s: ${list(r.start)}\nend from ${r.endFrom.toFixed(1)} s: ${list(r.end)}`);
} finally { rmSync(work, { recursive: true, force: true }); }
