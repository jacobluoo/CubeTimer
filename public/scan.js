// Learns the six colours from the cube itself. Webcams tint and wash out colours, so rather
// than comparing with fixed colours, all 54 stickers are sorted into six groups of nine.
import { lab, ROTATIONS } from './vision.js';

export const distance = (p, q) => Math.hypot(0.35 * (p[0] - q[0]), p[1] - q[1], p[2] - q[2]);

/** faces[c] = nine RGB readings of the face whose centre has colour c. */
export function sortColours(faces) {
  const cells = faces.flatMap((cells, f) => cells.map((rgb, i) => ({ rgb, p: lab(rgb), fixed: i === 4 ? f : -1 })));
  let refs = faces.map(c => lab(c[4]));
  for (let round = 0; round < 5; round++) {
    const room = Array(6).fill(8), pairs = [];
    cells.forEach(c => { c.to = c.fixed; if (c.fixed < 0) refs.forEach((r, k) => pairs.push([distance(c.p, r), c, k])); });
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [, c, k] of pairs) if (c.to < 0 && room[k]) { c.to = k; room[k]--; }
    for (let changed = true; changed;) { // swap pairs while that lowers the total distance
      changed = false;
      for (const a of cells) for (const b of cells) {
        if (a.fixed >= 0 || b.fixed >= 0 || a.to === b.to) continue;
        if (distance(a.p, refs[b.to]) + distance(b.p, refs[a.to]) < distance(a.p, refs[a.to]) + distance(b.p, refs[b.to]) - 1e-6) { [a.to, b.to] = [b.to, a.to]; changed = true; }
      }
    }
    refs = refs.map((_, k) => mid(cells.filter(c => c.to === k).map(c => c.p)));
  }
  return { grids: faces.map((_, f) => cells.slice(f * 9, f * 9 + 9).map(c => c.to)), colours: refs.map((_, k) => mid(cells.filter(c => c.to === k).map(c => c.rgb))) };
}
const mid = list => [0, 1, 2].map(i => { const v = list.map(p => p[i]).sort((a, b) => a - b); return v[v.length >> 1]; });

/** The colours to use after a scan. seen[i]: colour of the i-th face shown, names[i]: which colour that is. Only a scan that
 *  fits the scramble proves that the faces were shown in the right order; after any other the old ones stay. */
export function coloursAfter(ok, old, seen, names) { if (!ok) return old; const out = []; names.forEach((name, i) => { out[name] = seen[i]; }); return out; }

/** Collects one steady reading of each face, in the order white, red, green, yellow, orange, blue. */
export class Scan {
  constructor(steady = 10) { this.steady = steady; this.faces = []; this.last = null; this.count = 0; this.same = -1; }
  get next() { return this.faces.length; }
  get done() { return this.faces.length === 6; }
  /** Give every frame's faces; returns true when a face has just been captured. */
  add(found) {
    if (this.done) return false;
    const size = f => Math.abs((f.cells[5][0] - f.cells[4][0]) * (f.cells[7][1] - f.cells[4][1]) - (f.cells[5][1] - f.cells[4][1]) * (f.cells[7][0] - f.cells[4][0]));
    const f = [...found].sort((a, b) => size(b) - size(a))[0]; // the face turned most towards the camera
    if (!f) return false; // tolerate dropped frames
    const l = this.last;
    this.last = f;
    const still = l && Math.hypot(f.cells[4][0] - l.cells[4][0], f.cells[4][1] - l.cells[4][1]) < 12
      // The finder may start from any corner of the face, so compare in every rotation.
      && ROTATIONS.some(rot => rot.every((from, i) => distance(lab(f.rgb[from]), lab(l.rgb[i])) < 14));
    this.count = still ? this.count + 1 : 0;
    this.same = this.faces.findIndex(g => distance(lab(g[4]), lab(f.rgb[4])) < 9);
    if (this.same >= 0 || this.count < this.steady) return false;
    this.faces.push(f.rgb); this.count = 0; this.last = null;
    return true;
  }
}
