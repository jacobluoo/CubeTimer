// "Trained model": two pretrained networks (cubevision, Apache-2.0) read the faces in every frame, then a search from
// the scramble and one from the solved cube find the turns that explain what was read.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { script } from '../script.mjs';
import { checkModels } from '../model/nn.mjs';
import { modelFile } from '../learn/store.mjs';
import { SIZES } from '../model/looker.mjs';

export default async function run({ frames, work, start, stage }) {
  checkModels();
  const raw = path.join(work, 'raw.f32'), pictures = path.join(work, 'pictures.u8');
  stage('Reading the stickers with the trained model'); await script('model/look.mjs', { work, frames }, `out=${raw}`, `thumbs=${pictures}`, `sizes=${SIZES}`, 'threads=4');
  stage('Working out the turns'); return workOut({ work, frames, start, raw, pictures, variants: SIZES.length });
}

/** The turns, from what look.mjs or the live reader wrote. frames: the folder with times.json. */
export async function workOut({ work, frames, start, raw, pictures, variants }) {
  const solve = path.join(work, 'solve.json'), out = path.join(work, 'turns.json');
  writeFileSync(solve, JSON.stringify({ startState: Array.from(start) }));
  await script('model/search.mjs', { work, frames }, solve, `raw=${raw}`, `variants=${variants}`, `out=${out}`, `pictures=${pictures}`, ...(existsSync(modelFile()) ? [`learned=${modelFile()}`] : []));
  const r = JSON.parse(readFileSync(out)), t0 = JSON.parse(readFileSync(path.join(frames, 'times.json')));
  const { seen, learned } = r;
  return r.joined ? { joined: true, seen, learned, moves: r.moves, start: r.moves.filter(m => m.t <= r.meet), end: r.moves.filter(m => m.t > r.meet), startTo: r.meet, endFrom: r.meet }
    : { joined: false, seen, learned, moves: r.moves, start: r.start, end: r.end, startTo: r.startTo ?? t0[0], endFrom: r.endFrom ?? t0.at(-1) };
}
