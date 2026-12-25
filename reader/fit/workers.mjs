// Runs small jobs in several processes. CUBE_READER_WORKERS sets how many (default 7).
import { fork, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export const WORKERS = Math.max(1, +process.env.CUBE_READER_WORKERS || 7);
/** Run each job { do: name, ... } in a copy of the script at `url`, which must call spread.work(JOBS). Results keep their order. */
export async function spread(url, jobs) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, () => new Promise((ok, no) => {
    const c = fork(fileURLToPath(url), [], { env: { ...process.env, CUBE_READER_JOBS: '1' }, serialization: 'advanced' }); let mine = -1;
    const more = () => { if (next < jobs.length) c.send(jobs[mine = next++]); else { mine = -1; c.disconnect(); } };
    c.on('message', r => { if (r === 'ready') return more(); out[mine] = r.value; more(); });
    c.on('error', no); c.on('exit', code => (code || mine >= 0 ? no(new Error('a fitting process failed')) : ok()));
  })));
  return out;
}
spread.work = jobs => new Promise(done => { process.on('message', async j => process.send({ value: await jobs[j.do](j) })); process.on('disconnect', done); process.send('ready'); });
/** Run the script at `url` once per worker, each on its share of n frames: arguments <first> <end>. */
export async function chunks(url, n) {
  const size = Math.ceil(n / WORKERS), codes = await Promise.all(Array.from({ length: Math.ceil(n / size) }, (_, i) => new Promise(ok => spawn(process.execPath, [fileURLToPath(url), i * size, (i + 1) * size], { stdio: 'inherit' }).on('exit', ok))));
  if (codes.some(c => c)) throw new Error('a fitting process failed');
}
