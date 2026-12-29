// Notices, frame by frame, that the cube is solved. A false alarm ends the recording, so it wants the same answer from at
// least two of the three crops and for a few frames. Either sign will do:
// - three neighbouring faces, each all in the colour of its own centre, seen within half a second;
// - three faces at once, each in one colour, all different. This still works when the light makes white look blue.
import { readings } from '../model/readings.mjs';

const HOLD = 0.5, FRAMES = 3, SECONDS = 0.13, VISIBLE = 7, LOOKS = 2;
const colours = face => face.top.filter((c, i) => i !== 4 && c >= 0), oneColour = face => new Set(colours(face)).size === 1, open = face => colours(face).length >= VISIBLE;
const named = face => face.sure && open(face) && oneColour(face) && colours(face)[0] === face.centre;
const impossible = look => [0, 1, 2].some(i => [i, i + 3].every(f => look.some(x => x.centre === f && named(x)))); // opposite faces at once

/** What each crop of one frame shows: [[{ centre, top, sure }]]. sure: the reader itself would trust this face. */
export const views = (record, variants) => Array.from({ length: variants }, (_, v) => {
  const sure = new Set(readings(record, [0], variants, [v])[0].faces.map(f => f.centre));
  return readings(record, [0], variants, [v], { confidence: 0 })[0].faces.map(({ centre, top }) => ({ centre, top, sure: sure.has(centre) }));
});

/** Feed it { t, looks } with looks from views(); returns the time from which the cube was solved, or null. */
export function solvedWatcher() {
  const plain = Array(6).fill(-9); let since = null, last = -9, count = 0;
  return ({ t, looks }) => {
    const enough = test => looks.filter(test).length >= LOOKS;
    for (let f = 0; f < 6; f++) if (enough(l => l.some(x => x.centre === f && named(x)))) plain[f] = t;
    const mixed = enough(l => l.some(x => x.sure && !oneColour(x) && colours(x).length)); if (mixed) { plain.fill(-9); since = null; return null; }
    const three = [0, 1, 2].every(i => t - Math.max(plain[i], plain[i + 3]) < HOLD);
    const uniform = enough(l => l.length >= 3 && !impossible(l) && l.every(x => open(x) && oneColour(x)) && new Set(l.map(x => colours(x)[0])).size === l.length);
    if (since !== null && t - last > HOLD) since = null;
    if (!three && !uniform) return null;
    if (since === null) { since = t; count = 0; }
    last = t; count++;
    return count >= FRAMES && t - since >= SECONDS ? since : null;
  };
}
