// Finds 3x3 cube faces in an RGBA frame. No trained model: sticker-shaped regions are
// segmented by edges, then grouped into 3x3 lattices, then coloured using the scanned cube.
export const COLOUR_NAMES = ['white', 'red', 'green', 'yellow', 'orange', 'blue']; // = U R F D L B
export const DEFAULT_COLOURS = [[225, 225, 225], [185, 25, 35], [20, 150, 70], [225, 215, 40], [245, 110, 25], [20, 75, 175]];

const lin = v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const g = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function lab([r, gr, b]) {
  r = lin(r); gr = lin(gr); b = lin(b);
  const x = g((0.4124 * r + 0.3576 * gr + 0.1805 * b) / 0.9505);
  const y = g(0.2126 * r + 0.7152 * gr + 0.0722 * b);
  const z = g((0.0193 * r + 0.1192 * gr + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** Webcams can make yellow look lime, which is then taken for green or white. No sticker is lime, so lime is made yellow again;
 *  hues from 105 to 120 degrees change gradually and all other colours not at all. */
export function trueYellow(r, g, b) {
  const range = g - b; if (g < 70 || r >= g || r <= b || range < 0.2 * g) return [r, g, b];
  const hue = 60 + 60 * (g - r) / range, much = Math.min(1, (hue - 60) / 2, (120 - hue) / 15), low = Math.min(b, 0.1 * g);
  return [r + (g - r) * much, g, b + (low - b) * much];
}
/** The six colours in the form that classify() and the finders compare with. */
export const references = colours => colours.map(c => lab(trueYellow(...c)));
export const classify = (rgb, refs) => nearest(rgb, refs)[0];
function nearest(rgb, refs) { // [colour, distance]
  const p = lab(trueYellow(...rgb));
  let best = 0, bd = Infinity;
  refs.forEach((q, i) => { // lightness counts for less: it is what shadows change
    const d = (0.35 * (p[0] - q[0])) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  return [best, Math.sqrt(bd)];
}

export function findRegions(data, w, h, { edge = 26, dark = 60 } = {}) {
  const n = w * h, open = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, k = i * 4;
      if (Math.max(data[k], data[k + 1], data[k + 2]) < dark) continue;
      const up = k - w * 4, dn = k + w * 4;
      if (Math.abs(data[k + 4] - data[k - 4]) < edge && Math.abs(data[k + 5] - data[k - 3]) < edge && Math.abs(data[k + 6] - data[k - 2]) < edge
        && Math.abs(data[dn] - data[up]) < edge && Math.abs(data[dn + 1] - data[up + 1]) < edge && Math.abs(data[dn + 2] - data[up + 2]) < edge) open[i] = 1;
    }
  const regions = [], stack = new Int32Array(n), maxArea = n / 30;
  for (let s = 0; s < n; s++) {
    if (!open[s]) continue;
    let top = 0, a = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0, r = 0, gr = 0, b = 0;
    stack[top++] = s; open[s] = 0;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      a++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y;
      r += data[i * 4]; gr += data[i * 4 + 1]; b += data[i * 4 + 2];
      if (open[i - 1]) { open[i - 1] = 0; stack[top++] = i - 1; }
      if (open[i + 1]) { open[i + 1] = 0; stack[top++] = i + 1; }
      if (open[i - w]) { open[i - w] = 0; stack[top++] = i - w; }
      if (open[i + w]) { open[i + w] = 0; stack[top++] = i + w; }
    }
    if (a < 12 || a > maxArea) continue;
    const x = sx / a, y = sy / a;
    const det = (xx / a - x * x + 1 / 12) * (yy / a - y * y + 1 / 12) - (xy / a - x * y) ** 2;
    const fill = a / (12 * Math.sqrt(Math.max(det, 1e-6))); // 1 for any solid parallelogram
    if (fill > 0.8 && fill < 1.2) regions.push({ x, y, area: a, rgb: [r / a, gr / a, b / a] });
  }
  return regions;
}

// Stickerless cubes: same-coloured neighbours blend together, but the four holes around the
// centre piece stay dark. Find small dark spots, then four of them in a parallelogram.
export function findHoles(data, w, h, { contrast = 22 } = {}) {
  const n = w * h, v = new Uint8Array(n), b = new Uint8Array(n), spots = [];
  for (let i = 0, k = 0; i < n; i++, k += 4) v[i] = Math.max(data[k], data[k + 1], data[k + 2]);
  for (let y = 1; y < h - 1; y++)
    for (let i = y * w + 1, e = i + w - 2; i < e; i++)
      b[i] = (v[i - w - 1] + v[i - w] + v[i - w + 1] + v[i - 1] + v[i] + v[i + 1] + v[i + w - 1] + v[i + w] + v[i + w + 1]) / 9;
  for (const r of [5, 9]) {
    const g = Math.round(r * 0.7), ring = [1 * r, g * w + g, r * w, g * w - g, -r, -g * w - g, -r * w, -g * w + g];
    for (let y = r + 1; y < h - r - 1; y++)
      for (let x = r + 1; x < w - r - 1; x++) {
        const i = y * w + x, c = b[i], need = c + contrast;
        if ((b[i + r] < need) + (b[i - r] < need) > 1) continue;
        if (b[i - 1] < c || b[i + 1] <= c || b[i - w] < c || b[i + w] <= c) continue; // local minimum
        let low = 0, sum = 0;
        for (const o of ring) { if (b[i + o] < need) low++; sum += b[i + o]; }
        if (low <= 1) spots.push({ x, y, depth: sum / 8 - c });
      }
  }
  spots.sort((p, q) => q.depth - p.depth);
  const keep = [];
  for (const p of spots) {
    if (keep.every(q => Math.hypot(p.x - q.x, p.y - q.y) > 5)) keep.push(p);
    if (keep.length === 60) break;
  }
  return keep;
}

// Is any cell centre of grid b inside the outline of grid a?
function overlap(a, b) {
  const [mx, my] = a[4], ux = a[5][0] - mx, uy = a[5][1] - my, vx = a[7][0] - mx, vy = a[7][1] - my, det = ux * vy - uy * vx;
  return b.some(([x, y]) => Math.abs(((x - mx) * vy - (y - my) * vx) / det) < 1.35 && Math.abs(((y - my) * ux - (x - mx) * uy) / det) < 1.35);
}

export function findFacesByHoles(data, w, h, refs, options) {
  const holes = findHoles(data, w, h, options), found = [];
  const deepest = Math.max(1, ...holes.slice(0, 12).map(o => o.depth));
  // Median colour of a cell, or null if it is dark, patchy or not a cube colour.
  const cell = (cx, cy, ux, uy, vx, vy, centre) => {
    const px = [];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      if (centre && (Math.abs(a) < 2 && Math.abs(b) < 2 || Math.abs(a) + Math.abs(b) === 4)) continue; // skip logo and holes
      const s = centre ? 0.18 : 0.12, x = Math.round(cx + s * (a * ux + b * vx)), y = Math.round(cy + s * (a * uy + b * vy));
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      const k = (y * w + x) * 4; px.push([data[k], data[k + 1], data[k + 2]]);
    }
    const mid = [0, 1, 2].map(c => px.map(p => p[c]).sort((p, q) => p - q)[px.length >> 1]);
    if (Math.max(...mid) < 60) return null;
    const alike = px.filter(p => Math.abs(p[0] - mid[0]) + Math.abs(p[1] - mid[1]) + Math.abs(p[2] - mid[2]) < 75).length;
    if (alike < px.length * (centre ? 0.6 : 0.75)) return null;
    const [colour, distance] = refs ? nearest(mid, refs) : [0, 0];
    return distance < 45 ? { rgb: mid, colour, cost: distance / 90 + 3 * (1 - alike / px.length) } : null;
  };
  for (const p of holes) {
    const near = holes.map(o => ({ o, x: o.x - p.x, y: o.y - p.y, d: Math.hypot(o.x - p.x, o.y - p.y) })).filter(o => o.d > 9 && o.d < 110);
    for (const u of near) {
      if (!(u.x > 0 && u.y < u.x && u.y >= -u.x)) continue; // one of the four rotations is enough
      for (const v of near) {
        const cross = u.x * v.y - u.y * v.x, short = Math.min(u.d, v.d), long = Math.max(u.d, v.d);
        if (cross < 0.35 * u.d * v.d || long > 3.2 * short) continue;
        let q = null, e = 0.16 * short + 1;
        for (const o of near) { const d = Math.hypot(o.x - u.x - v.x, o.y - u.y - v.y); if (d < e) { e = d; q = o; } }
        if (!q) continue;
        // Average opposite sides, which evens out perspective.
        const ux = (u.x + q.x - v.x) / 2, uy = (u.y + q.y - v.y) / 2, vx = (v.x + q.x - u.x) / 2, vy = (v.y + q.y - u.y) / 2;
        const mx = p.x + (u.x + v.x + q.x) / 4, my = p.y + (u.y + v.y + q.y) / 4, grid = [], cells = [], rgb = [];
        // The holes round a centre are the darkest; ones on the cube's edges are half hidden.
        let err = 6 * e / short - 3 * Math.min(p.depth, u.o.depth, v.o.depth, q.o.depth) / deepest;
        for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) {
          const x = mx + c * ux + r * vx, y = my + c * uy + r * vy, got = err < Infinity && cell(x, y, ux, uy, vx, vy, !r && !c);
          if (!got) { err = Infinity; break; }
          grid.push(got.colour); rgb.push(got.rgb); cells.push([x, y]); err += got.cost;
        }
        if (err < Infinity) found.push({ face: grid[4], grid, cells, rgb, err });
      }
    }
  }
  found.sort((a, b) => a.err - b.err);
  const faces = [];
  for (const o of found)
    if (faces.every(q => (!refs || q.face !== o.face) && !overlap(q.cells, o.cells) && !overlap(o.cells, q.cells))) faces.push(o);
  return Object.assign(faces.slice(0, 3).map(({ face, grid, cells, rgb }) => ({ face, grid, cells, rgb })), { shapes: holes.length });
}

/** Uses whichever finder, and edge sensitivity, works for this cube and light. */
export function createFinder() {
  const levels = [26, 14, 9, 40], score = { holes: 0, edges: 0 };
  let level = 0, misses = 0, n = 0, blank = 0, trial = 24; // compare both for the first frames that show a cube
  const run = {
    holes: (d, w, h, refs) => findFacesByHoles(d, w, h, refs),
    edges(d, w, h, refs) {
      const faces = findFaces(d, w, h, refs, { edge: levels[level] });
      misses = faces.length ? 0 : misses + 1;
      if (misses >= 3) { level = (level + 1) % levels.length; misses = 0; }
      return faces;
    },
  };
  return (data, w, h, refs) => {
    const best = score.holes > score.edges + 0.3 ? 'holes' : 'edges', other = best === 'holes' ? 'edges' : 'holes';
    const attempt = name => { const r = run[name](data, w, h, refs); score[name] += 0.15 * (r.length - score[name]); return r; };
    const faces = attempt(best);
    blank = faces.length ? 0 : blank + 1;
    // Mid-turn frames are often blank, so only a long gap is a reason to doubt the choice.
    const deciding = trial > 0 || blank > 20;
    if (!deciding && n++ % 16) return faces;
    const alt = attempt(other);
    if (faces.length || alt.length) trial--;
    if (deciding && !faces.length) return alt;
    return faces;
  };
}

export function findFaces(data, w, h, refs, options) {
  const rs = findRegions(data, w, h, options), found = [];
  if (rs.length > 400) return Object.assign([], { shapes: rs.length }); // cluttered or very noisy frame
  for (const c of rs) {
    const near = rs.filter(o => o !== c && o.area > c.area * 0.35 && o.area < c.area * 2.8)
      .map(o => ({ o, dx: o.x - c.x, dy: o.y - c.y, d: Math.hypot(o.x - c.x, o.y - c.y) }))
      .filter(o => o.d < 5 * Math.sqrt(c.area) + 8).sort((a, b) => a.d - b.d).slice(0, 14);
    const at = (x, y, tol) => {
      let best = null, bd = tol;
      for (const q of near) { const d = Math.hypot(q.dx - x, q.dy - y); if (d < bd) { bd = d; best = q; } }
      return best && { r: best.o, e: bd };
    };
    let best = null;
    for (const u of near) for (const v of near) {
      const cross = u.dx * v.dy - u.dy * v.dx; // > 0 keeps the grid un-mirrored
      if (cross < 0.25 * u.d * v.d || c.area < 0.2 * cross || c.area > 1.05 * cross) continue;
      const tol = 0.22 * Math.min(u.d, v.d), cells = [];
      let err = 0;
      for (let r = -1; r <= 1 && cells; r++)
        for (let k = -1; k <= 1; k++) {
          if (!r && !k) { cells.push(c); continue; }
          const hit = at(k * u.dx + r * v.dx, k * u.dy + r * v.dy, tol);
          if (!hit) { err = Infinity; break; }
          cells.push(hit.r); err += hit.e / tol;
        }
      if (err < Infinity && new Set(cells).size === 9 && (!best || err < best.err)) best = { err, cells };
    }
    if (best) found.push(best);
  }
  found.sort((a, b) => a.err - b.err);
  const used = new Set(), faces = [];
  for (const f of found) {
    if (f.cells.some(c => used.has(c))) continue;
    f.cells.forEach(c => used.add(c));
    const grid = f.cells.map(c => (refs ? classify(c.rgb, refs) : 0));
    faces.push({ face: grid[4], grid, cells: f.cells.map(c => [c.x, c.y]), rgb: f.cells.map(c => c.rgb) });
  }
  return Object.assign(faces, { shapes: rs.length }); // shapes: sticker-like regions, for feedback
}

export const ROTATIONS = [[0, 1, 2, 3, 4, 5, 6, 7, 8]];
for (let i = 0; i < 3; i++) ROTATIONS.push([6, 3, 0, 7, 4, 1, 8, 5, 2].map(k => ROTATIONS[i][k]));

// Wrong stickers between a seen face and a state (centres fixed), at the best rotation.
export function mismatches(state, face, grid) {
  let best = 9;
  for (const rot of ROTATIONS) {
    let m = 0;
    for (let i = 0; i < 9 && m < best; i++) if (state[face * 9 + rot[i]] !== grid[i]) m++;
    if (m < best) best = m;
  }
  return best;
}
