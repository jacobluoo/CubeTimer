import test from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, scramble } from '../public/cube.js';
import { ROTATIONS, createFinder, DEFAULT_COLOURS, classify, references, trueYellow } from '../public/vision.js';
import { Scan, coloursAfter, sortColours } from '../public/scan.js';
import { ScrambleCheck } from '../public/check.js';
import { frame, rng, webcam, FACING } from '../test-support/synthetic.js';

function scanCube(scr, seed, order = [0, 1, 2, 3, 4, 5]) {
  const random = rng(seed), s = applyAll(solved(), scr), scan = new Scan(), find = createFinder();
  for (let n = 0; !scan.done && n < 400; n++) {
    const [yaw, pitch] = FACING[order[scan.next]], light = 0.9 + 0.03 * scan.next; // exposure drifts between faces
    const f = frame(s, { random, fused: true, blur: 1, noise: 4, tint: webcam, light, scale: 34, yaw: yaw + 0.1 + 0.02 * random(), pitch: pitch + 0.08 });
    scan.add(find(f.data, f.w, f.h, null));
  }
  return scan;
}
// Read from real webcam pictures, where yellow looks lime. The last list is one face: orange, 3 x blue, green, 2 x red.
const LIME = [[205, 255, 176], [203, 241, 129], [199, 245, 142]], OTHERS = [[[255, 156, 98], 4], [[22, 79, 184], 5], [[30, 93, 187], 5], [[34, 97, 190], 5], [[33, 196, 112], 2], [[243, 91, 91], 1], [[242, 98, 104], 1]];
test('tinted webcam: a yellow that looks lime is yellow, not green or white, without a scan', () => {
  const refs = references(DEFAULT_COLOURS);
  for (const c of LIME) for (const light of [1, 0.8, 0.6]) assert.equal(classify(c.map(v => v * light), refs), 3, `${c} at ${light}`);
  for (const [c, name] of OTHERS) assert.equal(classify(c, refs), name, String(c));
});
test('tinted webcam: colours learned by a scan still tell lime yellow from green and white', () => {
  const refs = references([[181, 206, 217], [243, 91, 91], [33, 196, 112], [203, 241, 129], [255, 156, 98], [30, 93, 187]]);
  for (const c of LIME) assert.equal(classify(c, refs), 3, String(c));
  assert.equal(classify([33, 196, 112], refs), 2); assert.equal(classify([185, 210, 215], refs), 0);
});
test('only lime is changed: every other cube colour and skin stay exactly as they were', () => {
  for (const c of [...DEFAULT_COLOURS, ...OTHERS.map(o => o[0]), [181, 206, 217], [205, 150, 125], [90, 90, 90]]) assert.deepEqual(trueYellow(...c), c);
});
test('tinted webcam: scan learns the colours and confirms the scramble', () => {
  for (let k = 0; k < 3; k++) {
    const scr = scramble(25, rng(60 + k)), scan = scanCube(scr, k), c = new ScrambleCheck(scr);
    assert.ok(scan.done, `only ${scan.next} faces`); c.load(sortColours(scan.faces).grids); assert.equal(c.result.kind, 'ok', c.result.text);
  }
});
test('faces shown in the wrong order are still named correctly', () => {
  const scr = scramble(25, rng(70)), order = [0, 2, 1, 3, 5, 4], c = new ScrambleCheck(scr);
  assert.deepEqual(c.load(sortColours(scanCube(scr, 5, order).faces).grids), order); assert.ok(c.ok);
});
test('a scan that does not fit the scramble leaves the colours as they were', () => { // else orange shown when blue was asked for is called blue from then on
  const old = ['w', 'r', 'g', 'y', 'o', 'b'], seen = ['W', 'R', 'G', 'Y', 'B', 'O'];
  assert.deepEqual(coloursAfter(false, old, seen, [0, 1, 2, 3, 4, 5]), old);
  assert.deepEqual(coloursAfter(true, old, seen, [0, 1, 2, 3, 5, 4]), ['W', 'R', 'G', 'Y', 'O', 'B']);
});
test('a held face is captured even if its reported rotation keeps changing', () => {
  const scan = new Scan(), rgb = [0, 1, 2, 3, 4, 5, 0, 1, 2].map(c => DEFAULT_COLOURS[c]);
  const cells = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => [100 + 20 * x, 100 + 20 * y]));
  for (let n = 0; n < 15; n++) scan.add([{ cells, rgb: ROTATIONS[n % 4].map(i => rgb[i]) }]);
  assert.equal(scan.next, 1);
});
