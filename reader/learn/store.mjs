// What the Learn tab recorded, kept in learned/ (not in git): for each take the small pictures, what the trained model
// read, and the turns that were really made. The video itself is not kept.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = () => process.env.CUBE_LEARNED || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'learned');
const takes = () => path.join(DIR(), 'takes'), read = f => JSON.parse(readFileSync(f)), valid = id => /^\d+$/.test(id);
export const modelFile = () => path.join(DIR(), 'model.json');
export const list = () => (existsSync(takes()) ? readdirSync(takes()).filter(valid).sort().map(id => ({ id, ...read(path.join(takes(), id, 'take.json')) })) : []);
export const model = () => (existsSync(modelFile()) ? read(modelFile()) : null);
export function saveModel(m) { mkdirSync(DIR(), { recursive: true }); writeFileSync(modelFile() + '.new', JSON.stringify(m)); renameSync(modelFile() + '.new', modelFile()); }
export function add(id, take, { raw, pictures, times }) {
  const to = path.join(takes(), String(id)), tmp = to + '-new'; mkdirSync(tmp, { recursive: true });
  writeFileSync(path.join(tmp, 'raw.f32'), raw); writeFileSync(path.join(tmp, 'pictures.u8'), pictures); writeFileSync(path.join(tmp, 'times.json'), JSON.stringify(times)); writeFileSync(path.join(tmp, 'take.json'), JSON.stringify(take));
  renameSync(tmp, to);
}
export function load(id) {
  const d = path.join(takes(), id), b = readFileSync(path.join(d, 'raw.f32'));
  return { id, ...read(path.join(d, 'take.json')), raw: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), pictures: readFileSync(path.join(d, 'pictures.u8')), times: read(path.join(d, 'times.json')) };
}
export function remove(id) { if (!valid(id)) throw new Error('no such recording'); rmSync(path.join(takes(), id), { recursive: true, force: true }); }
/** For the page: the recordings and how well the learning went, without the numbers of the network. */
export function summary() { const m = model(); return { takes: list().map(({ id, alg, marked, turns }) => ({ id, alg, marked, turns: turns.length })), model: m && { stats: m.stats, use: m.use } }; }
