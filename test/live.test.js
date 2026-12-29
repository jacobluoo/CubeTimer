// Reading a solve while it happens: noticing the solved cube, and sending frames without losing or reordering any.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solvedWatcher } from '../reader/live/solved.mjs';
import { createLive, endTime, fit, inside, liveSolve, onScreen } from '../public/live.js';

/** One face as each of `looks` crops read it: `grid` of colours, -1 where hidden. */
const seen = (centre, grid = Array(9).fill(centre), looks = 3, sure = true) => Array.from({ length: looks }, () => ({ centre, top: grid, sure }));
const at = (t, ...faces) => ({ t, looks: [0, 1, 2].map(k => faces.flatMap(f => f[k] || [])) });
const run = list => { const w = solvedWatcher(); return list.map(w); };
const frames = (n, ...faces) => Array.from({ length: n }, (_, i) => at(5 + i / 15, ...faces));

test('live: a cube held solved is noticed, timed from when it was first seen solved', () => {
  const got = run([at(4.9, seen(0), seen(1), seen(2, [2, 2, 2, 2, 2, 2, 3, 2, 2])), ...frames(8, seen(0), seen(1), seen(2))]);
  assert.equal(got[1], null, 'one frame is not enough'); assert.equal(got.at(-1), 5);
});
test('live: two plain faces do not stop the clock', () => assert.ok(run(frames(20, seen(0), seen(1))).every(x => x === null)));
test('live: opposite faces do not count as three neighbours', () => assert.ok(run(frames(20, seen(0), seen(3), seen(1))).every(x => x === null)));
test('live: a face mostly behind fingers proves nothing', () => assert.ok(run(frames(20, seen(0), seen(1), seen(2, [-1, -1, -1, 2, 2, 2, 2, 2, 2]))).every(x => x === null)));
test('live: one crop alone seeing a plain face proves nothing', () => assert.ok(run(frames(20, seen(0), seen(1), seen(2, undefined, 1))).every(x => x === null)));
test('live: three faces of one colour each are enough when the light makes the colour names unsure', () => {
  const pale = seen(0, Array(9).fill(5), 2, false); // white, taken for blue, in two of three crops
  assert.equal(run(frames(6, pale, seen(1, undefined, 2, false), seen(2, undefined, 2, false))).at(-1), 5);
});
test('live: unsure faces of the same colour are not a solved cube', () => assert.ok(run(frames(9, seen(0, Array(9).fill(5), 3, false), seen(1, Array(9).fill(5), 3, false), seen(2, undefined, 3, false))).every(x => x === null)));
test('live: a few unread frames in between do not start the wait again', () => {
  const good = [seen(0), seen(1), seen(2)]; assert.equal(run([at(5, ...good), at(5.07), at(5.13, ...good), at(5.2), at(5.27, ...good)]).at(-1), 5);
});
test('live: a wrong sticker starts the wait again', () => {
  const bad = seen(2, [2, 2, 1, 2, 2, 2, 2, 2, 2]), got = run([...frames(2, seen(0), seen(1), seen(2)), at(5.2, seen(0), seen(1), bad), at(5.27, seen(0), seen(1), seen(2))]);
  assert.ok(got.every(x => x === null));
});

test('live: pictures keep their proportions, whatever the shape of the camera', () => {
  assert.deepEqual(fit(1280, 720), [0, 0, 640, 360]); assert.deepEqual(fit(960, 720), [80, 0, 480, 360]); assert.deepEqual(fit(720, 1280), [219, 0, 203, 360]);
});

const later = () => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); return { p, ok, no }; };
const pixels = i => Uint8Array.of(i);
test('live: frames arrive once each and in order, several per request when the reader is slow', async () => {
  const got = [], gate = later(), sizes = [];
  const live = createLive({ start: async () => 7, send: async (id, ts) => { assert.equal(id, 7); await gate.p; got.push(...ts); sizes.push(ts.length); return { solved: null }; }, finish: async () => 'turns' });
  for (let i = 0; i < 20; i++) live.add(i, pixels(i));
  gate.ok(); assert.equal(await live.finish(), 'turns');
  assert.deepEqual(got, [...Array(20).keys()]); assert.ok(sizes.length < 20 && Math.max(...sizes) <= 8);
});
test('live: the page hears once that the cube is solved', async () => {
  const heard = [], live = createLive({ start: async () => 1, send: async () => ({ solved: 3.2 }), finish: async () => 0, onSolved: t => heard.push(t) });
  live.add(1, pixels(1)); await new Promise(ok => setTimeout(ok, 5)); live.add(2, pixels(2)); await live.finish();
  assert.deepEqual(heard, [3.2]);
});
test('live: a failure is reported at once and again by finish', async () => {
  const errors = [], live = createLive({ start: async () => 1, send: async () => { throw new Error('gone'); }, finish: async () => 0, onError: e => errors.push(e.message) });
  live.add(1, pixels(1)); await new Promise(ok => setTimeout(ok, 5));
  assert.deepEqual(errors, ['gone']); assert.equal(live.ok, false); await assert.rejects(live.finish(), /gone/);
});
test('live: frames that do not fit in memory are counted, never hidden', async () => {
  const gate = later(), live = createLive({ start: () => gate.p, send: async () => ({}), finish: async () => 0, limit: 5 });
  for (let i = 0; i < 9; i++) live.add(i, pixels(i));
  assert.equal(live.dropped, 4); gate.ok(1); await live.finish();
});
test('live: while waiting for the first turn, old frames are skipped instead of queued', async () => {
  const gate = later(), live = createLive({ start: () => gate.p, send: async () => ({}), finish: async () => 0 }); live.waiting = true;
  let n = 0; for (let i = 0; i < 50; i++) if (live.wants(i / 30)) { n++; live.add(i / 30, pixels(i)); }
  assert.ok(n <= 3, `${n} queued`); live.waiting = false; n = 0; for (let i = 50; i < 60; i++) if (live.wants(i / 30)) { n++; live.add(i / 30, pixels(i)); }
  assert.equal(n, 10); assert.equal(live.dropped, 0); gate.ok(1); await live.finish();
});
test('live: a clock that stopped late is set back to the first frame that shows the solved cube, a good one is left alone', () => {
  assert.equal(endTime(9.5, { joined: true, solvedAt: 8 }), 8); assert.equal(endTime(8.05, { joined: true, solvedAt: 8 }), 8.05); assert.equal(endTime(9.5, { joined: false, solvedAt: 8 }), 9.5); assert.equal(endTime(9.5, { joined: true, solvedAt: null }), 9.5); assert.equal(endTime(7.9, { joined: true, solvedAt: 8 }), 7.9);
});
test('live: a server from before an update, which does not know hands-free, cannot start the clock', async () => {
  const real = globalThis.fetch, asked = [], errors = [], heard = [];
  const answer = reply => { globalThis.fetch = async u => { asked.push(u); return Response.json(u.includes('do=start') ? reply : { solved: null, phase: 'solving', began: 0 }); }; };
  const go = async follow => { const l = liveSolve(Array(54).fill(0), { follow, onError: e => errors.push(e.message), onStatus: s => heard.push(s.phase) }); l.add(1, pixels(1)); await new Promise(ok => setTimeout(ok, 20)); };
  try {
    answer({ id: 1 }); await go({ scramble: ['R'] }); await go({ ready: true });
    assert.equal(errors.length, 2); assert.match(errors[0], /npm start/); assert.deepEqual(heard, []); assert.ok(!asked.some(u => u.includes('do=frames')));
    await go({}); assert.deepEqual(heard, ['solving'], 'starting by hand still works');
    answer({ id: 2, waits: 'scramble' }); await go({ scramble: ['R'] }); assert.equal(errors.length, 2);
  } finally { globalThis.fetch = real; }
});
test('detection: faces outside the cube the model found are dropped, and all are when it found none', () => {
  const face = (x, y, d) => ({ cells: [-1, 0, 1].flatMap(b => [-1, 0, 1].map(a => [x + a * d, y + b * d])) }), cube = face(360, 200, 30), hand = face(100, 100, 20), half = face(300, 200, 40);
  const list = Object.assign([cube, hand, half], { shapes: 33 }), got = inside(list, { x: 280, y: 130, w: 110, h: 110 }, 720, 405);
  assert.deepEqual([...got], [cube]); assert.equal(got.shapes, 33); assert.deepEqual([...inside(list, null, 720, 405)], []);
});
test('detection: the box is put back where it was in a 4:3 picture', () => assert.deepEqual(onScreen({ x: 80, y: 90, w: 240, h: 180 }, 960, 720), { x: 0, y: 180, w: 480, h: 360 }));
test('live: every answer reaches the page', async () => {
  const got = [], live = createLive({ start: async () => 1, send: async (_, [t]) => ({ step: t }), finish: async () => 0, onStatus: s => got.push(s.step) });
  live.add(1, pixels(1)); await new Promise(ok => setTimeout(ok, 5)); live.add(2, pixels(2)); await live.finish(); assert.deepEqual(got, [1, 2]);
});
test('live: a 60 fps camera is read at 30, a 30 fps camera in full', async () => {
  for (const [fps, share] of [[60, 0.5], [30, 1]]) {
    let n = 0; const live = createLive({ start: async () => 1, send: async (_, ts) => { n += ts.length; return {}; }, finish: async () => 0 });
    for (let i = 0; i < 60; i++) if (live.wants(i / fps + (i % 3) * 0.001)) live.add(i / fps + (i % 3) * 0.001, pixels(i));
    await live.finish(); assert.equal(n, 60 * share, `${fps} fps`); assert.equal(live.dropped, 0);
  }
});
