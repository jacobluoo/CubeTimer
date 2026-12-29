// Reads a solve while it happens, for the web page. Every request is a POST with the header X-Live, which other websites cannot send.
//   /live?do=warm              loads the networks ahead of time: { device, ms, waits: true }; the page uses `waits` to spot an outdated server
//   /live?do=find              X-Need: how sure to be, 0.5 to 0.99; body: one frame. Is there a cube? { box: { x, y, w, h } or null, score }
//   /live?do=start             X-Start-State: the 54 numbers of the scrambled cube. Returns { id, waits: 'scramble' | 'ready' if asked to }; an unfinished solve is dropped
//                              X-Scramble: follow these turns from a solved cube first; X-Ready: 1 only wait for the first turn; X-Need: as above, until the solve begins
//   /live?do=frames&id=        X-Times: seconds, comma separated; body: as many 640x360 RGBA frames. Returns { solved: seconds or null, began: seconds or null, box: where the cube is or null,
//                              phase: 'scramble' | 'ready' | 'solving', and what follow.mjs says about that phase }
//   /live?do=finish&id=        &until=seconds: leaves out later frames; works out the turns, timed from `began`; returns what a version in read.mjs returns, plus { frames, perFrame }
//   /live?do=drop&id=          forgets the solve
// The pictures stay in memory and are never written to disk.
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModels } from '../model/nn.mjs';
import { SIZES } from '../model/looker.mjs';
import { readings } from '../model/readings.mjs';
import { solvedFrom } from './follow.mjs';
import { workOut } from '../methods/model.mjs';
import { checked, local } from '../read.mjs';
import { FACE_MOVES, applyAll, solved } from '../../public/cube.js';

const FRAME = 640 * 360 * 4, MOST = 8, IDLE = 20 * 60e3;
let child = null, solve = null, ids = 0, idle;

function reader() {
  if (child) return child;
  const c = fork(fileURLToPath(new URL('worker.mjs', import.meta.url)), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }), waiting = new Map(); let n = 0, err = '';
  c.stderr.on('data', d => { err = (err + d).slice(-2000); });
  c.on('message', ({ n, result, error }) => { const w = waiting.get(n); waiting.delete(n); if (error) w.no(new Error(error)); else w.ok(result); });
  const gone = () => { if (child?.c === c) { child = null; solve = null; } for (const w of waiting.values()) w.no(new Error(`the live reader stopped. ${err.trim().slice(-200)}`)); waiting.clear(); };
  c.on('exit', gone); c.on('error', gone);
  return child = { c, ask: (job, args) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); c.send({ n, job, ...args }, e => { if (e) { waiting.delete(n); no(e); } }); }) };
}
/** Ends the process, which also frees the memory on the graphics card. */
export async function stopLive() { clearTimeout(idle); const c = child?.c; if (c) await new Promise(ok => { c.once('exit', ok); c.kill(); }); }

async function body(req, size) {
  const out = Buffer.allocUnsafe(size); let at = 0;
  for await (const b of req) { if (at + b.length > size) return null; b.copy(out, at); at += b.length; }
  return at === size ? out : null;
}
/** The readings the live process wrote for the search. */
function seen(dir) { const b = readFileSync(path.join(dir, 'raw.f32')); return readings(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), JSON.parse(readFileSync(path.join(dir, 'times.json'))), SIZES.length); }
async function finish({ start }, until) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cube-live-')), began = Date.now();
  try {
    const { frames, perFrame } = await reader().ask('finish', { dir, until });
    if (frames < 20) throw new Error('the solve was too short to read');
    const r = checked(await workOut({ work: dir, frames: dir, start, raw: path.join(dir, 'raw.f32'), pictures: path.join(dir, 'pictures.u8'), variants: SIZES.length }), start);
    return { ...r, solvedAt: r.joined ? solvedFrom(seen(dir), start, r.moves) : null, frames, perFrame, took: Math.round((Date.now() - began) / 1000) };
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

export async function live(req, res) {
  const reply = (code, json) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(json));
  if (!local(req.headers.host) || req.method !== 'POST' || !req.headers['x-live']) return reply(403, { error: 'Only this app can use the live reader.' });
  const q = new URL(req.url, 'http://x').searchParams, act = q.get('do'), mine = solve && String(solve.id) === q.get('id') ? solve : null;
  const need = Number(req.headers['x-need'] ?? 0.9); if (!(need >= 0.5 && need <= 0.99)) return reply(400, { error: 'Bad request.' });
  clearTimeout(idle); idle = setTimeout(stopLive, IDLE); idle.unref();
  try {
    if (act === 'warm') { checkModels(); return reply(200, { ...await reader().ask('warm'), waits: true }); }
    if (act === 'find') { const data = await body(req, FRAME); if (!data) return reply(400, { error: 'Wrong number of bytes.' }); checkModels(); return reply(200, await reader().ask('find', { data, need })); }
    if (act === 'start') {
      const state = req.headers['x-start-state'] || ''; if (!/^[0-5]{54}$/.test(state)) return reply(400, { error: 'Bad request.' });
      const text = req.headers['x-scramble'], moves = text ? text.split(' ') : null, start = [...state].map(Number);
      if (moves && (moves.length > 60 || !moves.every(m => FACE_MOVES.includes(m)) || applyAll(solved(), moves).join('') !== state)) return reply(400, { error: 'That scramble does not give this cube.' });
      checkModels(); const r = reader(), next = solve = { id: ++ids, start }; await r.ask('start', { start, moves, ready: !!req.headers['x-ready'], need });
      return reply(200, { id: next.id, waits: moves ? 'scramble' : req.headers['x-ready'] ? 'ready' : undefined });
    }
    if (!mine) return reply(410, { error: 'That solve is not being read any more.' });
    if (act === 'frames') {
      const times = (req.headers['x-times'] || '').split(',').map(Number);
      if (times.length > MOST || !times.every(Number.isFinite)) return reply(400, { error: 'Bad request.' });
      const data = await body(req, times.length * FRAME); if (!data) return reply(400, { error: 'Wrong number of bytes.' });
      if (solve !== mine) return reply(410, { error: 'That solve is not being read any more.' });
      return reply(200, await reader().ask('frames', { times, data }));
    }
    if (act === 'finish') { const until = Number(q.get('until') ?? Infinity); if (Number.isNaN(until)) return reply(400, { error: 'Bad request.' }); solve = null; return reply(200, await finish(mine, until)); }
    if (act === 'drop') { solve = null; return reply(200, {}); }
    return reply(400, { error: 'Bad request.' });
  } catch (e) { return reply(503, { error: e.message }); }
}
