import test from 'node:test';
import assert from 'node:assert/strict';
import { solved, applyAll, scramble } from '../public/cube.js';
import { ROTATIONS, createFinder, DEFAULT_COLOURS, lab, classify } from '../public/vision.js';
import { Scan, sortColours } from '../public/scan.js';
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
test('tinted webcam: fixed colours fail, as in the real screenshot', () => {
  assert.notEqual(classify([205, 255, 176], DEFAULT_COLOURS.map(lab)), 3); // real yellow reading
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
test('a held face is captured even if its reported rotation keeps changing', () => {
  const scan = new Scan(), rgb = [0, 1, 2, 3, 4, 5, 0, 1, 2].map(c => DEFAULT_COLOURS[c]);
  const cells = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => [100 + 20 * x, 100 + 20 * y]));
  for (let n = 0; n < 15; n++) scan.add([{ cells, rgb: ROTATIONS[n % 4].map(i => rgb[i]) }]);
  assert.equal(scan.next, 1);
});
