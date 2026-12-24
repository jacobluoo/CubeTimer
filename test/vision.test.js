import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { solved, applyAll, scramble } from '../public/cube.js';
import { findFaces, createFinder, mismatches, lab, DEFAULT_COLOURS } from '../public/vision.js';
import { frame, rng } from '../test-support/synthetic.js';

const refs = DEFAULT_COLOURS.map(lab);

test('reads all three visible faces correctly from different angles and light', () => {
  const random = rng(1);
  let faces = 0, wrong = 0;
  for (let i = 0; i < 30; i++) {
    const s = applyAll(solved(), scramble(25, random));
    const f = frame(s, { random, yaw: -0.9 + random() * 0.5, pitch: 0.4 + random() * 0.3, light: 0.7 + random() * 0.35 });
    for (const o of findFaces(f.data, f.w, f.h, refs)) { faces++; if (mismatches(s, o.face, o.grid)) wrong++; }
  }
  console.log(`faces found ${faces}/90, misread ${wrong}`);
  assert.ok(faces >= 75); assert.ok(wrong <= 1);
});


for (const [name, look] of [['stickered, blurry', { blur: 3 }], ['stickerless', { stickerless: true }], ['stickerless, blurry', { stickerless: true, blur: 2 }], ['seamless', { fused: true, blur: 1 }], ['seamless, dim', { fused: true, blur: 1, light: 0.75 }]])
  test(`finder adapts: ${name}`, () => {
    const random = rng(7), find = createFinder();
    let faces = 0, wrong = 0;
    for (let i = 0; i < 40; i++) {
      const s = applyAll(solved(), scramble(25, random));
      const f = frame(s, { random, noise: 2, scale: 30, yaw: -0.8 + random() * 0.3, pitch: 0.45 + random() * 0.2, ...look });
      const got = find(f.data, f.w, f.h, refs);
      if (i >= 12) for (const o of got) { faces++; if (mismatches(s, o.face, o.grid)) wrong++; }
    }
    console.log(`${name}: faces found ${faces}/84, misread ${wrong}`);
    assert.ok(faces >= 60); assert.ok(wrong <= 3);
  });

test('real webcam crop: solid white stickerless face with a logo', () => {
  const d = readFileSync(new URL('../test-support/real-white-face-160x160.rgba', import.meta.url));
  const find = createFinder(), faces = find(d, 160, 160, refs);
  assert.deepEqual(faces.map(f => f.grid), [Array(9).fill(0)]);
});
test('seamless solved cube: every visible face is read as solid', () => {
  const random = rng(9), find = createFinder(); let n = 0;
  for (let i = 0; i < 10; i++) { const f = frame(solved(), { random, fused: true, blur: 1, scale: 34, noise: 2 }); for (const o of find(f.data, f.w, f.h, refs)) { n++; assert.equal(mismatches(solved(), o.face, o.grid), 0); } }
  assert.ok(n >= 25, `found ${n}/30`);
});
