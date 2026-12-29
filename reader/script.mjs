// Runs one of the reader's scripts as its own process, so heavy work never blocks the web server.
import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), windows = process.platform === 'win32', running = new Set();
/** name is relative to reader/. `work` holds the version's own files, `frames` the shared frames.rgba and times.json. */
export function script(name, { work, frames = work }, ...args) {
  return new Promise((ok, no) => {
    // Elsewhere than on Windows, its own process group lets stopAll reach the processes it starts.
    const c = spawn(process.execPath, [path.join(here, name), ...args], { detached: !windows, env: { ...process.env, CUBE_READER_DIR: work, CUBE_READER_FRAMES: frames } }); let err = '';
    running.add(c); c.stderr.on('data', d => { err = (err + d).slice(-2000); }); c.stdout.resume(); c.on('error', e => { running.delete(c); no(e); });
    c.on('exit', (code, signal) => { running.delete(c); if (code || signal) no(new Error(`${name} failed: ${err.trim().split('\n').find(l => /Error/.test(l)) || err.trim().slice(-200)}`)); else ok(err); });
  });
}
/** Stops every script that is running, with everything it started (worker processes, the hidden browser). */
export const stopAll = () => Promise.all([...running].map(c => new Promise(ok => {
  if (windows) return execFile('taskkill', ['/PID', c.pid, '/T', '/F'], () => ok());
  try { process.kill(-c.pid, 'SIGKILL'); } catch { /* it just ended */ } ok();
})));
