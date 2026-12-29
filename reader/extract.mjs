// node reader/extract.mjs <video>   Saves every frame at 640x360, outside the project (about 1 MB each).
import { spawn } from 'node:child_process'; import http from 'node:http';
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path';
const video = process.argv[2], job = 'extract', out = process.env.CUBE_READER_DIR || path.join(tmpdir(), 'cube-reader'), pub = '.';
mkdirSync(out, { recursive: true });
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; if (u === '/put') { const b=[]; q.on('data',d=>b.push(d)); q.on('end',()=>{ appendFileSync(out+'/frames.rgba', Buffer.concat(b)); r.end('ok'); }); return; } if (u === '/v') { r.writeHead(200, { 'Content-Type': 'video/webm' }); return r.end(readFileSync(video)); } if (u === '/') { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<video id=v muted></video>'); } try { r.writeHead(200, { 'Content-Type': 'text/javascript' }); r.end(readFileSync(path.join(pub, path.basename(u)))); } catch { r.end(); } });
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const prof = mkdtempSync(path.join(process.env.CUBE_READER_DIR ? out : tmpdir(), 'cube-an-')), b = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--autoplay-policy=no-user-gesture-required', 'about:blank']);
const ws = new WebSocket(await new Promise(ok => { let t = ''; b.stderr.on('data', d => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); })); await new Promise(ok => { ws.onopen = ok; });
let n = 0, sid; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) w.get(m.id)(m); };
const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; w.set(id, m => m.error ? no(new Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params, sessionId: sid })); });
const run = async c => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${c}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
try {
  const { targetId } = await send('Target.createTarget', { url: `http://127.0.0.1:${srv.address().port}/` }); sid = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await new Promise(r => setTimeout(r, 800));
  const info = await run(`const v = window.v = document.getElementById('v'); v.src = URL.createObjectURL(await (await fetch('/v')).blob()); await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('video error ' + v.error.message)); });
    window.seek = t => new Promise(ok => { v.onseeked = ok; v.currentTime = t; }); await seek(1e7); const d = v.currentTime; await seek(0); return { d, w: v.videoWidth, h: v.videoHeight };`);
  console.log(job, info);
  writeFileSync(out+'/frames.rgba','');
  const ts = await run(`const c=document.createElement('canvas'); c.width=640; c.height=360; const x=c.getContext('2d',{willReadFrequently:true}), q=[], ts=[]; let done=false; v.playbackRate=0.5;
   const pump=(async()=>{ while(!done||q.length){ if(!q.length){ await new Promise(r=>setTimeout(r,5)); continue; } const n=q.splice(0,8); await fetch('/put',{method:'POST',body:new Blob(n)}); } })();
   await new Promise(ok=>{ v.onended=ok; const tick=(_,m)=>{ x.drawImage(v,0,0,640,360); q.push(x.getImageData(0,0,640,360).data); ts.push(m.mediaTime); v.requestVideoFrameCallback(tick); }; v.requestVideoFrameCallback(tick); v.play(); }); done=true; await pump; return ts;`);
  writeFileSync(out+'/times.json', JSON.stringify(ts)); console.log(ts.length, 'frames');
} catch (e) { console.error(job, e.message); }
await send('Browser.close').catch(() => {}); await new Promise(ok => b.exitCode === null ? b.on('exit', ok) : ok()); srv.close(); try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(0);
