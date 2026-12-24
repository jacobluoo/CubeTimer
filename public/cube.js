// Cube model. A state is 54 values (0-5 = U R F D L B) in Kociemba facelet order.
// Everything is derived from sticker geometry: x right, y up, z towards the viewer.
export const FACES = 'URFDLB';
export const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

const place = [
  (r, c) => [c, 1, r], (r, c) => [1, -r, -c], (r, c) => [c, -r, 1],
  (r, c) => [c, -1, -r], (r, c) => [-1, -r, c], (r, c) => [-c, -r, -1],
];
export const STICKERS = [];
for (let f = 0; f < 6; f++)
  for (let r = -1; r <= 1; r++)
    for (let c = -1; c <= 1; c++) STICKERS.push({ pos: place[f](r, c), n: NORMALS[f] });

// Rotate a vector by `a` radians about axis 0/1/2 (right-hand rule).
export function rotate(v, axis, a) {
  const i = (axis + 1) % 3, j = (axis + 2) % 3, c = Math.cos(a), s = Math.sin(a), o = [...v];
  o[i] = c * v[i] - s * v[j];
  o[j] = s * v[i] + c * v[j];
  return o;
}

// name: [axis, layers turned, direction of a clockwise turn]
const BASE = {
  U: [1, [1], -1], D: [1, [-1], 1], R: [0, [1], -1], L: [0, [-1], 1], F: [2, [1], -1], B: [2, [-1], 1],
  M: [0, [0], 1], E: [1, [0], 1], S: [2, [0], -1],
  x: [0, [-1, 0, 1], -1], y: [1, [-1, 0, 1], -1], z: [2, [-1, 0, 1], -1],
};
for (const f of FACES) BASE[f + 'w'] = [BASE[f][0], [0, BASE[f][1][0]], BASE[f][2]];

const key = (p, n) => p.map(Math.round).join() + '|' + n.map(Math.round).join();
const indexOf = new Map(STICKERS.map((s, i) => [key(s.pos, s.n), i]));

export const MOVES = {}; // name -> { axis, layers, angle, perm }  with next[i] = prev[perm[i]]
for (const [name, [axis, layers, dir]] of Object.entries(BASE))
  for (const [suffix, turns] of [['', 1], ['2', 2], ["'", -1]]) {
    const angle = dir * turns * Math.PI / 2, perm = new Uint8Array(54);
    STICKERS.forEach((s, i) => {
      const to = layers.includes(s.pos[axis])
        ? indexOf.get(key(rotate(s.pos, axis, angle), rotate(s.n, axis, angle))) : i;
      perm[to] = i;
    });
    MOVES[name + suffix] = { axis, layers, angle, perm };
  }
export const FACE_MOVES = [...FACES].flatMap(f => [f, f + '2', f + "'"]);

export const solved = () => Uint8Array.from({ length: 54 }, (_, i) => Math.floor(i / 9));
export function apply(state, move) {
  const { perm } = MOVES[move], out = new Uint8Array(54);
  for (let i = 0; i < 54; i++) out[i] = state[perm[i]];
  return out;
}
export const applyAll = (state, moves) => moves.reduce(apply, state);
export function isSolved(s) { // in any whole-cube orientation
  for (let i = 0; i < 54; i++) if (s[i] !== s[i - (i % 9)]) return false;
  return true;
}

export function parse(text) {
  return text.replace(/[’`]/g, "'").split(/[\s()]+/).filter(Boolean).map(t => {
    let m = t.replace("2'", '2');
    if (/^[urfdlb]/.test(m)) m = m[0].toUpperCase() + 'w' + m.slice(1);
    if (!Object.hasOwn(MOVES, m)) throw new Error(`Unknown move "${t}"`);
    return m;
  });
}

export function scramble(length = 25, random = Math.random) {
  const out = [];
  while (out.length < length) {
    const m = FACE_MOVES[Math.floor(random() * 18)], a = MOVES[m].axis;
    const p = out.at(-1), q = out.at(-2);
    if (p && p[0] === m[0]) continue;
    if (p && q && MOVES[p].axis === a && MOVES[q].axis === a) continue;
    out.push(m);
  }
  return out;
}

// CFOP milestones, for whichever cross colour completes F2L first.
const groups = NORMALS.map(n => {
  const dot = i => STICKERS[i].pos.reduce((t, v, k) => t + v * n[k], 0);
  const all = [...Array(54).keys()];
  const edge = i => STICKERS[i].pos.filter(v => v === 0).length === 1;
  return {
    cross: all.filter(i => dot(i) === 1 && edge(i)),
    f2l: all.filter(i => dot(i) >= 0),
    top: all.filter(i => STICKERS[i].n.every((v, k) => v === -n[k])),
  };
});
const matches = (s, idx) => idx.every(i => s[i] === s[Math.floor(i / 9) * 9 + 4]);
export function stages(start, moves) {
  const states = [start];
  for (const m of moves) states.push(apply(states.at(-1), m));
  if (!isSolved(states.at(-1))) return null;
  // Track the cross by its centre colour so rotations do not matter.
  const at = (part, colour) => states.findIndex(s => {
    const f = [0, 1, 2, 3, 4, 5].find(f => s[f * 9 + 4] === colour);
    return matches(s, groups[f][part]) && (part !== 'f2l' || matches(s, groups[f].cross));
  });
  const colour = [0, 1, 2, 3, 4, 5].reduce((b, c) => (at('f2l', c) < at('f2l', b) ? c : b), 0);
  const cross = at('cross', colour), f2l = at('f2l', colour);
  const oll = states.findIndex((s, i) => i >= f2l && matches(s, groups[[0, 1, 2, 3, 4, 5].find(f => s[f * 9 + 4] === colour)].top));
  return [['Cross', 0, cross], ['F2L', cross, f2l], ['OLL', f2l, oll], ['PLL', oll, moves.length]];
}

/** Same turns up to the order of opposite faces (R L = L R), which no camera order can settle. */
export function canonical(moves) {
  const out = [...moves];
  for (let i = 1; i < out.length; i++)
    for (let j = i; j && MOVES[out[j]].axis === MOVES[out[j - 1]].axis && out[j] < out[j - 1]; j--) [out[j], out[j - 1]] = [out[j - 1], out[j]];
  return out.join(' ');
}
