// Cancelling must also stop the processes that a script started itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { script, stopAll } from '../reader/script.mjs';

const wait = ms => new Promise(ok => setTimeout(ok, ms)), alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
test('cancel stops a script and what it started', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cube-cancel-')), file = path.join(dir, 'a.mjs'), pids = path.join(dir, 'pids');
  writeFileSync(file, `import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']); writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + c.pid); setInterval(() => {}, 1000);`);
  try {
    const ended = assert.rejects(script(path.relative(path.resolve('reader'), file), { work: dir }));
    for (let i = 0; i < 100 && !(existsSync(pids) && readFileSync(pids, 'utf8').includes(' ')); i++) await wait(50);
    const list = readFileSync(pids, 'utf8').split(' ').map(Number); assert.ok(list.every(alive));
    await stopAll(); await ended; await wait(200);
    assert.deepEqual(list.map(alive), [false, false]);
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
