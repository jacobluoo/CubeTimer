// "Step by step": keep a simulated cube, and in every frame try each turn on it, also part-way through, and keep the
// ones that look most like the picture. Runs from the scramble forwards and from the solved cube backwards.
// See reader/step/: calibrate (colours and size of this video), track (the search), settle (join the two directions).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { script } from '../script.mjs';

export default async function run({ frames, work, start, stage }) {
  const dirs = { work, frames }, solve = path.join(work, 'solve.json');
  writeFileSync(solve, JSON.stringify({ startState: start }));
  stage('Measuring the colours'); await script('step/calibrate.mjs', dirs, solve);
  stage('Following the cube, turn by turn');
  const runs = [['f1', 'seed=1', 'blind=2'], ['f2', 'seed=2', 'blind=12'], ['f3', 'seed=3', 'blind=99'], ['b1', 'seed=1', 'blind=12', 'rev=1']]; // blind: how readily to guess turns that cannot be seen; no single value is best everywhere
  await Promise.all(runs.map(([name, ...set]) => script('step/track.mjs', dirs, solve, 'sec=190', `out=${path.join(work, name + '.json')}`, ...set)));
  stage('Joining both directions');
  const out = path.join(work, 'result.json'), files = runs.map(([name]) => path.join(work, name + '.json')).filter(f => existsSync(f));
  await script('step/settle.mjs', dirs, solve, out, ...files);
  return JSON.parse(readFileSync(out));
}
