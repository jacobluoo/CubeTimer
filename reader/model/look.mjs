// node reader/model/look.mjs out=<file> sizes=1.5,1.3 [threads=4]   Finds the cube in every frame and reads its faces with the networks.
// Writes, per frame: one block of OUT numbers for each crop size (times the cube's box; all NaN: no cube), then the change of the crop since the frame before.
import { writeFileSync } from 'node:fs';
import { frame, times, W, H } from '../frames.mjs';
import { load, sample, SIZE, OUT } from './nn.mjs';

const opt = Object.fromEntries(process.argv.slice(2).map(a => a.split('=')));
const sizes = opt.sizes.split(',').map(Number), net = await load(+(opt.threads || 4));
const iou = (a, b) => { const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return x * y / (a.w * a.h + b.w * b.h - x * y); };
const REC = sizes.length * OUT + 1, all = new Float32Array(times.length * REC).fill(NaN), P = SIZE * SIZE;
const small = new Uint8Array(times.length * 576);
let box = null, missed = 0, last = null;
for (let i = 0; i < times.length; i++) {
  const f = frame(i), found = await net.detect(f, W, H, box);
  if (found) { box = box && iou(box, found) >= 0.3 ? Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, box[k] + 0.6 * (found[k] - box[k])])) : found; missed = 0; }
  else if (box && ++missed > 8) box = null;
  if (!box) { last = null; continue; }
  const planes = new Float32Array(sizes.length * 3 * P);
  sizes.forEach((scale, v) => {
    const side = scale * Math.max(box.w, box.h), a = v * 3 * P; sample(f, W, H, box.x + box.w / 2 - side / 2, box.y + box.h / 2 - side / 2, side, SIZE, planes, a, { edge: true });
  });
  // 24 x 24 grey thumbnail of the crop, to tell a still cube from a moving one
  const th = new Float32Array(576), cell = SIZE / 24;
  for (let y = 0; y < SIZE; y += 2) for (let x = 0; x < SIZE; x += 2) { const k = y * SIZE + x; th[Math.floor(y / cell) * 24 + Math.floor(x / cell)] += (0.3 * planes[k] + 0.59 * planes[k + P] + 0.11 * planes[k + 2 * P]) / (cell * cell / 4); }
  all.set(await net.read(planes, sizes.length), i * REC);
  if (last) all[i * REC + REC - 1] = th.reduce((s, v, k) => s + Math.abs(v - last[k]), 0) / 576;
  small.set(th.map(v => Math.round(255 * v)), i * 576); last = th;
}
writeFileSync(opt.out, new Uint8Array(all.buffer));
if (opt.thumbs) writeFileSync(opt.thumbs, small); // the 24 x 24 pictures, for learning what turns look like
