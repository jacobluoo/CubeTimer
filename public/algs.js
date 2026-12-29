// Algorithms to practise on the Learn tab. test/learn.test.js checks that each one does what its group says.
import { applyAll, isSolved, parse, solved } from './cube.js';

const LIST = {
  'Triggers': { 'Right trigger': "R U R' U'", 'Left trigger': "L' U' L U", 'Sledgehammer': "R' F R F'", 'Hedgeslammer': "F R' F' R", 'Down trigger': "R' D' R D" },
  'Last layer: turn the pieces': {
    'Line': "F R U R' U' F'", 'L shape': "Fw R U R' U' Fw'", 'Sune': "R U R' U R U2 R'", 'Antisune': "R U2 R' U' R U' R'",
    'H shape': "R U R' U R U' R' U R U2 R'", 'Pi shape': "R U2 R2 U' R2 U' R2 U2 R", 'Headlights': "R2 D R' U2 R D' R' U2 R'", 'T shape': "Rw U R' U' Rw' F R F'", 'Bowtie': "F' Rw U R' U' Rw' F R",
  },
  'Last layer: move the pieces': {
    'T perm': "R U R' U' R' F R2 U' R' U' R U R' F'", 'J perm (a)': "R' U L' U2 R U' R' U2 R L", 'J perm (b)': "R U R' F' R U R' U' R' F R2 U' R'", 'Y perm': "F R U' R' U' R U R' F' R U R' U' R' F R F'",
    'U perm (a)': "M2 U M U2 M' U M2", 'U perm (b)': "M2 U' M U2 M' U' M2", 'U perm (a), R and U': "R U' R U R U R U' R' U' R2",
    'H perm': "M2 U M2 U2 M2 U M2", 'Z perm': "M' U M2 U M2 U M' U2 M2", 'A perm (a)': "x R' U R' D2 R U' R' D2 R2 x'", 'A perm (b)': "x R2 D2 R U R' D2 R U' R x'",
  },
};
const cycle = moves => { let s = solved(), n = 0; do { s = applyAll(s, moves); n++; } while (!isSolved(s)); return n; };
/** times: how often to do it in a row, from a solved cube, to have a solved cube again. */
export const ALGS = Object.entries(LIST).flatMap(([group, list]) => Object.entries(list).map(([name, text]) => {
  const moves = parse(text); return { id: name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, ''), group, name, text, moves, times: cycle(moves) };
}));
