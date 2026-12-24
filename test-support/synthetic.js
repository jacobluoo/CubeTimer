// Renders fake camera frames of a solve so the whole pipeline can be tested without a camera.
import { apply } from '../public/cube.js';
import { quads } from '../public/render.js';
import { DEFAULT_COLOURS } from '../public/vision.js';

export function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }

export function frame(state, { w = 480, h = 360, yaw = -0.6, pitch = 0.5, scale = 48, noise = 5, light = 1, turning, random, stickerless, fused, tint = c => c, blur = 0 }) {
  const px = new Float32Array(w * h * 3).fill(95);
  const poly = (pts, rgb) => {
    const x0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[0])))), x1 = Math.min(w - 1, Math.ceil(Math.max(...pts.map(p => p[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1])))), y1 = Math.min(h - 1, Math.ceil(Math.max(...pts.map(p => p[1]))));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      let pos = 0, neg = 0;
      pts.forEach((p, i) => { const q = pts[(i + 1) % 4], c = (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]); if (c > 0) pos++; else if (c < 0) neg++; });
      if (!pos || !neg) for (let c = 0; c < 3; c++) px[(y * w + x) * 3 + c] = rgb[c];
    }
  };
  for (const q of quads(state, { yaw, pitch, scale, cx: w / 2, cy: h / 2 }, turning)) {
    if (fused) { // like a real stickerless cube: no seams, just a hole where corners meet
      const paint = tint(DEFAULT_COLOURS[q.colour]).map(v => v * light), mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      poly(q.base, paint);
      q.base.forEach((p, i) => { const a = mix(p, q.base[(i + 1) % 4], 0.13), b = mix(p, q.base[(i + 3) % 4], 0.13); poly([p, a, mix(a, b, 0.5), b], [55, 58, 62]); });
      continue;
    }
    poly(q.base, stickerless ? tint(DEFAULT_COLOURS[q.colour]).map(v => v * light * 0.72) : [20, 20, 22]); poly(q.top, tint(DEFAULT_COLOURS[q.colour]).map(v => v * light));
  }
  for (let n = 0; n < blur; n++) for (const step of [3, w * 3]) {
    const src = px.slice();
    for (let i = step; i < px.length - step; i++) px[i] = (src[i - step] + src[i] + src[i + step]) / 3;
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] = px[i * 3 + c] + (random() + random() - 1) * noise * 2;
  return { data, w, h };
}

/** Yields { t, ...frame } at 30 fps while the cube wobbles in the hands and gets re-gripped. */
export function* film(start, moves, { tps = 4, fps = 30, random, regrip = 0.15, hide = 0, ...look }) {
  let state = start, yaw = -0.6, pitch = 0.5;
  const period = 1 / tps, total = moves.length * period;
  let done = 0;
  for (let k = 0; k / fps < total + 0.5; k++) {
    const t = k / fps, i = Math.min(moves.length, Math.floor(t / period));
    while (done < i) { state = apply(state, moves[done++]); if (random() < regrip) { yaw += (random() < 0.5 ? 1 : -1) * Math.PI / 2; } if (random() < regrip / 2) pitch = -pitch; }
    const phase = (t - i * period) / period; // turn during the last 40% of each period
    const turning = i < moves.length && phase > 0.6 ? { move: moves[i], progress: (phase - 0.6) / 0.4 } : undefined;
    if (random() < hide) { yield { t }; continue; }
    yield { t, ...frame(state, { ...look, random, turning, yaw: yaw + 0.1 * Math.sin(t * 2), pitch: pitch + 0.08 * Math.sin(t * 3) }) };
  }
}

/** Roughly the user's webcam: blue-green tint, washed out. */
export const webcam = ([r, g, b]) => [0.62 * r + 45, 0.55 * g + 0.12 * r + 100, 0.45 * b + 0.05 * g + 112].map(v => Math.min(255, v));
/** Camera angle that looks straight at each face (U R F D L B). */
export const FACING = [[0, Math.PI / 2], [-Math.PI / 2, 0], [0, 0], [0, -Math.PI / 2], [Math.PI / 2, 0], [Math.PI, 0]];
