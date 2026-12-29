// The Learn tab: do a known algorithm, record it, and let the reader on this computer learn from it.
import { ALGS } from './algs.js';

const $ = id => document.getElementById(id);
let chosen = ALGS.find(a => a.id === 't-perm') || ALGS[0], known = { takes: [], model: null }, camera, recording = null, began = 0, busy = null, stopped = false;
const queue = [], log = [];

const nameOf = id => ALGS.find(a => a.id === id)?.name || id;
const percent = (a, b) => (b ? `${Math.round(100 * a / b)}%` : '–');
const say = text => { $('learnStatus').textContent = text; };

function show() {
  const count = {}; for (const t of known.takes) count[t.alg] = (count[t.alg] || 0) + 1;
  const groups = [...new Set(ALGS.map(a => a.group))];
  $('algs').replaceChildren(...groups.flatMap(g => {
    const h = document.createElement('h2'), box = document.createElement('div'); h.textContent = g; box.className = 'algs';
    box.append(...ALGS.filter(a => a.group === g).map(a => {
      const b = document.createElement('button'), n = document.createElement('b'), m = document.createElement('code'), s = document.createElement('small');
      n.textContent = a.name; m.textContent = a.text; s.textContent = count[a.id] ? `recorded ${count[a.id]}×` : 'not recorded yet';
      b.className = a === chosen ? 'on' : ''; b.setAttribute('aria-pressed', a === chosen); b.disabled = !!recording; b.append(n, m, s);
      b.onclick = () => { chosen = a; b.blur(); show(); $('learnTop').scrollIntoView({ block: 'start' }); }; return b;
    })); return [h, box];
  }));
  $('algName').textContent = chosen.name; $('algText').textContent = chosen.text;
  $('algTimes').textContent = `Start with a solved cube and do this ${chosen.times} times in a row. The cube ends up solved again.`;
  $('learnGo').textContent = recording ? 'Stop (Space)' : 'Record (Space)'; $('learnGo').disabled = !camera?.stream(); $('learnDrop').hidden = !recording;
  $('learnCam').hidden = !!camera?.stream(); $('learnCancel').hidden = !busy;
  $('takes').replaceChildren(...log.slice(-6).reverse().map(l => { const p = document.createElement('p'); p.textContent = `${l.name}: ${l.text}`; p.className = l.kind || ''; return p; }));
  const { takes, model } = known, s = model?.stats, last = takes.at(-1), marks = takes.filter(t => t.marked).slice(-10).reduce((a, t) => ({ right: a.right + t.marked.right, of: a.of + t.marked.of }), { right: 0, of: 0 });
  $('undoTake').hidden = !last || !!busy; $('undoTake').textContent = last ? `Delete last recording (${nameOf(last.alg)})` : '';
  const lines = [];
  if (!takes.length) lines.push('Nothing recorded yet.');
  else {
    lines.push(`${takes.length} recording${takes.length > 1 ? 's' : ''}, ${takes.reduce((n, t) => n + t.turns, 0)} turns.`);
    lines.push(`The reader got ${marks.right} of ${marks.of} turns right (${percent(marks.right, marks.of)}) in the last ${Math.min(10, takes.length)}. This is measured against what you really did.`);
    if (!s?.of) lines.push(`Learning starts after ${s?.needed || 6} recordings.`);
    else {
      lines.push(`From movement alone it names ${percent(s.exact, s.of)} of turns it was not trained on (always guessing the most common one: ${percent(s.common, s.of)}).`);
      lines.push(model.use ? `In use: it helped the reader on a harder test (score ${s.hard.without} → ${s.hard.with} of ${s.hard.of}), so solves are now read with it.` : `Not in use yet: it did not make the reader better on a harder test (score ${s.hard.without} → ${s.hard.with} of ${s.hard.of}). More recordings may change that.`);
    }
  }
  $('learned').replaceChildren(...lines.map(t => { const p = document.createElement('p'); p.textContent = t; return p; }));
}
async function refresh() { try { const r = await fetch('/learned'); if (r.ok) known = await r.json(); } catch { /* shown when recording */ } show(); }

function record() {
  if (recording || !camera.stream()) return;
  const type = ['video/webm;codecs=h264', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  const r = new MediaRecorder(camera.stream(), { mimeType: type, videoBitsPerSecond: 8e6 }), chunks = [], alg = chosen;
  recording = { r, drop: false }; const mine = recording;
  r.ondataavailable = e => chunks.push(e.data);
  r.onstop = () => {
    if (mine.drop) return say('Thrown away.');
    if (performance.now() - began < 2000) return say('That was too short, so it was not kept.');
    const l = { name: alg.name, text: 'waiting' }; log.push(l); queue.push({ alg, l, video: new Blob(chunks, { type: r.mimeType }) }); show(); work();
  };
  r.start(); began = performance.now(); camera.busy(true); show(); say(`Recording ${alg.name}. Do it ${alg.times} times, then press Space.`);
}
function stop(drop = false) { if (!recording) return; recording.drop = drop; recording.r.stop(); recording = null; camera.busy(false); say('You can record the next one while this one is looked at.'); show(); }

/** Sends the recordings to the reader one after another. */
async function work() {
  if (busy) return;
  while (queue.length) {
    const { alg, l, video } = busy = queue.shift(); stopped = false; show();
    try {
      for (;;) {
        const r = await fetch(`/reader?learn=${alg.id}`, { method: 'POST', headers: { 'X-Start-State': Array.from({ length: 54 }, (_, i) => Math.floor(i / 9)).join('') }, body: video });
        if (r.ok) break; if (r.status !== 409 || stopped) throw new Error(stopped ? 'cancelled' : await r.text());
        l.text = 'waiting for the reader to finish something else'; show(); await new Promise(ok => setTimeout(ok, 2000));
      }
      for (;;) {
        await new Promise(ok => setTimeout(ok, 700)); const j = await (await fetch('/reader')).json();
        if (!j.done) { const text = `${j.stage}… ${j.seconds} s`; if (text !== l.text) { l.text = text; show(); } continue; }
        const q = j.results?.learn; if (j.cancelled) throw new Error('cancelled'); if (j.error || !q || q.error) throw new Error(j.error || q?.error || 'the reader stopped');
        l.kind = q.kept ? 'ok' : 'bad'; l.text = q.kept ? `kept. The reader got ${q.marked.right} of ${q.marked.of} turns right${q.marked.extra ? ` and saw ${q.marked.extra} that you did not make` : ''}.` : `not kept. ${q.why} Solve the cube and try again.`; break;
      }
    } catch (e) { l.kind = 'bad'; l.text = e.message === 'cancelled' ? 'cancelled, not kept.' : `did not work: ${e.message}`; }
    busy = null; await refresh();
  }
}

/** hooks: { stream(), start(), busy(on) } from the timer, which owns the camera. */
export function setUpLearn(hooks) {
  camera = hooks;
  $('learnCam').onclick = async () => { await camera.start(); openLearn(); };
  $('learnGo').onclick = () => { $('learnGo').blur(); if (recording) stop(); else record(); };
  $('learnDrop').onclick = () => stop(true);
  $('learnCancel').onclick = async () => { stopped = true; say('Cancelling…'); try { await fetch('/reader', { method: 'DELETE' }); say('Cancelled.'); } catch (e) { say(`Could not cancel: ${e.message}`); } };
  let armed = 0;
  $('undoTake').onclick = async () => {
    if (Date.now() - armed > 3000) { armed = Date.now(); $('undoTake').textContent = 'Click again to delete it'; return setTimeout(show, 3000); }
    armed = 0; const r = await fetch(`/learned?id=${known.takes.at(-1).id}`, { method: 'DELETE' }), j = await r.json(); if (r.ok) { known = j; show(); } else say(j.error);
  };
}
export function openLearn() { const v = $('learnLive'); if (camera.stream()) { v.srcObject = camera.stream(); v.play().catch(() => {}); } refresh(); }
export function leaveLearn() { stop(true); $('learnLive').srcObject = null; }
export const learnKey = e => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) { if (recording) stop(); else record(); } } if (e.code === 'Escape') stop(true); };
