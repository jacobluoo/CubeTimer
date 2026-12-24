// How often are faces found as the cube gets smaller in the frame?
import { solved, applyAll, scramble } from '../public/cube.js';
import { findFaces, mismatches, lab, DEFAULT_COLOURS } from '../public/vision.js';
import { frame, rng } from './synthetic.js';
const refs = DEFAULT_COLOURS.map(lab);
for (const [w, h] of [[480, 270], [720, 405]]) for (const cube of [0.08, 0.12, 0.18, 0.25]) {
  const random = rng(3); let n = 0, bad = 0, ms = 0;
  for (let i = 0; i < 20; i++) {
    const s = applyAll(solved(), scramble(25, random));
    const f = frame(s, { w, h, scale: w * cube / 3, random, yaw: -0.9 + random() * 0.5, pitch: 0.4 + random() * 0.3 });
    const b = performance.now(), found = findFaces(f.data, w, h, refs); ms += performance.now() - b;
    for (const o of found) { n++; if (mismatches(s, o.face, o.grid)) bad++; }
  }
  console.log(`${w}x${h}, cube ${cube * 100}% of width (${Math.round(w * cube)}px): found ${n}/60, misread ${bad}, ${(ms / 20).toFixed(1)}ms/frame`);
}
