// "Trained model": two pretrained networks (cubevision, Apache-2.0) read the faces in every frame, then a search from
// the scramble and one from the solved cube find the turns that explain what was read.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { script } from '../script.mjs';
import { checkModels } from '../model/nn.mjs';
import { modelFile } from '../learn/store.mjs';

const SIZES = '1.5,1.3,1.75'; // each frame is read three times, cropped at these multiples of the cube's box

export default async function run({ frames, work, start, stage }) {
  checkModels();
  const dirs = { work, frames }, solve = path.join(work, 'solve.json'), raw = path.join(work, 'raw.f32'), pictures = path.join(work, 'pictures.u8'), out = path.join(work, 'turns.json');
  writeFileSync(solve, JSON.stringify({ startState: Array.from(start) }));
  stage('Reading the stickers with the trained model'); await script('model/look.mjs', dirs, `out=${raw}`, `thumbs=${pictures}`, `sizes=${SIZES}`, 'threads=4');
  stage('Working out the turns'); await script('model/search.mjs', dirs, solve, `raw=${raw}`, `variants=${SIZES.split(',').length}`, `out=${out}`, `pictures=${pictures}`, ...(existsSync(modelFile()) ? [`learned=${modelFile()}`] : []));
  const r = JSON.parse(readFileSync(out)), t0 = JSON.parse(readFileSync(path.join(frames, 'times.json')));
  const { seen, learned } = r;
  return r.joined ? { joined: true, seen, learned, moves: r.moves, start: r.moves.filter(m => m.t <= r.meet), end: r.moves.filter(m => m.t > r.meet), startTo: r.meet, endFrom: r.meet }
    : { joined: false, seen, learned, moves: r.moves, start: r.start, end: r.end, startTo: r.startTo ?? t0[0], endFrom: r.endFrom ?? t0.at(-1) };
}
