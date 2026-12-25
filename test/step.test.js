// The "step by step" reader on a simulated video whose turns are known.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import run from '../reader/methods/step.mjs';
import { settle, tidy } from '../reader/step/settle.mjs';
import { applyAll, canonical, isSolved, solved } from '../public/cube.js';
import { film, rng } from '../test-support/synthetic.js';

test('reads a short simulated solve from the frames', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'step-test-')), moves = ['R', 'U', "F'"], inverse = [...moves].reverse().map(m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'")), start = applyAll(solved(), inverse);
  try {
    const shots = [...film(start, moves, { tps: 2.5, fps: 15, random: rng(5), regrip: 0, w: 640, h: 360, scale: 34, noise: 3, stickerless: true })];
    writeFileSync(path.join(dir, 'frames.rgba'), Buffer.concat(shots.map(s => Buffer.from(s.data.buffer)))); writeFileSync(path.join(dir, 'times.json'), JSON.stringify(shots.map(s => s.t)));
    const r = await run({ frames: dir, work: dir, start: [...start], stage() {} });
    assert.equal(r.joined, true); assert.ok(isSolved(applyAll(start, r.moves.map(m => m.move)))); assert.equal(canonical(r.moves.map(m => m.move)), canonical(moves));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('tidies split and undone turns of one layer', () => {
  const list = s => s.split(' ').map((move, i) => ({ move, t: i * .1 }));
  assert.equal(tidy(list("F F U B U'")).map(m => m.move).join(' '), "F2 U B U'"); assert.equal(tidy(list("B F B' L")).map(m => m.move).join(' '), 'F L');
});

test('reports a gap instead of inventing turns when the ends do not meet', () => {
  const s = Array.from(solved()).join(''), t = applyAll(solved(), ['R', 'U', 'F']).join(''), n = (state, k, rev) => { const x = { id: 0, from: -1, k, s: state, turning: 0, score: 1, turns: [] }; return { rev, nodes: [x], best: [x] }; };
  const r = settle([n(t, 0, false), n(s, 9, true)], Array.from({ length: 10 }, (_, i) => i / 10));
  assert.equal(r.joined, false); assert.deepEqual(r.moves, []); assert.ok(r.startTo < r.endFrom);
});
