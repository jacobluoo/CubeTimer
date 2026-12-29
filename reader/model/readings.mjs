// Turns the raw numbers of look.mjs into readings for decode.mjs. The looks at a frame can disagree about which way the
// whole cube is turned, so they are not averaged: each one votes with its own faces.
import { OUT } from './nn.mjs';
import { face } from './decode.mjs';
import { angle, nearest } from '../../public/held.js';

export const RULES = { present: 0.5, confidence: 0.45, turning: 0.7, still: 0.02, stillTurning: 0.15, floor: 0.02, order: 0.97, pool: 0.7 };
/** raw: Float32Array of `variants` looks per frame, `use`: which of them to take. */
export function readings(raw, times, variants, use = [...Array(variants).keys()], o = {}) {
  o = { ...RULES, ...o };
  const REC = variants * OUT + 1; let first = true;
  return times.map((t, i) => {
    const looks = use.map(v => raw.subarray(i * REC + v * OUT, i * REC + v * OUT + OUT)), motion = raw[i * REC + REC - 1];
    if (isNaN(looks[0][0])) return { t, moved: true, faces: [] };
    const turning = looks.reduce((a, l) => a + l[384], 0) / looks.length, faces = [];
    for (const l of looks) {
      if (l[384] > o.turning) continue;
      const found = [];
      for (let f = 0; f < 6; f++) {
        if (l[f] < o.present) continue;
        const cells = Array.from({ length: 9 }, (_, c) => {
          const p = [...l.subarray(6 + (f * 9 + c) * 7, 13 + (f * 9 + c) * 7)], hid = p.pop();
          return hid > 0.5 ? null : p.map(x => o.floor + (1 - 6 * o.floor) * x / (1 - hid));
        });
        const seen = cells.filter((p, c) => p && c !== 4);
        if (seen.length && seen.reduce((a, p) => a + Math.max(...p), 0) / seen.length >= o.confidence) found.push([f, cells]);
      }
      for (const [f, cells] of found) faces.push(face(f, cells, { order: found.length > 1 ? o.order : 0.25 }));
    }
    const moved = first || !(motion <= o.still && turning <= o.stillTurning);
    first = false; return { t, moved, faces, turning, motion, share: looks.length ** -o.pool };
  });
}

/** How the whole cube was turned in each frame, [{ t, m }] with m as in public/held.js: the look that agrees best with the others. */
export function orientations(raw, times, variants) {
  const REC = variants * OUT + 1;
  return times.flatMap((t, i) => {
    const looks = Array.from({ length: variants }, (_, v) => Array.from(raw.subarray(i * REC + v * OUT + 385, i * REC + v * OUT + 394)));
    if (looks.some(l => l.some(x => !Number.isFinite(x)))) return []; // no cube found
    const all = looks.map(nearest), off = all.map(a => all.reduce((s, b) => s + angle(a, b), 0));
    return [{ t, m: all[off.indexOf(Math.min(...off))].map(x => Math.round(x * 1000) / 1000) }];
  });
}
