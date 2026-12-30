// Suggests shorter pairs, and one algorithm for OLL and PLL. The cross is in cross.js.
import { FACE_MOVES, MOVES, STICKERS, apply, applyAll, isSolved, parse, solved } from './cube.js';
import { COSTS, isRotation } from './held.js';
import { OLLS } from './olls.js';
import { PLLS, crossDown, ollCase, topSolved } from './steps.js';

const count = moves => moves.filter(m => !isRotation(m)).length;
const made = step => step.turns.filter(m => !m.unseen).map(m => m.move);
/** The state before a step from steps.js. */
export const stateBefore = (start, list, step) => list.slice(0, list.indexOf(step)).flatMap(s => s.turns).reduce((s, { move }) => apply(s, move), start);
const AUF = [[], ['U'], ['U2'], ["U'"]];

// ---------- pairs, with the cross on the bottom ----------
const at = pos => STICKERS.map((_, i) => i).filter(i => STICKERS[i].pos.join() === pos.join());
/** The four slots: front right, front left, back left, back right. corner, edge: the stickers of each. */
const SLOTS = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, z]) => ({ corner: at([x, -1, z]), edge: at([x, 0, z]) }));
const CROSS = [[0, -1, 1], [1, -1, 0], [0, -1, -1], [-1, -1, 0]].flatMap(at);
const TO = Object.fromEntries(FACE_MOVES.map(m => { const to = []; MOVES[m].perm.forEach((was, now) => { to[was] = now; }); return [m, to]; }));
const amount = m => (m.endsWith('2') ? 2 : m.endsWith("'") ? 3 : 1), turn = (face, n) => face + ['', '', '2', "'"][n % 4];
const effort = m => 10 * (COSTS.plain[m[0]] + (m.endsWith('2') ? 0.3 : 0));

/**
 * What people insert pairs with: three or four turns that leave the cross and all but one slot alone, such as R U R'
 * and R' F R F'. Found by trying all of them. to: where each sticker goes; slot: the one that is changed.
 */
let inserts;
function findInserts() {
  if (inserts) return inserts;
  inserts = [];
  const turns = FACE_MOVES.filter(m => m[0] !== 'D'), start = STICKERS.map((_, i) => i);
  (function go(moves, to) {
    if (moves.length > 2 && moves.at(-1)[0] !== 'U' && CROSS.every(i => to[i] === i)) {
      const changed = SLOTS.map((s, k) => k).filter(k => [...SLOTS[k].corner, ...SLOTS[k].edge].some(i => to[i] !== i));
      if (changed.length === 1) inserts.push({ moves, to, slot: changed[0] });
    }
    if (moves.length === 4) return;
    for (const m of turns) {
      const last = moves.at(-1); if (last ? MOVES[last].axis === MOVES[m].axis : m[0] === 'U') continue;
      go([...moves, m], to.map(i => TO[m][i]));
    }
  })([], start);
  for (const m of ['U', 'U2', "U'"]) inserts.push({ moves: [m], to: TO[m], slot: -1 });
  return inserts;
}

/** The shortest way to solve one pair with these inserts, easiest first among equals. free: the slots that may be changed. */
function insertPair(corner, edge, slot, free) {
  const list = findInserts().filter(n => n.slot < 0 || free.includes(n.slot)), goal = [SLOTS[slot].corner[0], SLOTS[slot].edge[0]];
  const buckets = [[{ corner, edge, last: '', from: null, by: null }]], done = new Set();
  for (let cost = 0; cost < buckets.length; cost++) for (const node of buckets[cost] || []) {
    const key = `${node.corner} ${node.edge} ${node.last}`; if (done.has(key)) continue; done.add(key);
    if (node.corner === goal[0] && node.edge === goal[1]) {
      const parts = []; for (let n = node; n.from; n = n.from) parts.unshift(n.by);
      return { cost, moves: parts.flat().reduce((out, m) => (out.length && out.at(-1)[0] === m[0] ? [...out.slice(0, -1), turn(m[0], amount(out.at(-1)) + amount(m))] : [...out, m]), []) };
    }
    for (const { moves, to } of list) {
      const same = node.last && node.last[0] === moves[0][0], joined = same && (amount(node.last) + amount(moves[0])) % 4;
      if (same && (!joined || moves.length === 1)) continue; // the same as another insert
      let next = cost; for (const m of moves) next += 1000 + effort(m); // turns count first, then how easy they are
      if (same) next += effort(turn(moves[0][0], joined)) - 1000 - effort(node.last) - effort(moves[0]);
      (buckets[Math.round(next)] ??= []).push({ corner: to[node.corner], edge: to[node.edge], last: moves.at(-1), from: node, by: moves });
    }
  }
  return null;
}

const right = (s, list) => list.every(i => s[i] === s[Math.floor(i / 9) * 9 + 4]);
const TURNED = [[[], 0], [['y'], 10], [["y'"], 10], [['y2'], 15]];
/** Every pair not solved yet, with the shortest way to solve it: [{ colours, spin, moves, cost }]. The cross must be on the bottom. */
export function pairWays(state) {
  const best = new Map();
  for (const [spin, extra] of TURNED) {
    const s = applyAll(state, spin), free = [0, 1, 2, 3].filter(k => !right(s, [...SLOTS[k].corner, ...SLOTS[k].edge]));
    for (const slot of free) {
      // Where the pieces of this slot are now: the sticker that belongs at the first sticker of the slot's corner and edge.
      const find = home => { const want = home.map(i => s[Math.floor(i / 9) * 9 + 4]); return STICKERS.findIndex((p, i) => s[i] === want[0] && (piece => piece.length === want.length && want.every(c => piece.some(j => s[j] === c)))(at(p.pos))); };
      const way = insertPair(find(SLOTS[slot].corner), find(SLOTS[slot].edge), slot, free); if (!way) continue;
      const colours = SLOTS[slot].edge.map(i => s[Math.floor(i / 9) * 9 + 4]).sort(), key = colours.join();
      if (!best.has(key) || way.cost + extra < best.get(key).cost) best.set(key, { colours, spin, moves: way.moves, cost: way.cost + extra });
    }
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost);
}
const spinDown = (state, colour) => ['', 'x', "x'", 'x2', 'z', "z'"].find(m => (m ? apply(state, m) : state)[31] === colour);
const down = (state, colour) => { const m = spinDown(state, colour); return { spin: m ? [m] : [], state: m ? apply(state, m) : state }; };

/** The two side colours of each pair that a step solved. */
export function pairsSolved(before, step) {
  const open = s => pairsLeft(crossDown(s, step.colour)), after = new Set(open(step.turns.reduce((s, { move }) => apply(s, move), before)).map(String));
  return open(before).filter(p => !after.has(String(p)));
}
const pairsLeft = s => SLOTS.filter(k => !right(s, [...k.corner, ...k.edge])).map(k => k.edge.map(i => s[Math.floor(i / 9) * 9 + 4]).sort());

/**
 * A better way for a pair step, or null. Your own pair if that could be shorter; another pair if that saves at least two
 * turns more. Returns { kind: 'pair' | 'other pair', colours, spin, state, moves, used }.
 */
export function pairHint(before, step) {
  const own = pairsSolved(before, step), used = count(made(step)); if (own.length !== 1 || !used) return null;
  const { spin, state } = down(before, step.colour), ways = pairWays(state), mine = ways.find(w => String(w.colours) === String(own[0]));
  const limit = Math.min(used, mine?.moves.length ?? used), other = ways.find(w => w !== mine && w.moves.length <= limit - 2);
  const way = other || (mine?.moves.length < used ? mine : null); if (!way) return null;
  return { kind: other ? 'other pair' : 'pair', colours: way.colours, spin: [...spin, ...way.spin], state: applyAll(state, way.spin), moves: way.moves, used };
}

// ---------- last layer ----------
/** One algorithm in place of a phase's steps: when several were used, or when it saves at least two turns. */
function lastLayer(before, own, find) {
  const real = own.filter(s => s.turns.some(m => !isRotation(m.move))), used = count(own.flatMap(made)); if (!real.length) return null;
  const { spin, state } = down(before, own[0].colour), found = find(state); if (!found) return null;
  if (real.length < 2 && used - count(found.moves) < 2) return null;
  return { kind: real.length > 1 ? 'one' : 'shorter', algorithms: real.length, spin, state, used, ...found };
}
export const ollHint = (before, own) => lastLayer(before, own, state => {
  const number = ollCase(state), text = OLLS[number]; if (!text) return null;
  const pre = AUF.find(p => topSolved(applyAll(state, [...p, ...parse(text)]))); return pre && { name: `OLL ${number}`, moves: [...pre, ...parse(text)] };
});
export const pllHint = (before, own) => own.some(s => s.name === 'Skipped') ? null : lastLayer(before, own, state => {
  const ways = [];
  for (const [name, text] of Object.entries(PLLS)) for (const pre of AUF) for (const post of AUF) {
    const moves = [...pre, ...parse(text), ...post]; if (isSolved(applyAll(state, moves))) ways.push({ name, moves });
  }
  return ways.sort((a, b) => count(a.moves) - count(b.moves))[0] || null;
});
