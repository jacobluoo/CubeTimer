// node reader/model/search.mjs <solve.json> raw=<file> variants=<n> out=<file>
// Works out the turns from the output of look.mjs: forwards here, backwards in a worker thread, then joins the two.
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { times } from '../frames.mjs';
import { solved } from '../../public/cube.js';
import { DEFAULTS, join, pass, plan } from './decode.mjs';
import { orientations, readings } from './readings.mjs';

const [file, ...rest] = isMainThread ? process.argv.slice(2) : workerData, opt = Object.fromEntries(rest.map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]));
const buf = readFileSync(opt.raw), raw = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
const start = Uint8Array.from(JSON.parse(readFileSync(file)).startState);
// If the two directions never join, try once more trusting only the surest faces.
const attempts = [{}, { confidence: 0.6, turning: 0.5 }], plans = i => plan(readings(raw, times, +opt.variants, undefined, attempts[i]), DEFAULTS);
if (!isMainThread) parentPort.on('message', i => parentPort.postMessage(pass(solved(), plans(i), DEFAULTS, true)));
else {
  const back = new Worker(new URL(import.meta.url), { workerData: process.argv.slice(2) }); let best = null;
  for (let i = 0; i < attempts.length && !best?.joined; i++) {
    const R = plans(i); if (R.length < 10) continue;
    const other = new Promise((ok, no) => { back.once('message', ok); back.once('error', no); }); back.postMessage(i);
    await new Promise(r => setTimeout(r, 50));
    const r = join(R, pass(start, R, DEFAULTS), await other, DEFAULTS); if (!best || r.joined) best = r;
  }
  await back.terminate();
  if (!best) throw new Error('no cube could be read in this video');
  writeFileSync(opt.out, JSON.stringify({ ...best, seen: orientations(raw, times, +opt.variants) }));
}
