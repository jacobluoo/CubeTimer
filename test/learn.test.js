// The Learn tab: the algorithm list, finding the turns in a recording, and only using what was learned if it helps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ALGS } from '../public/algs.js';
import { STICKERS, applyAll, isSolved, solved } from '../public/cube.js';
import { HOLDS, isRotation } from '../public/held.js';
import { check, mark, plainTurns, states } from '../reader/learn/known.mjs';
import { chance, mirrored } from '../reader/learn/motion.mjs';
import { readings } from '../reader/model/readings.mjs';

const REC = 3 * 394 + 1, find = id => ALGS.find(a => a.id === id), all = a => Array.from({ length: a.times }, () => a.moves).flat();
const shape = [...new Set(ALGS.flatMap(a => a.moves))];
/** A made-up recording. telling: the pictures move in a way that depends on the turn; otherwise they are noise. */
function film(alg, { seed = 1, hold = 0, telling = true, step = 0.3 } = {}) {
  const r = chance(seed), moves = all(alg), S = states(moves, hold), at = moves.map((_, i) => 0.6 + i * step), times = [], rows = [], pictures = [];
  for (let t = 0; t < 0.6 + moves.length * step + 0.5; t += 1 / 15) {
    const n = at.filter(x => x <= t).length, s = S[n], row = new Float32Array(REC), i = at.findIndex(x => Math.abs(x - t) < 0.1), kind = i < 0 ? -1 : shape.indexOf(moves[i]);
    for (let v = 0; v < 3; v++) {
      for (const f of [0, 1, 2]) { row[v * 394 + f] = 0.95; for (let c = 0; c < 9; c++) { const seen = r() < 0.15 ? Math.floor(r() * 6) : s[f * 9 + c]; for (let k = 0; k < 6; k++) row[v * 394 + 6 + (f * 9 + c) * 7 + k] = k === seen ? 0.75 : 0.05; } }
      row.set([-1, 0, 0, 0, 0.866, 0.5, 0, 0.5, -0.866], v * 394 + 385);
    }
    row[REC - 1] = 0.1; rows.push(row); times.push(t);
    const p = new Uint8Array(576).map(() => 110 + r() * 20); if (telling && kind >= 0) for (let q = kind * 11; q < kind * 11 + 48; q++) p[q % 576] = 240; pictures.push(p);
  }
  const raw = new Float32Array(rows.length * REC); rows.forEach((x, i) => raw.set(x, i * REC));
  return { raw, times, at, moves, pictures: Buffer.concat(pictures) };
}

test('every algorithm brings the cube back to solved, and last-layer ones keep the rest solved', () => {
  assert.equal(new Set(ALGS.map(a => a.id)).size, ALGS.length);
  for (const a of ALGS) {
    assert.ok(isSolved(applyAll(solved(), all(a))), a.name);
    const s = applyAll(solved(), a.moves); if (a.group === 'Triggers') continue;
    assert.ok(STICKERS.every((p, i) => p.pos[1] > 0 || s[i] === Math.floor(i / 9)), a.name);
    if (a.group.endsWith('move the pieces')) assert.ok(s.slice(0, 9).every(c => c === 0), a.name);
  }
});

test('finds when each turn was made, in any hold, and names a different algorithm', () => {
  for (const [id, hold] of [['t-perm', 0], ['h-perm', 7], ['l-shape', 13]]) {
    const f = film(find(id), { hold }), c = check(readings(f.raw, f.times, 3), find(id), ALGS);
    assert.equal(c.other, null, id); assert.ok(c.gain > 1.4, id);
    f.moves.forEach((m, i) => { if (!isRotation(m)) assert.ok(Math.abs(c.times[i] - f.at[i]) < 0.25, `${id} ${m} at ${c.times[i]}, really ${f.at[i]}`); });
  }
  const f = film(find('sune')), c = check(readings(f.raw, f.times, 3), find('t-perm'), ALGS);
  assert.ok(c.other === 'sune' || c.gain < 1.4);
});

test('names, marks and mirrors turns', () => {
  assert.deepEqual(plainTurns(['M2', 'U']), ['R2', 'L2', 'D']); assert.deepEqual(plainTurns(['Rw', 'U']), ['L', 'F']);
  const h = HOLDS.findIndex(x => x.how.join(' ') === 'x2'); assert.deepEqual(plainTurns(['U'], h), ['D']);
  assert.deepEqual(mark(['R', 'U', 'F', "R'"], ['R', 'U', "R'", "U'"]), { right: 3, of: 4, extra: 1 });
  assert.deepEqual(["R", "U2", "M'", "Rw'", "none"].map(mirrored), ["L'", "U2", "M'", "Lw", "none"]);
});

for (const telling of [true, false]) test(telling ? 'uses what it learned when the pictures tell turns apart' : 'ignores what it learned when the pictures say nothing', async () => {
  process.env.CUBE_LEARNED = mkdtempSync(path.join(tmpdir(), 'cube-learned-'));
  try {
    const { add } = await import('../reader/learn/store.mjs');
    ['h-perm', 'u-perm-a', 'u-perm-b', 't-shape', 'h-perm', 'u-perm-a', 'u-perm-b', 't-shape'].forEach((id, i) => {
      const f = film(find(id), { seed: i + 2, telling }); add(1000 + i, { alg: id, hold: 0, turns: f.moves.map((move, k) => ({ move, t: f.at[k] })) }, f);
    });
    execFileSync(process.execPath, ['reader/learn/train.mjs'], { env: process.env });
    const m = JSON.parse(readFileSync(path.join(process.env.CUBE_LEARNED, 'model.json'))), { exact, of, hard } = m.stats;
    if (telling) { assert.ok(exact / of > 0.5, `${exact} of ${of}`); assert.ok(m.use, JSON.stringify(hard)); }
    else { assert.ok(exact / of < 0.6, `${exact} of ${of}`); assert.equal(m.use, hard.with > hard.without); }
  } finally { rmSync(process.env.CUBE_LEARNED, { recursive: true, force: true }); }
});

test('a recording is read, checked, marked and kept; a wrong one is not', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cube-take-')), at = n => path.join(dir, n), env = { ...process.env, CUBE_READER_DIR: dir, CUBE_READER_FRAMES: dir, CUBE_LEARNED: at('learned') };
  try {
    const f = film(find('h-perm'), { seed: 4, hold: 5 }); writeFileSync(at('frames.rgba'), ''); writeFileSync(at('times.json'), JSON.stringify(f.times)); writeFileSync(at('raw.f32'), new Uint8Array(f.raw.buffer)); writeFileSync(at('pictures.u8'), f.pictures);
    writeFileSync(at('solve.json'), JSON.stringify({ startState: Array.from(solved()) }));
    const node = (...a) => execFileSync(process.execPath, a, { env }), files = [`raw=${at('raw.f32')}`, `pictures=${at('pictures.u8')}`], answer = () => JSON.parse(readFileSync(at('take.json')));
    node('reader/model/search.mjs', at('solve.json'), ...files, 'variants=3', `out=${at('read.json')}`);
    const take = (id, n) => { node('reader/learn/take.mjs', id, ...files, `read=${at('read.json')}`, `out=${at('take.json')}`, `id=${n}`); return answer(); };
    assert.equal(take('sune', 1).kept, false);
    const r = take('h-perm', 2); assert.ok(r.kept, r.why); assert.ok(r.marked.right >= r.marked.of - 1, JSON.stringify(r.marked));
    process.env.CUBE_LEARNED = at('learned'); const { list, remove } = await import('../reader/learn/store.mjs');
    assert.deepEqual(list().map(t => [t.id, t.alg, t.turns.length]), [['2', 'h-perm', 14]]); // not the hold: an H perm looks the same from both sides
    assert.throws(() => remove('../x')); remove('2'); assert.equal(list().length, 0);
  } finally { delete process.env.CUBE_LEARNED; rmSync(dir, { recursive: true, force: true }); }
});
