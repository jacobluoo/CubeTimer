// The simulated cube as the camera would see it, including one layer part-way through a turn, and how well that
// matches a frame. A pose is [qw,qx,qy,qz, x,y (centre, px), s (px per piece)]; body axes are those of public/cube.js.
import { STICKERS } from '../../public/cube.js';
import { F } from '../pose.mjs';

export const W = 640, H = 360, C = 6;
const NS = 5, OFF = [[0, 0], [-.31, -.31], [.31, -.31], [-.31, .31], [.31, .31]];
const OU = Float64Array.from(OFF, o => o[0]), OV = Float64Array.from(OFF, o => o[1]), AX = new Float64Array(36);
const PTS = new Float64Array(54 * NS * 3), NORM = new Float64Array(18);
for (let f = 0; f < 6; f++) {
  const at = i => STICKERS[f * 9 + i].pos, n = STICKERS[f * 9].n, u = at(5).map((v, k) => v - at(4)[k]), v = at(7).map((x, k) => x - at(4)[k]);
  u.forEach((x, k) => { AX[f * 6 + k] = x; AX[f * 6 + 3 + k] = v[k]; });
  n.forEach((x, k) => { NORM[f * 3 + k] = x; });
  for (let i = 0; i < 9; i++) OFF.forEach(([a, b], j) => { for (let k = 0; k < 3; k++) PTS[((f * 9 + i) * NS + j) * 3 + k] = at(i)[k] + .5 * n[k] + a * u[k] + b * v[k]; });
}
// Layer l = axis*3 + (coordinate+1): which layer of its axis each sticker belongs to.
export const COORD = [0, 1, 2].map(a => Int8Array.from(STICKERS, s => s.pos[a]));

const R = new Float64Array(9), Q = new Float64Array(9), cam = new Float64Array(3), T = new Float64Array(3), lim = 1.42;
function setPose(p) {
  const [w, x, y, z] = p;
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y);
  R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x);
  R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  T[0] = (p[4] - W / 2) / p[6]; T[1] = (p[5] - H / 2) / p[6]; T[2] = F / p[6];
  for (let k = 0; k < 3; k++) cam[k] = -(R[k] * T[0] + R[k + 3] * T[1] + R[k + 6] * T[2]);
}
function setLayer(axis, a) { // Q = R * rotation about axis
  const i = (axis + 1) % 3, j = (axis + 2) % 3, c = Math.cos(a), s = Math.sin(a);
  for (let r = 0; r < 9; r += 3) { Q[r + axis] = R[r + axis]; Q[r + i] = c * R[r + i] + s * R[r + j]; Q[r + j] = -s * R[r + i] + c * R[r + j]; }
}
/** Calls cb(sticker, area, turning) for each piece side the camera could see, with sample positions in SX, SY (-1 = hidden). */
export const SX = new Float64Array(NS), SY = new Float64Array(NS);
export function cells(p, layer, angle, cb) {
  setPose(p);
  const turned = angle !== 0, axis = layer / 3 | 0, lc = layer % 3 - 1, co = COORD[axis], i1 = (axis + 1) % 3, i2 = (axis + 2) % 3;
  if (turned) setLayer(axis, angle);
  const ca = Math.cos(angle), sa = Math.sin(angle), k = SCALE = p[6] * p[6] / 1000;
  for (let g = 0; g < (turned ? 2 : 1); g++) {
    const m = g ? Q : R;
    for (let f = 0; f < 6; f++) {
      const n0 = NORM[f * 3], n1 = NORM[f * 3 + 1], n2 = NORM[f * 3 + 2];
      const nx = m[0] * n0 + m[1] * n1 + m[2] * n2, ny = m[3] * n0 + m[4] * n1 + m[5] * n2, nz = m[6] * n0 + m[7] * n1 + m[8] * n2;
      const tx = T[0] + 1.5 * nx, ty = T[1] + 1.5 * ny, tz = T[2] + 1.5 * nz, cos = -(nx * tx + ny * ty + nz * tz) / Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (cos < .12) continue;
      const area = cos * k * (T[2] / tz) ** 2;
      for (let i = f * 9; i < f * 9 + 9; i++) {
        if (turned && (co[i] === lc) !== (g === 1)) continue;
        for (let j = 0; j < NS; j++) {
          const o = (i * NS + j) * 3, a = PTS[o], b = PTS[o + 1], c = PTS[o + 2];
          if (turned && hidden(a, b, c, g, axis, lc, i1, i2, ca, sa, co[i])) { SX[j] = -1; continue; }
          const z = m[6] * a + m[7] * b + m[8] * c + T[2];
          SX[j] = W / 2 + F * (m[0] * a + m[1] * b + m[2] * c + T[0]) / z; SY[j] = H / 2 + F * (m[3] * a + m[4] * b + m[5] * c + T[1]) / z;
        }
        cb(i, area, g);
      }
    }
  }
}
// Is a point covered by a corner of a layer that is turned relative to its own?
const P = new Float64Array(3);
function hidden(a, b, c, g, axis, lc, i1, i2, ca, sa, own) {
  P[0] = a; P[1] = b; P[2] = c;
  if (g) { const u = P[i1], v = P[i2]; P[i1] = ca * u - sa * v; P[i2] = sa * u + ca * v; }
  const z0 = P[axis], dz = cam[axis] - z0;
  for (let l = -1; l < 2; l++) {
    if (l === own || (l === lc) === (g === 1) || (l - own) * dz < 0) continue;
    for (let e = -.45; e < .5; e += .45) {
      const t = (l + e - z0) / dz; if (t <= 0 || t >= 1) continue;
      let u = P[i1] + t * (cam[i1] - P[i1]), v = P[i2] + t * (cam[i2] - P[i2]);
      if (l === lc) { const q = ca * u + sa * v; v = -sa * u + ca * v; u = q; }
      if (u < lim && u > -lim && v < lim && v > -lim) return true;
    }
  }
  return false;
}
let SCALE = 1;
const FLOOR = -.4;
let img, table, st, sum, moving; // for the callback
function add(i, area, g) {
  const c = st[i]; let s = 0;
  for (let j = 0; j < NS; j++) { const x = SX[j]; if (x < 0) continue; const X = x + .5 | 0, Y = SY[j] + .5 | 0; s += X < 0 || Y < 0 || X >= W || Y >= H ? -1 : table[img[Y * W + X] * C + c]; }
  sum += area * (g ? Math.max(FLOOR, s / NS) * moving : s / NS); // a turning layer is smeared, so a poor match there says little
}
/** Log-likelihood ratio (cube there against no cube there) of a cube state in a pose. im: colour index per pixel. */
export function match(im, tab, state, p, layer = 0, angle = 0, weight = 1) { if (!angle) return whole(im, tab, state, p); if (layer % 3 !== 1) return part(im, tab, state, p, layer, angle, weight); img = im; table = tab; st = state; sum = 0; moving = weight; cells(p, layer, angle, add); return sum; }

// The same without a turning layer, written out flat because it runs millions of times.
function whole(im, tab, s, p) {
  setPose(p); const k = p[6] * p[6] / 1000, X0 = W / 2 + .5, Y0 = H / 2 + .5; let total = 0;
  for (let f = 0; f < 6; f++) {
    const n0 = NORM[f * 3], n1 = NORM[f * 3 + 1], n2 = NORM[f * 3 + 2];
    const nx = R[0] * n0 + R[1] * n1 + R[2] * n2, ny = R[3] * n0 + R[4] * n1 + R[5] * n2, nz = R[6] * n0 + R[7] * n1 + R[8] * n2;
    const tx = T[0] + 1.5 * nx, ty = T[1] + 1.5 * ny, tz = T[2] + 1.5 * nz, cos = -(nx * tx + ny * ty + nz * tz) / Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (cos < .12) continue;
    const u = f * 6, u0 = AX[u], u1 = AX[u + 1], u2 = AX[u + 2], v0 = AX[u + 3], v1 = AX[u + 4], v2 = AX[u + 5];
    const ux = (R[0] * u0 + R[1] * u1 + R[2] * u2) * F, uy = (R[3] * u0 + R[4] * u1 + R[5] * u2) * F, uz = R[6] * u0 + R[7] * u1 + R[8] * u2;
    const vx = (R[0] * v0 + R[1] * v1 + R[2] * v2) * F, vy = (R[3] * v0 + R[4] * v1 + R[5] * v2) * F, vz = R[6] * v0 + R[7] * v1 + R[8] * v2, fx = tx * F, fy = ty * F;
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      const c = s[f * 9 + i], cu = i % 3 - 1, cv = (i / 3 | 0) - 1;
      for (let j = 0; j < NS; j++) {
        const a = cu + OU[j], b = cv + OV[j], z = 1 / (tz + a * uz + b * vz), X = X0 + (fx + a * ux + b * vx) * z | 0, Y = Y0 + (fy + a * uy + b * vy) * z | 0;
        sum += X < 0 || Y < 0 || X >= W || Y >= H ? -1 : tab[im[Y * W + X] * C + c];
      }
    }
    total += sum * cos * k * (T[2] / tz) ** 2;
  }
  return total / NS;
}
// The same with an outer layer turned. Only the side further from the camera can be covered by corners of the other.
function part(im, tab, s, p, layer, angle, weight) {
  setPose(p); const axis = layer / 3 | 0, lc = layer % 3 - 1, i1 = (axis + 1) % 3, i2 = (axis + 2) % 3, co = COORD[axis]; setLayer(axis, angle);
  const ca = Math.cos(angle), sa = Math.sin(angle), k = p[6] * p[6] / 1000, X0 = W / 2 + .5, Y0 = H / 2 + .5, nearLayer = cam[axis] * lc > .5; let total = 0;
  for (let g = 0; g < 2; g++) {
    const m = g ? Q : R, far = (g === 1) !== nearLayer, sg = g ? -sa : sa; // sg: from this side's frame to the other side's
    // camera in this side's own frame
    const c1 = g ? ca * cam[i1] + sa * cam[i2] : cam[i1], c2 = g ? -sa * cam[i1] + ca * cam[i2] : cam[i2];
    for (let f = 0; f < 6; f++) {
      const n0 = NORM[f * 3], n1 = NORM[f * 3 + 1], n2 = NORM[f * 3 + 2];
      const nx = m[0] * n0 + m[1] * n1 + m[2] * n2, ny = m[3] * n0 + m[4] * n1 + m[5] * n2, nz = m[6] * n0 + m[7] * n1 + m[8] * n2;
      const tx = T[0] + 1.5 * nx, ty = T[1] + 1.5 * ny, tz = T[2] + 1.5 * nz, cos = -(nx * tx + ny * ty + nz * tz) / Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (cos < .12) continue; const area = cos * k * (T[2] / tz) ** 2;
      for (let i = f * 9; i < f * 9 + 9; i++) {
        if ((co[i] === lc) !== (g === 1)) continue; const c = s[i]; let sum = 0;
        for (let o = i * NS * 3, e = o + NS * 3; o < e; o += 3) {
          if (far) {
            const z0 = PTS[o + axis], dz = cam[axis] - z0, u0 = PTS[o + i1], v0 = PTS[o + i2]; let out = false;
            for (let e2 = 0; e2 < 3 && !out; e2++) { const pl = g ? lc * (.45 - e2 * .7) : lc * (.55 + e2 * .45), t = (pl - z0) / dz; if (t <= 0 || t >= 1) continue; const u = u0 + t * (c1 - u0), v = v0 + t * (c2 - v0), a = ca * u + sg * v, b = -sg * u + ca * v; out = a < lim && a > -lim && b < lim && b > -lim; }
            if (out) continue;
          }
          const a = PTS[o], b = PTS[o + 1], d = PTS[o + 2], z = F / (m[6] * a + m[7] * b + m[8] * d + T[2]), X = X0 + (m[0] * a + m[1] * b + m[2] * d + T[0]) * z | 0, Y = Y0 + (m[3] * a + m[4] * b + m[5] * d + T[1]) * z | 0;
          sum += X < 0 || Y < 0 || X >= W || Y >= H ? -1 : tab[im[Y * W + X] * C + c];
        }
        sum /= NS; total += area * (g ? Math.max(FLOOR, sum) * weight : sum);
      }
    }
  }
  return total;
}
// Quick version for trying many turns from one pose: the pieces outside the layer do not change, so add them up once.
const LIST = Array.from({ length: 9 }, (_, l) => Int8Array.from([...Array(54).keys()].filter(i => COORD[l / 3 | 0][i] === l % 3 - 1)));
const still = new Float64Array(54), rest = new Float64Array(9);
export function prepare(im, tab, state, p) {
  img = im; table = tab; st = state; still.fill(0);
  let all = 0; cells(p, 0, 0, (i, area) => { sum = 0; add(i, area, 0); still[i] = sum; all += sum; });
  for (let l = 0; l < 9; l++) { let s = 0; for (const i of LIST[l]) s += still[i]; rest[l] = all - s; }
}
/** Like match(), for the state and pose given to prepare() with `layer` turned by any `angle`. */
export function tryTurn(layer, angle, weight) {
  const axis = layer / 3 | 0, k = SCALE; setLayer(axis, angle); let total = 0;
  let last = -1, area = 0; const m = Q;
  for (const i of LIST[layer]) {
    const f = i / 9 | 0;
    if (f !== last) {
      last = f; const n0 = NORM[f * 3], n1 = NORM[f * 3 + 1], n2 = NORM[f * 3 + 2];
      const nx = m[0] * n0 + m[1] * n1 + m[2] * n2, ny = m[3] * n0 + m[4] * n1 + m[5] * n2, nz = m[6] * n0 + m[7] * n1 + m[8] * n2;
      const tx = T[0] + 1.5 * nx, ty = T[1] + 1.5 * ny, tz = T[2] + 1.5 * nz, cos = -(nx * tx + ny * ty + nz * tz) / Math.sqrt(tx * tx + ty * ty + tz * tz);
      area = cos < .12 ? 0 : cos * k * (T[2] / tz) ** 2;
    }
    if (!area) continue; const c = st[i]; let s = 0;
    for (let o = i * NS * 3, e = o + NS * 3; o < e; o += 3) {
      const a = PTS[o], b = PTS[o + 1], d = PTS[o + 2], z = F / (m[6] * a + m[7] * b + m[8] * d + T[2]);
      const X = W / 2 + (m[0] * a + m[1] * b + m[2] * d + T[0]) * z + .5 | 0, Y = H / 2 + (m[3] * a + m[4] * b + m[5] * d + T[1]) * z + .5 | 0;
      s += X < 0 || Y < 0 || X >= W || Y >= H ? -1 : table[img[Y * W + X] * C + c];
    }
    s /= NS; total += area * (weight < 1 ? Math.max(FLOOR, s) * weight : s);
  }
  return rest[layer] + total;
}
/** Share of the best possible match that this state reaches in this pose, looking only at what is not covered. */
export function agreement(im, tab, state, p, layer = 0, angle = 0) {
  let own = 0, top = 0;
  cells(p, layer, angle, (i, area) => {
    const t = [0, 0, 0, 0, 0, 0]; for (let j = 0; j < NS; j++) { if (SX[j] < 0 || SX[j] >= W - 1 || SY[j] < 0 || SY[j] >= H - 1) continue; const o = im[(SY[j] + .5 | 0) * W + (SX[j] + .5 | 0)] * C; for (let c = 0; c < C; c++) t[c] += tab[o + c]; }
    const m = Math.max(...t) / NS; if (m < .7) return; top += area * m; own += area * Math.max(-m, t[state[i]] / NS);
  });
  return { share: top ? own / top : 0, seen: top };
}

export const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
export const turnQ = (axis, a) => { const q = [Math.cos(a / 2), 0, 0, 0]; q[axis + 1] = Math.sin(a / 2); return q; };
export const angleBetween = (p, q) => 2 * Math.acos(Math.min(1, Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3])));
let seedState = 1; export const seed = n => { seedState = n | 0; };
export const rand = () => { seedState = (seedState + 0x6d2b79f5) | 0; let t = Math.imul(seedState ^ seedState >>> 15, 1 | seedState); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rnd = () => rand() * 2 - 1;
/** Rotate a pose a little, in camera axes. */
export function nudge(p, rx, ry, rz, dx, dy, ds) {
  const w = p[0], x = p[1], y = p[2], z = p[3]; rx /= 2; ry /= 2; rz /= 2;
  const o = [w - rx * x - ry * y - rz * z, x + rx * w + ry * z - rz * y, y + ry * w + rz * x - rx * z, z + rz * w + rx * y - ry * x, p[4] + dx, p[5] + dy, p[6] * ds], n = Math.hypot(o[0], o[1], o[2], o[3]);
  o[0] /= n; o[1] /= n; o[2] /= n; o[3] /= n; return o;
}
/** Random hill climb. value(pose, angle) -> score. Returns { p, a, e }. */
export function climb(value, p, a, n, big = 1, turnBy = 0) {
  let e = value(p, a);
  for (let i = 0; i < n; i++) {
    const k = big * (1 - .85 * i / n), m = i % 4; let b = a, q = p;
    if (turnBy && m === 3) b = a + rnd() * turnBy * k;
    if (m !== 3 || !turnBy) q = m === 1 ? nudge(p, 0, 0, 0, rnd() * 6 * k, rnd() * 6 * k, 1) : nudge(p, rnd() * .22 * k, rnd() * .22 * k, rnd() * .22 * k, m ? rnd() * 5 * k : 0, m ? rnd() * 5 * k : 0, m === 2 ? 1 + rnd() * .05 * k : 1);
    const v = value(q, b); if (v > e) { e = v; p = q; a = b; }
  }
  return { p, a, e };
}
/** Is (x, y) inside the cube's outline, grown by `pad` (1 = exact)? Returns a test for one pose. */
export function outline(p, pad = 1) {
  setPose(p); const pts = [];
  for (const x of [-1.5, 1.5]) for (const y of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) { const a = x * pad, b = y * pad, c = z * pad, d = R[6] * a + R[7] * b + R[8] * c + T[2]; pts.push([W / 2 + F * (R[0] * a + R[1] * b + R[2] * c + T[0]) / d, H / 2 + F * (R[3] * a + R[4] * b + R[5] * c + T[1]) / d]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = P => { const o = []; for (const q of P) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (q[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (q[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; };
  const h = [...half(pts), ...half(pts.reverse())];
  return (x, y) => h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });
}
/** Lines of the drawn cube, for debugging pictures: cb([x,y],[x,y]) */
export function lines(p, layer, angle, cb) { cells(p, layer, angle, (i, area, g) => cb(i, g, [1, 2, 4, 3].map(j => [SX[j], SY[j]]))); }
