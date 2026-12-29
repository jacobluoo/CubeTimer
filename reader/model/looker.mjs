// Follows the cube from frame to frame and reads its faces: one frame in, one record out. Used for videos (look.mjs) and live.
import { sample, SIZE, OUT } from './nn.mjs';
import { trueYellow } from '../../public/vision.js';

export const SIZES = [1.5, 1.3, 1.75]; // each frame is read three times, cropped at these multiples of the cube's box
const SLACK = 0.2;
export const recordSize = variants => variants * OUT + 1;
const iou = (a, b) => { const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return x * y / (a.w * a.h + b.w * b.h - x * y); };

/** A copy of the frame in which lime is yellow: the networks take a lime sticker for green or white. */
function yellowed(f) {
  const out = Uint8ClampedArray.from(f);
  for (let i = 0; i < f.length; i += 4) if (f[i + 1] >= 70 && f[i] < f[i + 1] && f[i] > f[i + 2]) { const [r, g, b] = trueYellow(f[i], f[i + 1], f[i + 2]); out[i] = r; out[i + 1] = g; out[i + 2] = b; }
  return out;
}

/** Returns look(frame, need) => { record, picture, box }. need: how sure the detector must be that this is a cube. Without it
 *  every find counts and a short gap is bridged, which suits a solve; with it hands and other things are left out, and
 *  a cube already found may be SLACK less sure. record: one block of OUT numbers per crop size (all NaN: no cube), then the
 *  change of the crop since the frame before. picture: 24 x 24 grey. Frames must come in order, one at a time. */
export function looker(net, W, H, sizes = SIZES) {
  const P = SIZE * SIZE; let box = null, missed = 0, last = null;
  return async (raw, need) => {
    const f = yellowed(raw);
    const record = new Float32Array(recordSize(sizes.length)).fill(NaN), picture = new Uint8Array(576), seen = await net.detect(f, W, H, box);
    const found = seen && (!need || seen.score >= need || (box && iou(box, seen) >= 0.3 && seen.score >= need - SLACK)) ? seen : null;
    if (found) { box = box && iou(box, found) >= 0.3 ? Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, box[k] + 0.6 * (found[k] - box[k])])) : found; missed = 0; }
    else if (box && ++missed > 8) box = null;
    if (!box || (need && !found)) { last = null; return { record, picture, box: null }; }
    const planes = new Float32Array(sizes.length * 3 * P);
    sizes.forEach((scale, v) => {
      const side = scale * Math.max(box.w, box.h), a = v * 3 * P; sample(f, W, H, box.x + box.w / 2 - side / 2, box.y + box.h / 2 - side / 2, side, SIZE, planes, a, { edge: true });
    });
    // 24 x 24 grey thumbnail of the crop, to tell a still cube from a moving one
    const th = new Float32Array(576), cell = SIZE / 24;
    for (let y = 0; y < SIZE; y += 2) for (let x = 0; x < SIZE; x += 2) { const k = y * SIZE + x; th[Math.floor(y / cell) * 24 + Math.floor(x / cell)] += (0.3 * planes[k] + 0.59 * planes[k + P] + 0.11 * planes[k + 2 * P]) / (cell * cell / 4); }
    record.set(await net.read(planes, sizes.length));
    if (last) record[record.length - 1] = th.reduce((s, v, k) => s + Math.abs(v - last[k]), 0) / 576;
    picture.set(th.map(v => Math.round(255 * v))); last = th;
    return { record, picture, box };
  };
}
