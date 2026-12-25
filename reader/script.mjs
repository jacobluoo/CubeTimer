// Runs one of the reader's scripts as its own process, so heavy work never blocks the web server.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
/** name is relative to reader/. `work` holds the version's own files, `frames` the shared frames.rgba and times.json. */
export function script(name, { work, frames = work }, ...args) {
  return new Promise((ok, no) => {
    const c = spawn(process.execPath, [path.join(here, name), ...args], { env: { ...process.env, CUBE_READER_DIR: work, CUBE_READER_FRAMES: frames } }); let err = '';
    c.stderr.on('data', d => { err = (err + d).slice(-2000); }); c.stdout.resume(); c.on('error', no);
    c.on('exit', code => (code ? no(new Error(`${name} failed: ${err.trim().split('\n').find(l => /Error/.test(l)) || err.trim().slice(-200)}`)) : ok(err)));
  });
}
