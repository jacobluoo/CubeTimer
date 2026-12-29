// Finds a cube of known state in a frame from nothing: many random guesses, then climb from the best.
import { locate, prep } from '../pose.mjs';
import { H, W, angleBetween, climb, match, rand } from './render.mjs';

const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
export function where(rgba) { return locate(prep(rgba, W, H)); }
/** centre {x,y}; sizes [min,max]. Returns distinct poses, best first: { p, e }. */
export function find(im, table, state, centre, sizes, { tries = 40000, keep = 60, spread = 30, top = 4 } = {}) {
  const L = []; let low = -1e9;
  for (let i = 0; i < tries; i++) {
    const q = [gauss(), gauss(), gauss(), gauss()], n = Math.hypot(...q), p = [q[0] / n, q[1] / n, q[2] / n, q[3] / n, centre.x + gauss() * spread * .6, centre.y + gauss() * spread * .6, sizes[0] * (sizes[1] / sizes[0]) ** rand()], e = match(im, table, state, p);
    if (e > low) { L.push({ p, e }); if (L.length > keep * 4) { L.sort((a, b) => b.e - a.e); L.length = keep; low = L.at(-1).e; } }
  }
  L.sort((a, b) => b.e - a.e);
  const value = p => (p[6] < sizes[0] * .9 || p[6] > sizes[1] * 1.1 ? -1e9 : match(im, table, state, p)), out = [];
  for (const c of L.slice(0, keep).map(c => climb(value, c.p, 0, 250)).sort((a, b) => b.e - a.e)) if (out.length < top && out.every(o => angleBetween(o.p, c.p) > .3)) out.push(climb(value, c.p, 0, 300, .3));
  return out.sort((a, b) => b.e - a.e);
}
