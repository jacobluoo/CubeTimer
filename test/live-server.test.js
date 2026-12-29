// The live reader's web side and process, with the real networks and a drawn cube. Skipped where the models are missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { FILES } from '../reader/model/nn.mjs';
import { applyAll, canonical, scramble, solved } from '../public/cube.js';
import { live, stopLive } from '../reader/live/live.mjs';
import { film, rng } from '../test-support/synthetic.js';

const skip = !FILES.every(f => existsSync(new URL(`../reader/models/${f}`, import.meta.url))) && 'model files missing';
const server = http.createServer(live); await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = q => `http://127.0.0.1:${server.address().port}/live?${q}`, post = (q, body, headers = {}) => fetch(url(q), { method: 'POST', headers: { 'X-Live': '1', ...headers }, body });
test.after(async () => { server.close(); server.closeAllConnections(); await stopLive(); });
const inv = ms => ms.map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'")).reverse();

test('live server: other websites and bad requests are refused', async () => {
  assert.equal((await fetch(url('do=warm'), { method: 'POST' })).status, 403);
  assert.equal((await post('do=start', null, { 'X-Start-State': '012' })).status, 400);
  assert.equal((await post('do=frames&id=999', new Uint8Array(4), { 'X-Times': '1' })).status, 410);
});

test('live server: a drawn solve is followed, noticed as solved and worked out', { skip, timeout: 120000 }, async t => {
  const random = rng(4), moves = scramble(12, random), start = applyAll(solved(), inv(moves));
  const warm = await (await post('do=warm')).json(); t.diagnostic(JSON.stringify(warm));
  const { id } = await (await post('do=start', null, { 'X-Start-State': Array.from(start).join('') })).json();
  let done = null, last = 0;
  const send = async list => { const r = await post(`do=frames&id=${id}`, new Blob(list.map(f => f.data)), { 'X-Times': list.map(f => f.t).join() }); assert.equal(r.status, 200); done ??= (await r.json()).solved; };
  let batch = [];
  for (const f of film(start, moves, { tps: 2.5, fps: 15, random, regrip: 0, w: 640, h: 360, scale: 45 })) { batch.push(f); last = f.t; if (batch.length === 8) { await send(batch); batch = []; } }
  if (batch.length) await send(batch);
  assert.ok(done !== null && done > moves.length / 2.5 - 0.5 && done <= last, `solved at ${done} of ${last}`);
  const r = await (await post(`do=finish&id=${id}`)).json();
  assert.ok(r.joined, JSON.stringify(r).slice(0, 300)); assert.equal(canonical(r.moves.map(m => m.move)), canonical(moves));
  assert.ok(r.seen.length > 20); assert.equal(r.frames, Math.round(last * 15) + 1);
  assert.equal((await post(`do=finish&id=${id}`)).status, 410, 'a solve can only be finished once');
});

test('live server: hands-free, from a solved cube through the scramble and the solve', { skip, timeout: 120000 }, async t => {
  const random = rng(12), mixed = scramble(8, random), moves = inv(mixed), start = applyAll(solved(), mixed);
  assert.equal((await post('do=start', null, { 'X-Start-State': Array.from(start).join(''), 'X-Scramble': 'R U' })).status, 400, 'a scramble that gives another cube');
  const { id, waits } = await (await post('do=start', null, { 'X-Start-State': Array.from(start).join(''), 'X-Scramble': mixed.join(' ') })).json(); assert.equal(waits, 'scramble');
  const look = { fps: 15, random, regrip: 0, w: 640, h: 360, scale: 45 }, frames = []; let t0 = 0;
  for (const part of [film(solved(), mixed, { ...look, tps: 1.5 }), film(start, [], { ...look, tps: 1 }), film(start, [], { ...look, tps: 1 }), film(start, moves, { ...look, tps: 2.5 })]) { let last = 0; for (const f of part) { frames.push({ data: f.data, t: t0 + f.t }); last = f.t; } t0 += last + 1 / 15; }
  const solveAt = t0 - 0.5 - moves.length / 2.5, firstMoves = solveAt + 0.6 / 2.5; // the drawn cube starts moving late in each turn's time
  const steps = []; let s;
  for (let i = 0; i < frames.length; i += 4) { const b = frames.slice(i, i + 4), r = await post(`do=frames&id=${id}`, new Blob(b.map(f => f.data)), { 'X-Times': b.map(f => f.t).join() }); assert.equal(r.status, 200); s = await r.json(); if (s.began === null) steps.push(`${s.phase}${s.step ?? ''}`); if (s.wrong) assert.fail(`wrong turn ${s.wrong} at step ${s.step}`); }
  t.diagnostic(JSON.stringify({ began: s.began, firstMoves, solved: s.solved, end: t0 }));
  assert.ok(steps.includes('ready'), steps.join()); assert.ok(Math.abs(s.began - firstMoves) < 0.25, `began ${s.began}, really ${firstMoves}`); assert.ok(s.solved > s.began);
  const r = await (await post(`do=finish&id=${id}`)).json();
  assert.ok(r.joined, JSON.stringify(r).slice(0, 200)); assert.equal(canonical(r.moves.map(m => m.move)), canonical(moves));
  assert.ok(r.moves[0].t > -0.3 && r.moves[0].t < 0.6, `first turn at ${r.moves[0].t} on the clock of the solve`);
});

test('live server: a doubtful cube is used only if the setting allows it', { skip, timeout: 60000 }, async () => {
  const { frame } = await import('../test-support/synthetic.js'), cube = frame(applyAll(solved(), scramble(20, rng(3))), { w: 640, h: 360, random: rng(3), scale: 45 }).data, empty = new Uint8Array(cube.length).fill(90);
  const find = async (data, need) => (await post('do=find', data, { 'X-Need': String(need) })).json();
  const { box, score } = await find(cube, 0.9); assert.ok(score >= 0.9 && Math.abs(box.x + box.w / 2 - 320) < 30 && Math.abs(box.y + box.h / 2 - 180) < 30, JSON.stringify(box));
  assert.equal((await find(empty, 0.5)).box, null); assert.equal((await post('do=find', cube, { 'X-Need': '2' })).status, 400);
  const status = async need => { const { id } = await (await post('do=start', null, { 'X-Start-State': Array.from(solved()).join(''), 'X-Ready': '1', 'X-Need': String(need) })).json(); return (await post(`do=frames&id=${id}`, cube, { 'X-Times': '0.1' })).json(); };
  assert.ok((await status(0.5)).box); assert.ok((await status(0.9)).box);
});

test('live server: frames from after a stop by hand can be left out', { skip, timeout: 60000 }, async () => {
  const { frame } = await import('../test-support/synthetic.js'), cube = frame(solved(), { w: 640, h: 360, random: rng(3), scale: 45 }).data;
  const { id } = await (await post('do=start', null, { 'X-Start-State': Array.from(solved()).join('') })).json();
  for (let i = 0; i < 5; i++) await post(`do=frames&id=${id}`, new Blob(Array(8).fill(cube)), { 'X-Times': Array.from({ length: 8 }, (_, k) => (i * 8 + k) / 10).join() });
  assert.equal((await post(`do=finish&id=${id}&until=x`)).status, 400);
  const r = await (await post(`do=finish&id=${id}&until=2.45`)).json(); assert.equal(r.frames, 25, JSON.stringify(r).slice(0, 200));
});
test('live server: when the reading process dies, the solve is refused and the next one works', { skip, timeout: 60000 }, async () => {
  const begin = async () => (await (await post('do=start', null, { 'X-Start-State': Array.from(solved()).join('') })).json()).id;
  const id = await begin(); await stopLive();
  assert.equal((await post(`do=frames&id=${id}`, new Uint8Array(640 * 360 * 4), { 'X-Times': '0.1' })).status, 410);
  const next = await begin(); assert.equal((await post(`do=frames&id=${next}`, new Uint8Array(640 * 360 * 4), { 'X-Times': '0.1' })).status, 200);
});
