// Drives the real app in headless Chrome/Edge with a simulated cube as the camera.
// Usage: node test-support/e2e.mjs [screenshot folder]   (the app server must be running)
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonical } from '../public/cube.js';

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
if (!exe) throw new Error('No Chrome or Edge found');
const profile = mkdtempSync(path.join(tmpdir(), 'cube-e2e-')), shots = process.argv[2];
const browser = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1200,1000', '--autoplay-policy=no-user-gesture-required', 'about:blank']);
const ws = new WebSocket(await new Promise(ok => { let b = ''; browser.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); }));
await new Promise(ok => { ws.onopen = ok; });
let n = 0; const waiting = new Map(), errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) waiting.get(m.id)(m);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
};
let sessionId;
const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; waiting.set(id, m => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const run = async code => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};
const shot = async name => { if (shots) writeFileSync(path.join(shots, name), Buffer.from((await send('Page.captureScreenshot')).data, 'base64')); };
const until = async (code, secs) => { for (let i = 0; i < secs * 5; i++) { if (await run(`return ${code}`)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error(`Timed out: ${code}; status: ${await run("return document.getElementById('status').textContent")}`); };

let failed = false;
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: process.env.APP || 'http://localhost:5173' });
  await until(`document.getElementById('scramble')?.textContent.length > 20`, 10);
  await run(`
    const { apply, applyAll, parse, solved } = await import('/cube.js'), { quads } = await import('/render.js'), tint = ([r, g, b]) => [0.62 * r + 45, 0.55 * g + 0.12 * r + 100, 0.45 * b + 0.05 * g + 112].map(v => Math.min(255, Math.round(v))), { DEFAULT_COLOURS } = await import('/vision.js');
    const c = document.createElement('canvas'); c.width = 960; c.height = 720; const x = c.getContext('2d');
    const scr = parse(document.getElementById('scramble').textContent);
    const inv = scr.toReversed().map(m => m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'");
    const sim = window.sim = { began: 0, sol: inv, view: 0 }, start = applyAll(solved(), scr);
    setInterval(() => {
      const t = sim.began ? (performance.now() - sim.began) / 1000 - 0.5 : -1, P = 0.3, i = Math.max(0, Math.min(inv.length, Math.floor(t / P)));
      const ph = t / P - i, turning = t > 0 && i < inv.length && ph > 0.6 ? { move: inv[i], progress: (ph - 0.6) / 0.4 } : undefined;
      let s = applyAll(start, inv.slice(0, i)); if (sim.extra) s = apply(s, sim.extra); const wob = performance.now() / 1000;
      x.fillStyle = '#6a6a70'; x.fillRect(0, 0, 960, 720);
      const H = Math.PI / 2, ask = document.body.dataset.scan, face = ask && [[0, H], [-H, 0], [0, 0], [0, -H], [H, 0], [2 * H, 0]][ask]; // show the face being asked for
      if (!sim.hide) for (const q of quads(s, { yaw: (face ? face[0] : -0.6) + 0.08 * Math.sin(wob * 2), pitch: (face ? face[1] : 0.5) + 0.05 * Math.sin(wob * 3), scale: 96, cx: 480, cy: 360 }, turning))
        for (const [p, col] of [[q.base, '#141416'], [q.top, 'rgb(' + tint(DEFAULT_COLOURS[q.colour]) + ')']]) { x.beginPath(); p.forEach(a => x.lineTo(a[0], a[1])); x.fillStyle = col; x.fill(); }
    }, 16);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(60);
    document.getElementById('startCam').click();`);
  await until(`!document.getElementById('scan').disabled`, 10);
  const scan = () => run("document.getElementById('scan').click()");
  await run('sim.extra = "R"'); await scan(); // a wrong scramble must be explained
  await until(`document.getElementById('scan').textContent === 'Scan cube'`, 30);
  console.log('one extra turn:', await run("return document.getElementById('verdict').textContent")); await shot('wrong.png');
  if (await run("return document.getElementById('verdict').className") !== 'bad') failed = true;
  await run('sim.extra = null'); await scan(); await new Promise(r => setTimeout(r, 300)); await shot('scan.png');
  await until(`document.getElementById('verdict').className === 'ok'`, 30);
  await until(`!document.getElementById('go').disabled`, 10);
  console.log('scramble check: all 6 faces recognised'); await shot('timer.png');
  await run(`document.getElementById('go').click(); sim.began = performance.now();`);
  const t = Date.now();
  await until(`document.getElementById('status').textContent.startsWith('Working')`, 20);
  console.log(`auto-stopped after ${((Date.now() - t) / 1000).toFixed(1)}s (clock ${await run("return document.getElementById('clock').textContent")})`);
  const d = Date.now();
  await until(`!document.getElementById('review').hidden && document.querySelectorAll('#moves button').length > 0`, 60);
  console.log(`decoded in ${((Date.now() - d) / 1000).toFixed(1)}s`);
  const r = await run(`return { got: [...document.querySelectorAll('#moves button')].map(b => b.textContent).join(' '), want: sim.sol.join(' '), summary: document.getElementById('summary').textContent }`);
  console.log(r, 'exact:', canonical(r.got.split(' ')) === canonical(r.want.split(' ')));
  if (canonical(r.got.split(' ')) !== canonical(r.want.split(' '))) failed = true;
  await run(`document.querySelectorAll('#moves button')[12].click(); await new Promise(r => setTimeout(r, 700));`);
  const seek = await run(`return document.getElementById('playback').currentTime`);
  console.log('clicking turn 13 moved the video to', seek); if (!(seek > 1)) failed = true;
  await shot('review.png');
  // Editing: delete a turn (no longer solves), then put it back.
  const edit = await run(`const $ = i => document.getElementById(i), w = () => new Promise(r => setTimeout(r, 500)), S = () => $('summary').textContent.includes('these turns solve'); const m = document.querySelectorAll('#moves button')[12].textContent;
    const a = S(); $('erase').click(); await w(); const b = S(); $('edit').value = m; $('insert').click(); await w(); return [a, b, S()]`);
  console.log('edit check (solves / after delete / after re-insert):', edit); if (edit.join() !== 'true,false,true') failed = true;
  if (errors.length) { console.log('page errors:', errors); failed = true; }
} catch (e) { console.error(e.message, errors); await shot('failure.png').catch(() => {}); failed = true; }
await send('Browser.close').catch(() => {});
await new Promise(ok => (browser.exitCode === null ? browser.on('exit', ok) : ok()));
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(failed ? 1 : 0);
