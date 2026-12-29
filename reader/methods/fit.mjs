// "3D fit": learn the cube's size and colours from the two ends of the video, fit a 3D cube to every frame, then follow
// many possible cubes from both ends at once. CUBE_READER_WORKERS sets how many processes to use (default 7).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { script } from '../script.mjs';

export default async function run({ frames, work, start, stage }) {
  const dirs = { work, frames }, solve = path.join(work, 'solve.json'), out = path.join(work, 'turns.json');
  writeFileSync(solve, JSON.stringify({ startState: start }));
  stage('Learning the size and colours'); await script('fit/calibrate.mjs', dirs, solve);
  stage('Finding the cube'); await script('fit.mjs', dirs);
  stage('Steadying the fit'); await script('smooth.mjs', dirs);
  stage('Working out the turns'); await script('fit/turns.mjs', dirs, solve, out);
  return JSON.parse(readFileSync(out));
}
