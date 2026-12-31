// Projects the cube to 2D quads. Used for the replay view and for synthetic test frames.
import { STICKERS, MOVES, rotate } from './cube.js';

/** view: { yaw, pitch, scale, cx, cy, tilt: optional matrix (rows of 9) }, turning: { move, progress 0-1 } */
export function quads(state, view, turning) {
  const out = [], mv = turning && MOVES[turning.move];
  STICKERS.forEach((st, i) => {
    const axes = [0, 1, 2].filter(k => st.n[k] === 0);
    const corner = (a, b, half) => {
      const p = st.pos.map((v, k) => v + st.n[k] * 0.5);
      p[axes[0]] += a * half; p[axes[1]] += b * half;
      return p;
    };
    const project = p => {
      if (mv && mv.layers.includes(st.pos[mv.axis])) p = rotate(p, mv.axis, mv.angle * turning.progress);
      if (view.tilt) p = [0, 3, 6].map(r => view.tilt[r] * p[0] + view.tilt[r + 1] * p[1] + view.tilt[r + 2] * p[2]);
      p = rotate(rotate(p, 1, view.yaw), 0, view.pitch);
      const s = view.scale * 12 / (12 - p[2]);
      return [view.cx + p[0] * s, view.cy - p[1] * s, p[2]];
    };
    const ring = half => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => project(corner(a, b, half)));
    const base = ring(0.5), top = ring(0.42);
    const area = (base[1][0] - base[0][0]) * (base[2][1] - base[0][1]) - (base[1][1] - base[0][1]) * (base[2][0] - base[0][0]);
    const sign = st.n[0] + st.n[1] + st.n[2], flip = axes[0] === 0 && axes[1] === 2 ? -1 : 1;
    if (area * sign * flip >= 0) return; // facing away
    out.push({ base, top, colour: state[i], depth: base.reduce((t, p) => t + p[2], 0) });
  });
  return out.sort((a, b) => a.depth - b.depth);
}

const PAINT = ['#f4f4f4', '#c8202f', '#12a150', '#f5d90a', '#ff7a1a', '#1457c8'];
export const USUAL_LOOK = { yaw: -0.6, pitch: 0.5 };
/** Where you look from after dragging by dx, dy (in cube-picture widths): the near side follows the pointer, up to straight above or below. */
export const dragLook = ({ yaw, pitch }, dx, dy) => ({ yaw: yaw + dx * Math.PI, pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch + dy * Math.PI)) });
export function draw(ctx, state, turning, tilt, look = USUAL_LOOK) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  const poly = (pts, fill) => {
    ctx.beginPath(); pts.forEach(p => ctx.lineTo(p[0], p[1])); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  };
  for (const q of quads(state, { ...look, scale: Math.min(w, h) / 5.4, cx: w / 2, cy: h / 2, tilt }, turning)) {
    poly(q.base, '#111'); poly(q.top, PAINT[q.colour]);
  }
}
