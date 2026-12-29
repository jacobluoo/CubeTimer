// Lets the search listen to the network of motion.mjs: a turn that did not look like itself costs extra.
import { asHeld, holdsOf, sayings } from '../../public/held.js';
import { TOKENS } from '../model/decode.mjs';
import { guess, look } from './motion.mjs';

export const HINTS = { weight: 0.8, floor: 0.05, around: 0.07 };
/** R: from plan() of decode.mjs; gets r.extra[token], the extra cost of making that turn just before reading r. */
export function addHints(R, net, { pictures, times }, seen, o = HINTS) {
  const holds = holdsOf(asHeld([], seen)), said = TOKENS.map(() => []); let h = 0;
  const frames = times.map(t => { while (h + 1 < holds.length && holds[h + 1].t <= t) h++; return { t, p: guess(net, look({ pictures, times }, t)), hold: holds[h].hold }; });
  R.forEach((r, i) => {
    const from = (i ? R[i - 1].t : 0) - o.around, to = r.t + o.around, near = frames.filter(f => f.t >= from && f.t <= to);
    r.extra = TOKENS.map((turns, k) => {
      let most = 0;
      for (const { p, hold } of near) { const names = said[k][hold] ??= sayings(turns, hold); most = Math.max(most, names.reduce((s, n) => s + (p[n] || 0), 0)); }
      return near.length ? -o.weight * Math.log(Math.min(1, most + o.floor)) : 0;
    });
  });
  return R;
}
