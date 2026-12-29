// The Learn tab: one recording of a known algorithm. Not a way to read a solve; read.mjs starts it on its own.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { script } from '../script.mjs';
import { checkModels } from '../model/nn.mjs';
import { modelFile } from '../learn/store.mjs';
import { solved } from '../../public/cube.js';

export default async function run({ frames, work, alg, stage }) {
  checkModels();
  const dirs = { work, frames }, at = n => path.join(work, n), solve = at('solve.json'), files = [`raw=${at('raw.f32')}`, `pictures=${at('pictures.u8')}`];
  writeFileSync(solve, JSON.stringify({ startState: Array.from(solved()) }));
  stage('Looking at the cube'); await script('model/look.mjs', dirs, `out=${at('raw.f32')}`, `thumbs=${at('pictures.u8')}`, 'sizes=1.5,1.3,1.75', 'threads=4');
  stage('Seeing how much the reader gets right');
  try { await script('model/search.mjs', dirs, solve, ...files, 'variants=3', `out=${at('read.json')}`, ...(existsSync(modelFile()) ? [`learned=${modelFile()}`] : [])); } catch (e) { if (/no cube could be read/.test(e.message)) return { kept: false, why: 'The cube was hardly visible.' }; throw e; }
  stage('Finding each turn'); await script('learn/take.mjs', dirs, alg, ...files, `read=${at('read.json')}`, `out=${at('take.json')}`, `id=${Date.now()}`);
  const r = JSON.parse(readFileSync(at('take.json')));
  if (r.kept) { stage('Learning'); await script('learn/train.mjs', dirs); }
  return r;
}
