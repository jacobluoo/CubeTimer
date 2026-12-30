// Drives the real app in headless Chrome/Edge with a simulated cube as the camera.
// Usage: node test-support/e2e.mjs [screenshot folder] [old | hands | video | space | unseen]   (the app server must be running)
// old: without the live trained model, as on a computer that does not have the model files.
// video: the live reader fails, so Review must read the video by itself (takes about a minute).
// space: stops by hand the moment the last turn is done, before the camera can have seen it. unseen: the same, and the cube then leaves the picture.
// hands: hands-free, from the solved cube through the scramble and an inspection to the end of the solve, without a key press.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canonical } from '../public/cube.js';

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find(existsSync);
if (!exe) throw new Error('No Chrome or Edge found');
const profile = mkdtempSync(path.join(tmpdir(), 'cube-e2e-')), video = process.argv.includes('video'), old = video || process.argv.includes('old'), hands = process.argv.includes('hands'), unseen = process.argv.includes('unseen'), space = unseen || process.argv.includes('space'), shots = process.argv.slice(2).find(a => !['old', 'hands', 'video', 'space', 'unseen'].includes(a));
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
const until = async (code, secs) => { for (let i = 0; i < secs * 5; i++) { if (await run(`return (${code})`)) return; await new Promise(r => setTimeout(r, 200)); } throw new Error(`Timed out: ${code}; status: ${await run("return document.getElementById('status').textContent")}`); };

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
    const MIX = 0.5, LOOK = 4; // hands-free: seconds per turn of the scramble, seconds of inspection
    setInterval(() => {
      const T = ${hands} ? (sim.began ? (performance.now() - sim.began) / 1000 - 1 : -1) : -1, mixing = ${hands} && T < scr.length * MIX, looking = T - scr.length * MIX;
      const list = mixing ? scr : inv, P = mixing ? MIX : 0.3, t = ${hands} ? (mixing ? T : looking - LOOK) : sim.began ? (performance.now() - sim.began) / 1000 - 0.5 : -1, i = Math.max(0, Math.min(list.length, Math.floor(t / P)));
      const ph = t / P - i, turning = t > 0 && i < list.length && ph > 0.6 ? { move: list[i], progress: (ph - 0.6) / 0.4 } : undefined;
      let s = applyAll(mixing ? solved() : start, list.slice(0, i)); const swing = !mixing && looking > 0.8 && looking < LOOK - 0.4 ? 1.5 * Math.sin((looking - 0.8) / (LOOK - 1.2) * 2 * Math.PI) : 0; if (sim.extra) s = apply(s, sim.extra); const wob = performance.now() / 1000;
      x.fillStyle = '#6a6a70'; x.fillRect(0, 0, 960, 720);
      const H = Math.PI / 2, ask = document.body.dataset.scan, face = ask && [[0, H], [-H, 0], [0, 0], [0, -H], [H, 0], [2 * H, 0]][ask]; // show the face being asked for
      if (!sim.hide) for (const q of quads(s, { yaw: (face ? face[0] : -0.6 + swing) + 0.08 * Math.sin(wob * 2), pitch: (face ? face[1] : 0.5) + 0.05 * Math.sin(wob * 3), scale: 96, cx: 480, cy: 360 }, turning))
        for (const [p, col] of [[q.base, '#141416'], [q.top, 'rgb(' + tint(DEFAULT_COLOURS[q.colour]) + ')']]) { x.beginPath(); p.forEach(a => x.lineTo(a[0], a[1])); x.fillStyle = col; x.fill(); }
    }, 16);
    if (${old}) { const real = window.fetch; window.fetch = (u, o) => String(u).startsWith('/live') || (${!video} && String(u).startsWith('/reader') && o?.method === 'POST') ? Promise.resolve(new Response('{"error":"switched off for this test"}', { status: 503 })) : real(u, o); }
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(60);
    document.getElementById('startCam').click();`);
  await until(`!document.getElementById('scan').disabled`, 10);
  await until(`/ready on|without/.test(document.getElementById('liveState').textContent)`, 30); console.log('live reader:', await run("return document.getElementById('liveState').textContent"));
  const scan = () => run("document.getElementById('scan').click()");
  if (!hands) {
  await run('sim.extra = "R"'); await scan(); // a wrong scramble must be explained
  await until(`document.getElementById('scan').textContent === 'Scan cube'`, 30);
  await new Promise(r => setTimeout(r, 1000)); // the explanation must stay
  console.log('one extra turn:', await run("return document.getElementById('verdict').textContent")); await shot('wrong.png');
  if (await run("return document.getElementById('verdict').className") !== 'bad') { console.log('the explanation of the wrong scramble is gone'); failed = true; }
  await run('sim.extra = null'); await scan(); await new Promise(r => setTimeout(r, 300)); await shot('scan.png');
  await until(`document.getElementById('verdict').className === 'ok'`, 30);
  await until(`!document.getElementById('go').disabled`, 10);
  console.log('scramble check: all 6 faces recognised'); await shot('timer.png');
  const esc = await run(`const $ = i => document.getElementById(i), w = ms => new Promise(r => setTimeout(r, ms)); $('go').click(); await w(700); const a = $('go').textContent; document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true })); await w(300); return [a, $('go').textContent, $('clock').textContent, (await (await import('/store.js')).all()).length].join(' | ')`);
  console.log('Esc during a solve:', esc); if (esc !== 'Stop (Space) | Hold to start (Space) | 0.00 | 0') failed = true;
  const held = await run(`const $ = i => document.getElementById(i), w = ms => new Promise(r => setTimeout(r, ms)), key = (type, code = 'Space') => document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true })), now = () => ($('clock').className || '-') + ' ' + $('go').textContent, out = [];
    key('keydown'); await w(200); out.push(now()); key('keyup'); await w(200); out.push(now()); // too short
    key('keydown'); await w(700); key('keydown', 'Escape'); key('keyup'); await w(200); out.push(now()); // called off
    key('keydown'); await w(2000); out.push(now()); key('keyup'); sim.began = performance.now(); await w(100); out.push(now()); return out.join(' | ')`);
  console.log('holding Space:', held); if (held !== 'holding Keep holding… | - Hold to start (Space) | - Hold to start (Space) | ready Let go to start | - Stop (Space)') failed = true;
  } else {
    await run('sim.began = performance.now()'); await new Promise(r => setTimeout(r, 7000)); await shot('hands-scramble.png'); console.log('while scrambling:', await run("return document.getElementById('verdict').textContent"));
    await until(`document.getElementById('status').textContent.startsWith('Ready.')`, 20); await shot('hands-ready.png'); await until(`document.getElementById('status').textContent.startsWith('Solving')`, 12);
    console.log('clock started by the first turn, really made', await run('return ((performance.now() - sim.began) / 1000 - 1 - sim.sol.length * 0.5 - 4 - 0.18).toFixed(2)'), 's before; it says', await run("return document.getElementById('clock').textContent"));
  }
  if (space) await run(`await new Promise(ok => { const i = setInterval(() => { if ((performance.now() - sim.began) / 1000 >= 0.5 + 0.3 * sim.sol.length) { clearInterval(i); ok(); } }, 4); }); sim.hide = ${unseen}; document.getElementById('go').click();`);
  const t = Date.now();
  await until(`document.getElementById('status').textContent.startsWith('Working')`, 20);
  console.log(`auto-stopped after ${((Date.now() - t) / 1000).toFixed(1)}s (clock ${await run("return document.getElementById('clock').textContent")}, really solved at ${await run(`return (${hands ? -0.18 : 0.5} + 0.3 * sim.sol.length).toFixed(2)`)})`);
  const d = Date.now();
  await until(`!document.getElementById('review').hidden && document.querySelectorAll('#moves [data-spin]').length > 0`, 60);
  const early = await run(`document.querySelectorAll('#moves [data-spin]')[12].click(); await new Promise(r => setTimeout(r, 2000)); const s = (await (await import('/store.js')).all()).at(-1); return document.getElementById('playback').currentTime + s.offset - s.moves[12].t`);
  console.log('a click while the video was still loading is off by', early.toFixed(3), 's'); if (Math.abs(early) > 0.05) failed = true;
  console.log(`decoded in ${((Date.now() - d) / 1000).toFixed(1)}s`);
  if (video) { console.log('meanwhile:', await run("return document.getElementById('readerStatus').textContent")); await until(`(await (await import('/store.js')).all()).at(-1).detected.by === 'model'`, 100); await new Promise(r => setTimeout(r, 500)); }
  console.log('buttons in Review:', await run(`return [...document.querySelectorAll('#review button')].filter(b => b.offsetParent && !b.closest('#moves')).map(b => b.textContent).join(' | ')`));
  // Review writes the turns the way the cube was held, so with the live reader compare what it kept: plain face turns.
  const off = await run(`const s = (await (await import('/store.js')).all()).at(-1); return s.time - ${hands ? -0.18 : 0.5} - 0.3 * sim.sol.length`); console.log(`saved time is off by ${off.toFixed(2)} s`, await run(`const s = (await (await import('/store.js')).all()).at(-1); return { time: s.time, solvedAt: s.readings?.model?.solvedAt, video: s.offset, lastTurns: s.readings?.model?.moves.slice(-3).map(m => m.move + ' ' + m.t.toFixed(2)).join(', '), note: document.getElementById('readerStatus').textContent }`)); if (Math.abs(off) > (hands ? 0.3 : 0.6)) failed = true;
  const r = await run(`const s = (await (await import('/store.js')).all()).at(-1), m = s.readings?.model; return { got: m ? m.moves.map(x => x.move).join(' ') : [...document.querySelectorAll('#moves [data-spin]')].map(b => b.textContent).join(' '), live: m && { joined: m.joined, frames: m.frames, perFrame: m.perFrame, took: m.took }, want: sim.sol.join(' '), summary: document.getElementById('summary').textContent }`);
  console.log(r, 'exact:', canonical(r.got.split(' ')) === canonical(r.want.split(' ')));
  if (canonical(r.got.split(' ')) !== canonical(r.want.split(' '))) failed = true;
  if (!old && !r.summary.includes(unseen ? 'stopped by hand' : 'camera saw the cube solved')) { console.log('wrong about how the solve ended'); failed = true; }
  if (space && Math.abs(off) > 0.1) { console.log('the time is not from when it was stopped by hand'); failed = true; }
  await run(`document.querySelectorAll('#moves [data-spin]')[12].click(); await new Promise(r => setTimeout(r, 700));`);
  const seek = await run(`return document.getElementById('playback').currentTime`);
  console.log('clicking turn 13 moved the video to', seek); if (!(seek > 1)) failed = true;
  const jump = await run(`const b = [...document.querySelectorAll('#moves .jump')]; if (!b.length) return null; b.at(-1).click(); await new Promise(r => setTimeout(r, 700)); const s = (await (await import('/store.js')).all()).at(-1); return document.getElementById('playback').currentTime + s.offset - parseFloat(b.at(-1).textContent.slice(2))`);
  console.log('jumping to the last step is off by', jump, 's'); if (jump === null || Math.abs(jump) > 0.1) failed = true;
  await shot('review.png');
  // Editing: delete a turn (no longer solves), then put it back. Not one that shares its moment with another, such as a rotation: that has no single place to go back to.
  const apart = await run(`const m = (await (await import('/store.js')).all()).at(-1).moves, i = m.findIndex((x, i) => i > 8 && i < m.length - 1 && !/^[xyz]/.test(x.move) && x.t - m[i - 1].t > 0.05 && m[i + 1].t - x.t > 0.05); document.querySelectorAll('#moves [data-spin]')[i].click(); await new Promise(r => setTimeout(r, 700)); return { turn: i + 1, gapsAround13: [m[12].t - m[11].t, m[13].t - m[12].t].map(v => +v.toFixed(3)), at13: m[12].move + ' then ' + m[13].move }`); console.log('editing', apart);
  const edit = await run(`const $ = i => document.getElementById(i), n = () => document.querySelectorAll('#moves [data-spin]').length, w = async was => { for (let i = 0; i < 100 && n() === was; i++) await new Promise(r => setTimeout(r, 50)); }, S = () => $('summary').textContent.includes('these turns solve'); const m = document.querySelectorAll('#moves [data-spin]')[${apart.turn - 1}].textContent;
    const P = $('playback'), log = [], cur = async () => (await (await import('/store.js')).all()).at(-1), before = await cur(), gone = before.moves[${apart.turn - 1}]; log.push('turn at ' + gone.t.toFixed(3) + ', video offset ' + before.offset.toFixed(3) + ', video at ' + P.currentTime.toFixed(3) + ' = ' + (P.currentTime + before.offset).toFixed(3) + ', length ' + P.duration + ', seeking ' + P.seeking);
    const a = S(); const all = n(); $('erase').click(); await w(all); const b = S(); $('edit').value = m; $('insert').click(); await w(all - 1); const back = (await cur()).moves.find(x => !before.moves.some(y => y.t === x.t)); console.log(''); window.editLog = log.concat('put back at ' + back?.t.toFixed(3)); return [a, b, S()]`); console.log(await run('return window.editLog.join("; ")'));
  console.log('edit check (solves / after delete / after re-insert):', edit); if (edit.join() !== 'true,false,true') failed = true;
  if (!old || video) {
    const undo = await run(`const $ = i => document.getElementById(i), w = () => new Promise(r => setTimeout(r, 800)), now = () => [...document.querySelectorAll('#moves [data-spin]')].map(b => b.textContent).join(' '), was = now(); document.querySelectorAll('#moves [data-spin]')[3].click(); $('erase').click(); await w(); const cut = now() !== was; $('undoEdits').click(); await w(); $('undoEdits').click(); await w(); return [cut, now() === was, $('undoEdits').hidden]`);
    console.log('undo edits (cut, back, button gone):', undo); if (undo.join() !== 'true,true,true') failed = true;
  }
  if (errors.length) { console.log('page errors:', errors); failed = true; }
} catch (e) { console.error(e.message, errors); await shot('failure.png').catch(() => {}); failed = true; }
await send('Browser.close').catch(() => {});
await new Promise(ok => (browser.exitCode === null ? browser.on('exit', ok) : ok()));
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(failed ? 1 : 0);
