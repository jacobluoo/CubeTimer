// node reader/learn/take.mjs <algorithm> raw=.. pictures=.. read=.. out=.. id=..   Checks one recording against the
// algorithm that was asked for, marks what the reader made of it, and keeps it.
import { readFileSync, writeFileSync } from 'node:fs';
import { times } from '../frames.mjs';
import { ALGS } from '../../public/algs.js';
import { canonical } from '../../public/cube.js';
import { tidy } from '../model/decode.mjs';
import { readings } from '../model/readings.mjs';
import { check, mark, onlyTurns, plainTurns } from './known.mjs';
import { add } from './store.mjs';

const [name, ...rest] = process.argv.slice(2), opt = Object.fromEntries(rest.map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])), alg = ALGS.find(a => a.id === name);
const raw = readFileSync(opt.raw), numbers = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), R = readings(numbers, times, 3);
const say = r => writeFileSync(opt.out, JSON.stringify(r)), title = id => ALGS.find(a => a.id === id).name;
if (R.filter(r => r.faces.length).length < 20) say({ kept: false, why: 'The cube was hardly visible.' });
else {
  const c = check(R, alg, ALGS);
  if (c.other) say({ kept: false, why: `This looked more like ${title(c.other)}.` });
  else if (c.gain < 1.4) // on real video the right algorithm gave 2.1 or more, wrong ones 1.3 or less
    say({ kept: false, why: `The turns did not match ${alg.name} done ${alg.times} times from a solved cube.` });
  else {
    const list = ms => canonical(tidy(ms.map((m, i) => (m.move ? m : { move: m, t: i }))).map(m => m.move)).split(' ').filter(Boolean);
    const marked = mark(list(JSON.parse(readFileSync(opt.read)).moves), list(plainTurns(c.moves, c.hold)));
    add(opt.id, { alg: alg.id, hold: c.hold, gain: c.gain, marked, turns: onlyTurns(c.moves, c.times) }, { raw, pictures: readFileSync(opt.pictures), times }); say({ kept: true, marked });
  }
}
