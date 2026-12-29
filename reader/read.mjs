// Runs one or more reader versions on a solve for the web page. POST /reader?versions=fit,model,step starts them,
// GET /reader reports progress and the results so far, DELETE /reader cancels. The video is read once and shared by every version.
//
// POST /reader?learn=<algorithm> takes a recording for the Learn tab; GET and DELETE /learned list and remove them.
//
// A version is reader/methods/<id>.mjs with a default export:
//   async ({ frames, work, start, stage }) => { joined, moves, start, end, startTo, endFrom }
// frames: folder with frames.rgba (640x360 RGBA) and times.json, read only. work: its own empty folder.
// start: the 54 numbers of the scrambled cube (see public/cube.js). stage(text): tell the page what is happening.
// moves: [{ move, t }] in video seconds, face turns only. joined: they run from the scramble all the way to solved.
// seen (optional): [{ t, m }], how the whole cube was turned in the picture, for public/held.js.
// If not joined, start and end are the parts before startTo and after endFrom, and moves is both together.
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { script, stopAll } from './script.mjs';
import { applyAll, isSolved } from '../public/cube.js';
import { ALGS } from '../public/algs.js';
import { remove, summary } from './learn/store.mjs';

export const VERSIONS = ['step', 'model', 'fit'];
let job = null;

export async function runVersion(id, args) {
  return checked(await (await import(`./methods/${id}.mjs`)).default(args), args.start);
}
/** Never call it a full solve unless the turns really solve this scramble. */
export function checked(r, start) {
  if (r.joined && !isSolved(applyAll(Uint8Array.from(start), r.moves.map(m => m.move)))) throw new Error('the turns it found do not solve the scramble');
  return r;
}

const learnFrom = async (_, args) => (await import('./methods/learn.mjs')).default(args);
async function run(mine, video, dir, start) {
  mine.stage = 'Reading the video';
  const err = await script('extract.mjs', { work: dir }, video);
  if (!existsSync(path.join(dir, 'times.json'))) throw new Error(`could not read the video. ${err.trim().slice(-200)}`);
  if (JSON.parse(readFileSync(path.join(dir, 'times.json'))).length < 20) throw new Error('the video is too short');
  for (const id of mine.versions) {
    if (mine.cancelled) return;
    const work = path.join(dir, id), t0 = Date.now(); await mkdir(work); mine.current = id;
    try { mine.results[id] = await (mine.learn ? learnFrom : runVersion)(id, { frames: dir, work, start, alg: mine.learn, stage: s => { mine.stage = s; } }); } catch (e) { if (mine.cancelled) return; mine.results[id] = { error: e.message }; }
    mine.results[id].took = Math.round((Date.now() - t0) / 1000);
  }
}

export async function learned(req, res) {
  const url = new URL(req.url, 'http://x'), reply = (code, body) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
  if (!local(req.headers.host)) return reply(403, { error: 'Only this computer can use this.' });
  try {
    if (req.method === 'DELETE') {
      if (job && !job.done) return reply(409, { error: 'Wait until the reader has finished.' });
      remove(url.searchParams.get('id') || '');
    }
    return reply(200, summary());
  } catch (e) { return reply(500, { error: e.message }); }
}

export const local = h => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h || '');
/** Stops the running job. Versions that had already finished keep their results. */
async function cancel(mine) {
  mine.cancelled = true; mine.stage = 'Cancelling';
  // A version may be starting its next script right now, so keep stopping until the job has ended.
  while (!mine.done) { await stopAll(); await new Promise(ok => setTimeout(ok, 100)); }
}

export async function reader(req, res) {
  const reply = (code, body) => res.writeHead(code, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json', 'Cache-Control': 'no-store' }).end(typeof body === 'string' ? body : JSON.stringify(body));
  if (!local(req.headers.host)) return reply(403, 'Only this computer can use the reader.');
  if (req.method === 'GET') return reply(200, job ? { stage: job.stage, current: job.current, seconds: Math.round((Date.now() - job.began) / 1000), results: job.results, done: job.done, cancelled: job.cancelled, error: job.error } : { error: 'nothing is running (was the server restarted?)' });
  if (req.method === 'DELETE') { if (job && !job.done) await cancel(job); return reply(200, 'stopped'); } // browsers only let our own page send this
  const state = req.headers['x-start-state']; // a custom header also stops other websites from posting here
  const query = new URL(req.url, 'http://x').searchParams, learn = query.get('learn'), versions = learn ? ['learn'] : (query.get('versions') || '').split(',');
  if (req.method !== 'POST' || !/^[0-5]{54}$/.test(state || '') || !(learn ? ALGS.some(a => a.id === learn) : versions.every(v => VERSIONS.includes(v)))) return reply(400, 'Bad request.');
  if (job && !job.done) return reply(409, 'The reader is already busy with a solve.');
  const mine = job = { learn, stage: 'Receiving the video', versions: [...new Set(versions)], results: {}, began: Date.now(), done: false }; let dir;
  try {
    dir = await mkdtemp(path.join(tmpdir(), 'cube-reader-'));
    const video = path.join(dir, 'video');
    await pipeline(req, createWriteStream(video));
    reply(202, 'started');
    if (!mine.cancelled) await run(mine, video, dir, [...state].map(Number));
  } catch (e) { if (!mine.cancelled) mine.error = e.message; if (!res.headersSent) reply(500, e.message); } finally {
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => { console.error('Could not delete the temporary webcam frames in', dir); });
    mine.done = true;
  }
}
