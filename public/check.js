// Compares what the camera sees with the expected scramble, and explains any difference.
import { STICKERS, FACE_MOVES, applyAll, solved } from './cube.js';
import { COLOUR_NAMES, ROTATIONS, mismatches } from './vision.js';

/** Turns a seen grid to its best-fitting rotation. */
export function align(state, face, grid) {
  let best;
  for (const rot of ROTATIONS) {
    const turned = Array(9);
    rot.forEach((to, i) => { turned[to] = grid[i]; });
    const wrong = [];
    for (let i = 0; i < 9; i++) if (turned[i] !== state[face * 9 + i]) wrong.push(i);
    if (!best || wrong.length < best.wrong.length) best = { face, seen: turned, want: [...state.slice(face * 9, face * 9 + 9)], wrong };
  }
  return best;
}

// ---------- is this a real cube? ----------
const byPos = new Map();
STICKERS.forEach((s, i) => { const k = s.pos.join(); byPos.set(k, [...(byPos.get(k) || []), i]); });
const det = ([a, b, c]) => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
const colourOf = i => Math.floor(i / 9), rank = c => (c % 3 === 0 ? 0 : c % 3 === 2 ? 1 : 2); // U/D, then F/B, then R/L
const pieces = n => [...byPos.values()].filter(p => p.length === n).map(p => {
  p = [...p].sort((a, b) => rank(colourOf(a)) - rank(colourOf(b)));
  if (n === 3 && det(p.map(i => STICKERS[i].n)) < 0) p = [p[0], p[2], p[1]]; // consistent handedness
  return p;
});
const CORNERS = pieces(3), EDGES = pieces(2);
const ids = list => new Map(list.map((p, i) => [p.map(colourOf).join(''), i]));
const cornerId = ids(CORNERS), edgeId = ids(EDGES);

function readPieces(s, slots, idOf) { // -> { odd, twist } or null if a piece is impossible or repeated
  const at = [];
  let twist = 0;
  for (const p of slots) {
    const c = p.map(i => s[i]);
    let t = 0;
    while (t < c.length && !idOf.has([...c.slice(t), ...c.slice(0, t)].join(''))) t++;
    if (t === c.length) return null;
    const id = idOf.get([...c.slice(t), ...c.slice(0, t)].join(''));
    if (at.includes(id)) return null;
    at.push(id); twist += t;
  }
  let odd = 0;
  for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) if (at[j] > at[i]) odd ^= 1;
  return { odd, twist };
}
export function isLegal(s) {
  const c = readPieces(s, CORNERS, cornerId), e = c && readPieces(s, EDGES, edgeId);
  return !!e && c.twist % 3 === 0 && e.twist % 2 === 0 && c.odd === e.odd;
}
/** All real cubes that six face readings (each in unknown rotation) could belong to. */
export function assemble(grids) {
  const out = new Map(), s = new Uint8Array(54);
  const turn = (f, r) => ROTATIONS[r].forEach((to, i) => { s[f * 9 + to] = grids[f][i]; });
  for (let k = 0; k < 4096; k++) {
    for (let f = 0; f < 6; f++) turn(f, (k >> (2 * f)) & 3);
    if (isLegal(s)) out.set(s.join(''), s.slice());
  }
  return [...out.values()];
}

// ---------- what went wrong? ----------
function mistakes(scramble) { // likely slips: [description, resulting state]
  const out = [];
  scramble.forEach((m, i) => {
    const before = scramble.slice(0, i), after = scramble.slice(i + 1), n = `turn ${i + 1} (${m})`;
    out.push([`${n} looks skipped`, [...before, ...after]]);
    for (const alt of FACE_MOVES) if (alt !== m) out.push([`${n} looks like it was done as ${alt}`, [...before, alt, ...after]]);
    out.push([`${n} looks like it was done twice`, [...scramble.slice(0, i + 1), ...scramble.slice(i)]]);
    if (i) out.push([`it looks like you stopped after turn ${i}`, before]);
  });
  return out.map(([text, moves]) => [text, applyAll(solved(), moves)]);
}
function otherGrips(scramble) { // same turns with the cube held differently at the start
  const out = [], seen = new Set(), spins = ['', 'y', 'y2', "y'"];
  for (const tilt of ['', 'x', 'x2', "x'", 'z', "z'"]) for (const spin of spins) {
    const s = applyAll(solved(), [tilt, spin].filter(Boolean)), top = s[4], front = s[22];
    if ((top === 0 && front === 2) || seen.has(`${top}${front}`)) continue;
    seen.add(`${top}${front}`);
    out.push([`it looks like you started with ${COLOUR_NAMES[top]} on top and ${COLOUR_NAMES[front]} in front`, applyAll(s, scramble)]);
  }
  return out;
}
const MIRROR = [2, 1, 0, 5, 4, 3, 8, 7, 6];

function matches(s, gs, allow) { // compared by centre colour, so whole-cube rotations do not matter
  let n = 0;
  for (let f = 0; f < 6 && n <= allow; f++) {
    const c = s[f * 9 + 4], padded = new Uint8Array(54);
    padded.set(s.slice(f * 9, f * 9 + 9), c * 9); n += mismatches(padded, c, gs[c]);
  }
  return n <= allow;
}
const permutations = a => (a.length < 2 ? [a] : a.flatMap((x, i) => permutations(a.toSpliced(i, 1)).map(p => [x, ...p])));
const rename = (grids, p) => { const out = []; grids.forEach((g, i) => { out[p[i]] = g.map(c => p[c]); }); return out; };
/** grids: six readings indexed by centre colour. */
export function diagnose(scramble, grids) {
  const target = applyAll(solved(), scramble);
  if (matches(target, grids, 3)) return { kind: 'ok' };
  if (matches(target, grids.map(g => MIRROR.map(i => g[i])), 3)) return { kind: 'mirrored', text: 'the camera picture is mirrored' };
  for (const [text, s] of [...otherGrips(scramble), ...mistakes(scramble)]) if (matches(s, grids, 2)) return { kind: 'mistake', text };
  const real = assemble(grids);
  if (real.length) return { kind: 'different', text: 'the colours were read fine, but this is a different scramble. Was the cube solved before you began, with white on top and green in front?', state: real.length === 1 ? real[0] : null };
  const counts = Array(6).fill(0);
  grids.flat().forEach(c => counts[c]++);
  const many = counts.map((n, i) => [n, i]).filter(([n]) => n > 9), few = counts.map((n, i) => [n, i]).filter(([n]) => n < 9);
  const list = a => a.map(([n, i]) => `${n} ${COLOUR_NAMES[i]}`).join(', ');
  return { kind: 'misread', text: 'the camera is misreading colours' + (many.length ? `: it counted ${list(many)} but only ${list(few)} (there should be 9 of each)` : '') + '. Press "Scan cube" to learn them again, or add light' };
}

/** Only believes a reading once it repeats, so one blurry frame cannot flip a result. */
export class ScrambleCheck {
  constructor(scramble) { this.scramble = scramble; this.state = applyAll(solved(), scramble); this.reset(); }
  reset() { this.faces = Array(6).fill(null); this.runs = Array(6).fill(null); this.latest = null; this.result = null; }
  /** Returns true if anything to display changed. */
  add(face, grid) {
    const a = align(this.state, face, grid), id = a.seen.join(''), run = this.runs[face];
    const count = run?.id === id ? run.count + 1 : 1;
    this.runs[face] = { id, count };
    if (count !== (a.wrong.length ? 5 : 2)) return false;
    const old = this.faces[face];
    // A face that now reads differently means the cube was turned: older mismatches are out of date.
    if (old && old.seen.join('') !== id) this.faces.forEach((f, i) => { if (f?.wrong.length && i !== face) { this.faces[i] = null; this.runs[i] = null; } });
    this.faces[face] = this.latest = a;
    this.result = this.faces.every(Boolean) ? diagnose(this.scramble, this.faces.map(f => f.seen)) : null;
    return true;
  }
  /** Loads a complete scan. If faces were shown in another order, works out the right names. */
  load(grids) {
    let names = [0, 1, 2, 3, 4, 5], result = diagnose(this.scramble, grids);
    if (result.kind !== 'ok') for (const p of permutations(names)) {
      const renamed = rename(grids, p);
      if (matches(this.state, renamed, 3)) { names = p; grids = renamed; result = { kind: 'ok' }; break; }
    }
    this.faces = grids.map((g, f) => align(this.state, f, g)); this.latest = null; this.result = result;
    return names; // names[i] = true colour of the i-th face scanned
  }
  get seen() { return this.faces.filter(Boolean).length; }
  get ok() { return this.result?.kind === 'ok'; }
}
