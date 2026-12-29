// node reader/model/look.mjs out=<file> sizes=1.5,1.3 [threads=4]   Finds the cube in every frame and reads its faces with the networks.
// Writes the records of looker.mjs one after another, and with thumbs=<file> the small pictures.
import { writeFileSync } from 'node:fs';
import { frame, times, W, H } from '../frames.mjs';
import { load } from './nn.mjs';
import { looker, recordSize } from './looker.mjs';

const opt = Object.fromEntries(process.argv.slice(2).map(a => a.split('=')));
const sizes = opt.sizes.split(',').map(Number), look = looker(await load(+(opt.threads || 4)), W, H, sizes);
const REC = recordSize(sizes.length), all = new Float32Array(times.length * REC), small = new Uint8Array(times.length * 576);
for (let i = 0; i < times.length; i++) { const { record, picture } = await look(frame(i)); all.set(record, i * REC); small.set(picture, i * 576); }
writeFileSync(opt.out, new Uint8Array(all.buffer));
if (opt.thumbs) writeFileSync(opt.thumbs, small); // for learning what turns look like
