// The two pretrained cubevision networks (https://github.com/10FX/cubevision, Apache-2.0, licence in reader/models/).
// Letterbox, second look, box smoothing and crop follow its Rust source (crates/cube-infer), rewritten here in JavaScript.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
export const DET = 320, SIZE = 224, OUT = 6 + 378 + 1 + 9; // per image: present, stickers (face, cell, colour or hidden), turning, orientation
export const FILES = ['cube-detector.fp32.onnx', 'cube-reader.fp32.onnx'];
export function checkModels() {
  const missing = FILES.filter(f => !existsSync(path.join(DIR, f)));
  if (missing.length) throw new Error(`Missing model file ${missing.join(' and ')}. Download cubevision-models-v7.zip from the cubevision v0.5.0 release (https://github.com/10FX/cubevision/releases/tag/v0.5.0) and put the .onnx files in reader/models/`);
}

/** Average-pool a region of an RGBA frame into planes R G B, 0..1. `edge`: repeat the frame's edge instead of grey. */
export function sample(f, W, H, x0, y0, side, size, out, at, { edge, lut } = {}) {
  const s = side / size, span = Math.max(1, Math.round(s)), plane = size * size, n = span * span * 255;
  for (let y = 0; y < size; y++) {
    const sy = Math.round(y0 + (y + 0.5) * s - span / 2);
    for (let x = 0; x < size; x++) {
      const sx = Math.round(x0 + (x + 0.5) * s - span / 2), o = at + y * size + x; let r = 0, g = 0, b = 0;
      if (!edge && (sx + span <= 0 || sy + span <= 0 || sx >= W || sy >= H)) { out[o] = out[o + plane] = out[o + 2 * plane] = 0.5; continue; }
      for (let dy = 0; dy < span; dy++) for (let dx = 0; dx < span; dx++) {
        const k = (Math.min(H - 1, Math.max(0, sy + dy)) * W + Math.min(W - 1, Math.max(0, sx + dx))) * 4;
        if (lut) { r += lut[0][f[k]]; g += lut[1][f[k + 1]]; b += lut[2][f[k + 2]]; } else { r += f[k]; g += f[k + 1]; b += f[k + 2]; }
      }
      out[o] = r / n; out[o + plane] = g / n; out[o + 2 * plane] = b / n;
    }
  }
}

export async function load(threads) {
  checkModels();
  const ort = (await import('onnxruntime-node')).default, opt = { intraOpNumThreads: threads, interOpNumThreads: 1 };
  const [det, rd] = await Promise.all(FILES.map(f => ort.InferenceSession.create(path.join(DIR, f), opt)));
  const look = async (f, W, H, x0, y0, side) => { // box in frame pixels, or null
    const d = new Float32Array(3 * DET * DET); sample(f, W, H, x0, y0, side, DET, d, 0);
    const r = await det.run({ image: new ort.Tensor('float32', d, [1, 3, DET, DET]) }), b = r.box.data, k = r.score.data[0];
    return k < 0.5 ? null : { x: x0 + b[0] * side, y: y0 + b[1] * side, w: (b[2] - b[0]) * side, h: (b[3] - b[1]) * side, score: k };
  };
  return {
    /** Whole frame first, then a closer look when the cube is small there or was lost near `hint`. */
    async detect(f, W, H, hint) {
      const side = Math.max(W, H), a = await look(f, W, H, (W - side) / 2, (H - side) / 2, side), near = a || hint;
      if (!near || Math.max(near.w, near.h) >= side / 4) return a;
      const z = 4 * Math.max(near.w, near.h); return await look(f, W, H, near.x + near.w / 2 - z / 2, near.y + near.h / 2 - z / 2, z) || a;
    },
    /** Reads n crops (planes one after the other): n * OUT numbers. */
    async read(planes, n) {
      const r = await rd.run({ image: new ort.Tensor('float32', planes, [n, 3, SIZE, SIZE]) }), o = new Float32Array(n * OUT);
      for (let i = 0; i < n; i++) {
        o.set(r.present.data.subarray(i * 6, i * 6 + 6), i * OUT); o.set(r.stickers.data.subarray(i * 378, i * 378 + 378), i * OUT + 6);
        o[i * OUT + 384] = r.turning.data[i]; o.set(r.orientation.data.subarray(i * 9, i * 9 + 9), i * OUT + 385);
      }
      return o;
    },
  };
}
