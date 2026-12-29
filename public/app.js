import { FACES, solved, applyAll, apply, parse, scramble, isSolved, stages } from './cube.js';
import { COLOUR_NAMES, DEFAULT_COLOURS, createFinder, lab } from './vision.js';
import { ScrambleCheck } from './check.js';
import { Scan, sortColours } from './scan.js';
import { draw } from './render.js';
import * as store from './store.js';
import { learnKey, leaveLearn, openLearn, setUpLearn } from './learn.js';
import { asHeld, isRotation, tilts } from './held.js';

const $ = id => document.getElementById(id);
const CSS = ['#f4f4f4', '#e0414f', '#25b564', '#f5d90a', '#ff8a35', '#4b86ee'];
const say = text => { $('status').textContent = text; };

let mode = 'idle'; // idle | scanning | solving | busy | learning (recording on the Learn tab)
let start, moves0, check;
let colours = JSON.parse(localStorage.getItem('scannedColours') || 'null') || DEFAULT_COLOURS;
let refs = colours.map(lab);

// ---------- scramble ----------
function newScramble() {
  moves0 = scramble(); start = applyAll(solved(), moves0);
  $('scramble').textContent = moves0.join(' ');
  check = new ScrambleCheck(moves0); showChecks();
}
function showChecks() {
  const { seen, result, ok } = check;
  $('checks').replaceChildren(...CSS.map((c, i) => {
    const e = document.createElement('span'), r = check.faces[i];
    const state = !r ? '' : ok || !r.wrong.length ? 'ok' : result ? 'bad' : 'maybe';
    e.style.background = c; e.className = state;
    e.textContent = { '': '?', ok: '✓', bad: '✗', maybe: '•' }[state];
    e.title = `${COLOUR_NAMES[i]}: ${{ '': 'not seen yet', ok: 'correct', bad: 'does not match', maybe: 'seen, does not match so far' }[state]}`;
    e.setAttribute('aria-label', e.title); return e;
  }));
  const v = $('verdict'), missing = COLOUR_NAMES.filter((_, i) => !check.faces[i]);
  v.className = ok ? 'ok' : result ? 'bad' : '';
  v.textContent = ok ? '✓ Scramble correct. Ready to solve!' : result ? `✗ Not matching: ${result.text}.`
    : seen ? `Seen ${seen} of 6 faces. Still to show: ${missing.join(', ')}.` : 'Finish the scramble, then press Scan cube.';
  $('useCube').hidden = !result?.state; $('recheck').hidden = !seen;
  const bads = check.faces.filter(r => r?.wrong.length), r = check.latest?.wrong.length ? check.latest : bads[0];
  $('compare').hidden = !result || ok || !r;
  if (r) for (const [id, grid] of [['seenGrid', r.seen], ['wantGrid', r.want]])
    $(id).replaceChildren(...grid.map((c, i) => { const e = document.createElement('i'); e.style.background = CSS[c]; if (r.wrong.includes(i)) e.className = 'wrong'; return e; }));
}
let lastSeen = 0;
function showSight(faces) {
  const now = performance.now(), e = $('sight');
  if (faces.length) lastSeen = now; else if (now - lastSeen < 400) return; // do not flicker
  e.className = faces.length ? 'ok' : 'bad';
  e.textContent = faces.length ? (mode === 'scanning' ? '● Face found. Hold it still…' : `● Reading: ${faces.map(f => COLOUR_NAMES[f.face]).join(', ')}`)
    : faces.shapes > 400 ? '● No cube found: the picture is too cluttered or grainy. Try more light.'
      : faces.shapes < 9 ? '● No cube found. Hold it closer and add light.'
        : '● No full face found. Hold the cube still, with fingers off the stickers.';
}

// ---------- frames ----------
const work = document.createElement('canvas'), wctx = work.getContext('2d', { willReadFrequently: true });
let find = createFinder();
function look(video) {
  const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
  if (work.width !== w || work.height !== h) { work.width = w; work.height = h; }
  wctx.drawImage(video, 0, 0, w, h);
  return find(wctx.getImageData(0, 0, w, h).data, w, h, mode === 'scanning' ? null : refs);
}
function showFaces(faces) {
  const c = $('overlay'), x = c.getContext('2d');
  c.width = work.width; c.height = work.height;
  for (const f of faces) f.cells.forEach(([px, py], i) => {
    x.beginPath(); x.arc(px, py, 4, 0, 7); x.fillStyle = mode === 'scanning' ? '#fff' : CSS[f.grid[i]]; x.fill(); x.strokeStyle = '#000'; x.stroke();
  });
}
// Three neighbouring plain faces within half a second means the cube is solved.
function solvedWatcher() {
  const plain = Array(6).fill(-9);
  return (faces, t) => {
    for (const f of faces) plain[f.face] = f.grid.every(c => c === f.face) ? t : -9;
    const on = [0, 1, 2].map(i => Math.max(plain[i], plain[i + 3]));
    return on.every(v => t - v < 0.5) ? Math.min(...on) : null;
  };
}

// ---------- camera ----------
const live = $('live');
let stream, rec;
async function startCamera(deviceId) {
  try {
    stream?.getTracks().forEach(t => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
    });
  } catch (e) { say(`Could not open the camera: ${e.message}`); return; }
  live.srcObject = stream; await live.play();
  const track = stream.getVideoTracks()[0], s = track.getSettings();
  $('cam').classList.toggle('mirror', s.facingMode !== 'environment');
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  $('device').replaceChildren(...cams.map((d, i) => new Option(d.label || `Camera ${i + 1}`, d.deviceId, false, d.deviceId === s.deviceId)));
  $('device').hidden = cams.length < 2;
  $('go').disabled = $('scan').disabled = false; $('startCam').hidden = true;
  say(`Camera on (${s.width}×${s.height}, ${Math.round(s.frameRate)} fps). ` + 'Apply the scramble, then press Scan cube.');
}
live.addEventListener('loadeddata', () => {
  const tick = () => { live.requestVideoFrameCallback(tick); onLiveFrame(); };
  if (!live.dataset.running) { live.dataset.running = '1'; live.requestVideoFrameCallback(tick); }
});
function onLiveFrame() {
  if (mode === 'busy' || mode === 'learning' || !$('learn').hidden) return;
  const faces = look(live); showFaces(faces); showSight(faces);
  if (mode === 'scanning') {
    if (scan.add(faces)) { if (scan.done) endScan(); else askFace(); }
    else if (scan.same >= 0 && faces.length) $('scanHint').textContent = `Already have ${COLOUR_NAMES[scan.same]}. Turn to the next face.`;
    else $('scanHint').textContent = 'Face it straight at the camera and hold still.';
  } else if (mode === 'idle') {
    let changed = false;
    if (!check.accepted) for (const f of faces) changed = check.add(f.face, f.grid) || changed;
    if (changed && !check.accepted) showChecks();
  } else if (mode === 'solving') {
    const t = (performance.now() - rec.began) / 1000;
    for (const { face, grid } of faces) rec.sightings.push({ t, face, grid });
    $('clock').textContent = t.toFixed(2);
    const done = rec.watch(faces, t);
    if (done && t > 2) finish(done);
  }
}

// ---------- scan: learns the colours and checks the scramble in one go ----------
let scan;
function beginScan() {
  mode = 'scanning'; scan = new Scan(); check = new ScrambleCheck(moves0); start = check.state; showChecks();
  $('go').disabled = $('newScramble').disabled = $('file').disabled = true; $('scan').textContent = 'Cancel scan (Esc)'; $('scanBox').hidden = false; askFace();
}
function askFace() {
  document.body.dataset.scan = scan.next;
  $('scanAsk').textContent = `${scan.next + 1} of 6: show the face with the ${COLOUR_NAMES[scan.next].toUpperCase()} centre`;
  $('scanSwatch').style.background = CSS[scan.next];
  $('verdict').className = ''; $('verdict').textContent = `Scanning: ${scan.next} of 6 faces done.`;
}
function stopScan() {
  mode = 'idle'; delete document.body.dataset.scan; $('scanBox').hidden = true; $('scan').textContent = 'Scan cube';
  $('go').disabled = $('newScramble').disabled = $('file').disabled = false;
}
function endScan() {
  stopScan();
  const sorted = sortColours(scan.faces), names = check.load(sorted.grids);
  colours = []; names.forEach((name, i) => { colours[name] = sorted.colours[i]; });
  refs = colours.map(lab);
  if (check.ok) localStorage.setItem('scannedColours', JSON.stringify(colours)); // only keep colours known to be right
  showChecks();
  say(check.ok ? 'Colours learned and scramble confirmed. Press Space to start.' : 'Scan finished, but it does not match the scramble. See the check on the right.');
}

// ---------- solve ----------
function begin() {
  const type = ['video/webm;codecs=h264', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
  rec = { r, chunks: [], sightings: [], began: performance.now(), watch: solvedWatcher(), scramble: moves0, start };
  const mine = rec;
  r.ondataavailable = e => mine.chunks.push(e.data);
  r.start(); mode = 'solving';
  $('go').textContent = 'Stop (Space)'; $('scan').disabled = $('newScramble').disabled = $('file').disabled = $('device').disabled = true;
  say(check.ok ? 'Solving. The clock stops when the camera sees the cube solved, or press Space.' : 'Solving. The scramble was not confirmed, so tracking may be wrong.');
}
async function finish(time) {
  mode = 'busy';
  const mine = rec, end = (performance.now() - mine.began) / 1000, auto = time !== undefined;
  time ??= end; $('clock').textContent = time.toFixed(2); $('go').disabled = true;
  await new Promise(ok => { mine.r.onstop = ok; mine.r.stop(); });
  const video = new Blob(mine.chunks, { type: mine.r.mimeType });
  // The recorder can start well after the clock, so line them up by when they ended.
  const offset = Math.max(0, end - await duration(video));
  await analyse({ ...mine, time, auto, video, offset });
}
function duration(blob) {
  return new Promise(ok => {
    const v = document.createElement('video'), u = URL.createObjectURL(blob);
    const finish = d => { URL.revokeObjectURL(u); ok(d); };
    v.onerror = () => finish(0);
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) return finish(v.duration);
      v.onseeked = () => finish(v.currentTime); v.currentTime = 1e7;
    };
    v.preload = 'auto'; v.src = u;
  });
}
function track(startState, sightings, t1) {
  return new Promise((ok, no) => {
    const w = new Worker('decoder.worker.js', { type: 'module' });
    w.onerror = e => { w.terminate(); no(new Error(e.message)); };
    w.onmessage = ({ data }) => {
      if (data.result) { w.terminate(); ok(data.result); } else say(`Working out your turns… ${Math.round(data.progress * 100)}%`);
    };
    w.postMessage({ start: startState, sightings, options: { t1 } });
  });
}
async function analyse({ scramble: scr, start: s0, sightings, time, auto, video, offset, fromFile }) {
  try {
    say('Working out your turns…');
    const result = await track(s0, sightings, Math.max(time, 0.1));
    // An uploaded video has no Start press, so its time runs from the first turn.
    const startAt = fromFile ? result.moves[0]?.t ?? 0 : 0;
    const solve = {
      id: Date.now(), scramble: scr.join(' '), startState: Array.from(s0), time: Math.max(time - startAt, 0.01), startAt, offset, sawSolved: auto, sightings, video, colours,
      detected: result, moves: result.moves,
    };
    await store.save(solve);
    newScramble(); await openReview(solve.id);
    say('Solve saved.');
  } catch (e) { say(`Could not process that solve: ${e.message}`); } finally {
    mode = 'idle'; $('go').textContent = 'Start solve (Space)';
    $('go').disabled = $('scan').disabled = !stream; $('newScramble').disabled = $('file').disabled = $('device').disabled = false;
  }
}
async function analyseFile(file) {
  if (mode !== 'idle') return;
  mode = 'busy'; $('go').disabled = $('newScramble').disabled = $('file').disabled = true;
  const v = document.createElement('video'), url = URL.createObjectURL(file), sightings = [], watch = solvedWatcher();
  v.muted = true; v.playsInline = true; v.src = url;
  let done = null, error;
  await new Promise(ok => {
    v.onended = ok; v.onerror = () => { error = 'this browser cannot play that video'; ok(); };
    const tick = (_, meta) => {
      const faces = look(v), t = meta.mediaTime; showFaces(faces);
      for (const { face, grid } of faces) sightings.push({ t, face, grid });
      say(`Reading video… ${t.toFixed(1)} s`);
      const s = watch(faces, t);
      if (s && s > 2) { done = s; v.pause(); ok(); } else v.requestVideoFrameCallback(tick);
    };
    v.requestVideoFrameCallback(tick);
    v.play().catch(e => { error = e.message; ok(); });
  });
  const end = v.currentTime; URL.revokeObjectURL(url);
  if (error || !end) { say(`Could not read the video: ${error || 'it is empty'}`); mode = 'idle'; $('newScramble').disabled = $('file').disabled = false; $('go').disabled = !stream; return; }
  await analyse({ scramble: moves0, start, sightings, time: done ?? end, auto: done !== null, video: file, offset: 0, fromFile: true });
}

// ---------- review ----------
const player = $('playback');
let current, from, selected = -1, url, view = 'saved'; // view: which version's turns are on screen
const clock = () => player.currentTime + current.offset; // video position on the solve's clock
async function openReview(id) {
  show('review');
  const list = (await store.all()).reverse();
  $('solves').replaceChildren(...list.map(s => new Option(`${new Date(s.id).toLocaleString()} — ${s.time.toFixed(2)} s`, s.id)));
  current = list.find(s => s.id === id) || list[0];
  for (const b of ['export', 'remove', 'insert', 'replace', 'erase', 'setAll']) $(b).disabled = !current;
  $('solveScrambleBox').hidden = !current;
  if (url) URL.revokeObjectURL(url);
  if (!current) { url = null; player.removeAttribute('src'); view = 'saved'; showTabs(); $('summary').textContent = 'No solves yet.'; $('moves').replaceChildren(); $('stages').replaceChildren(); draw($('cube').getContext('2d'), solved()); return; }
  // A page left open during an update kept this inside the result, where nothing used it.
  const kept = !current.seen && current.readings?.model?.seen;
  if (kept?.length) { keepSeen(current, kept.map(f => ({ ...f, t: f.t + current.offset }))); delete current.readings.model.seen; await store.save(current); }
  $('solves').value = current.id; from = current.startState || applyAll(solved(), parse(current.scramble)); selected = -1;
  $('solveScramble').textContent = current.scramble;
  // Different when the solve began with "use my cube as it is".
  $('scrambleNote').hidden = applyAll(solved(), parse(current.scramble)).join() === Array.from(from).join();
  url = URL.createObjectURL(current.video); player.src = url;
  // Recorded WebM has no duration until the end has been visited; without it seeking fails.
  player.onloadedmetadata = () => { if (player.duration === Infinity) { player.currentTime = 1e7; player.ontimeupdate = () => { player.ontimeupdate = null; player.currentTime = 0; }; } };
  refresh();
}
const turnsIn = ms => ms.filter(m => !isRotation(m.move)).length; // turning the whole cube is not a turn
function refresh() {
  showTabs();
  const ms = shown(), names = ms.map(m => m.move), ok = isSolved(applyAll(from, names)), d = current.detected;
  $('summary').textContent = `${current.time.toFixed(2)} s · ${turnsIn(ms)} turns · ${(turnsIn(ms) / current.time).toFixed(1)} turns/s · `
    + (current.sawSolved ? 'camera saw the cube solved' : 'camera did not confirm the solve') + ' · '
    + (ok ? 'these turns solve the scramble' : 'these turns do NOT solve the scramble yet, so some are wrong or missing')
    + (view === 'saved' ? ` · live tracking fit ${Math.round(d.agreement * 100)}% of ${current.sightings.length} face readings` : '');
  $('moves').replaceChildren(...ms.map((m, i) => {
    const b = document.createElement('button');
    b.textContent = m.move; b.dataset.spin = isRotation(m.move); b.title = `${m.t.toFixed(2)} s${m.guessed ? ' (guessed)' : ''}`; b.onclick = () => select(i); return b;
  }));
  const st = ok && stages(from, names), at = i => (i ? ms[i - 1].t : current.startAt);
  $('stages').innerHTML = st ? '<table><tr><th>Stage</th><th>Time</th><th>Turns</th></tr>' + st.map(([n, a, b]) => `<tr><td>${n}</td><td>${(at(b) - at(a)).toFixed(2)}</td><td>${turnsIn(ms.slice(a, b))}</td></tr>`).join('') + '</table>' : '';
  $('side').textContent = !current.seen ? 'The cube is shown with white on top and green in front. Run Trained model once to see it the way you held it.'
    : view === 'saved' && !current.held ? 'Your edited turns are kept as you wrote them, so this cube starts with white on top and green in front.'
      : 'The cube is shown from your side and tilts the way yours did. Dashed x, y and z are whole-cube rotations, not turns.';
  paint();
}
function select(i) {
  selected = Math.max(-1, Math.min(shown().length - 1, i)); player.pause();
  player.currentTime = selected < 0 ? 0 : Math.max(0, shown()[selected].t + 0.001 - current.offset); paint();
}
function paint() {
  if (!current) return;
  const t = selected >= 0 ? shown()[selected].t : clock(), ms = shown();
  let s = from, turning;
  ms.forEach((m, i) => {
    const p = (t - m.t) / (isRotation(m.move) ? 0.25 : 0.12) + 1; // animate the moment leading up to each turn
    if (p >= 1) s = apply(s, m.move); else if (p > 0 && !turning) turning = { move: m.move, progress: p };
    const e = $('moves').children[i];
    if (e) e.className = [i === selected ? 'now' : p >= 1 ? 'past' : '', m.guessed ? 'guess' : ''].join(' ');
  });
  draw($('cube').getContext('2d'), s, turning, tiltAt(t));
}
(function loop() { if (!$('review').hidden && !player.paused) { selected = -1; paint(); } requestAnimationFrame(loop); })();
player.onseeked = paint;
player.onseeking = () => { if (current && selected >= 0 && Math.abs(player.currentTime - Math.max(0, shown()[selected].t - current.offset)) > 0.05) selected = -1; };

async function change(fn) {
  if (view !== 'saved') return;
  let typed = [];
  try { typed = parse($('edit').value); } catch (e) { $('summary').textContent = e.message; return; }
  const next = fn([...current.moves], typed);
  if (!next) return;
  current.moves = next.sort((a, b) => a.t - b.t); selected = -1; $('edit').value = '';
  await store.save(current); refresh();
}
$('insert').onclick = () => change((ms, typed) => typed.length ? [...ms, ...typed.map((move, i) => ({ move, t: clock() + i * 0.01 }))] : null);
$('replace').onclick = () => change((ms, typed) => { if (selected < 0 || !typed.length) return null; const t = ms[selected].t; ms.splice(selected, 1, ...typed.map((move, i) => ({ move, t: t + i * 0.01 }))); return ms; });
$('erase').onclick = () => change(ms => { if (selected < 0) return null; ms.splice(selected, 1); return ms; });
$('setAll').onclick = () => change((ms, typed) => typed.length ? typed.map((move, i) => ({ move, t: ms.length === typed.length ? ms[i].t : current.startAt + current.time * (i + 1) / typed.length })) : null);
$('solves').onchange = e => openReview(+e.target.value);
$('export').onclick = () => {
  const { video, ...data } = current, ext = video.type.includes('mp4') ? 'mp4' : video.type.includes('quicktime') ? 'mov' : 'webm';
  for (const [blob, name] of [[video, `solve-${current.id}.${ext}`], [new Blob([JSON.stringify(data)], { type: 'application/json' }), `solve-${current.id}.json`]]) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
};
let armed = 0; // second click within 3 s confirms
$('remove').onclick = async () => {
  if (Date.now() - armed > 3000) { armed = Date.now(); $('remove').textContent = 'Click again to delete'; setTimeout(() => { $('remove').textContent = 'Delete solve'; }, 3000); return; }
  armed = 0; await store.remove(current.id); openReview();
};

// ---------- reader versions: run on this computer, in the local server ----------
const VERSIONS = {
  saved: ['Saved turns', 'The turns kept with this solve. You can edit them here.'],
  step: ['Step by step', 'Turns a simulated cube along with yours: tries each possible turn, compares it with what the camera sees, keeps the best and carries on.'],
  model: ['Trained model', 'A model trained on simulated cubes reads the colours, then a search works from the scramble and from the solved cube.'],
  fit: ['3D fit', 'Fits a 3D cube to every frame, reads whichever pieces are visible, then searches from both ends.'],
};
let reading = false, stopping = false;
const readings = () => ({ ...(current?.reading ? { fit: current.reading } : {}), ...current?.readings }); // `reading` is from an older page
const heldTurns = new WeakMap(); // a reading's turns -> the same turns as the solver made them
function held(solve, moves) {
  if (!solve.seen || !moves.length) return moves;
  if (!heldTurns.has(moves)) heldTurns.set(moves, asHeld(moves, solve.seen));
  return heldTurns.get(moves);
}
const shown = () => (view === 'saved' ? current.moves : held(current, readings()[view]?.moves || []));
let tilting = {};
function tiltAt(t) { // how the real cube was tilted at that moment, if this list of turns says how it was held
  const moves = shown(); if (!current.seen || !moves.length || (view === 'saved' && !current.held)) return;
  if (tilting.moves !== moves || tilting.seen !== current.seen) tilting = { moves, seen: current.seen, at: tilts(moves, current.seen) };
  return tilting.at(t);
}
/** Keeps how the cube was held. The saved turns change too, unless they were edited. */
function keepSeen(solve, seen) {
  solve.seen = seen;
  if (!solve.held && JSON.stringify(solve.moves) === JSON.stringify(solve.detected.moves)) { solve.moves = asHeld(solve.moves, seen); solve.held = true; }
}
function showTabs() {
  const all = readings(), r = all[view], ran = view !== 'saved' && r;
  $('versions').replaceChildren(...Object.entries(VERSIONS).map(([id, [name]]) => {
    const b = document.createElement('button'), s = document.createElement('small'), x = all[id]; b.textContent = name; b.className = id === view ? 'on' : ''; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', id === view); b.disabled = !current;
    s.textContent = !current ? '' : id === 'saved' ? `${turnsIn(current.moves)} turns` : !x ? 'not run yet' : x.error ? 'failed' : !x.moves.length ? 'found nothing' : x.joined ? `✓ full solve, ${turnsIn(held(current, x.moves))} turns` : `${turnsIn(held(current, x.moves))} turns, with a gap`;
    b.append(s); b.onclick = () => { view = id; selected = -1; refresh(); }; return b;
  }));
  $('about').textContent = VERSIONS[view][1] + (ran && r.took ? ` Took ${r.took} s.` : '') + (view === 'saved' ? '' : ' Some turns may be wrong.');
  $('editing').hidden = view !== 'saved'; $('runOne').hidden = view === 'saved'; $('useThese').hidden = !(ran && r.moves?.length);
  $('runOne').disabled = $('runAll').disabled = reading || !current; $('cancelRead').hidden = !reading; $('cancelRead').disabled = stopping;
  const g = $('gap'); g.hidden = !ran || (r.joined && !r.error);
  if (!g.hidden) g.textContent = r.error ? `This version failed: ${r.error}` : !r.moves.length ? 'This version could not find any turns in this video.' : `Not worked out: ${r.startTo.toFixed(1)} s to ${r.endFrom.toFixed(1)} s. The 3D cube is wrong after that gap, because turns are missing.`;
}
async function runVersions(ids) {
  if (reading || !current) return;
  const solve = current, note = t => { $('readerStatus').textContent = t; }, shift = m => ({ ...m, t: m.t + solve.offset }); reading = true; showTabs();
  try {
    note('Sending the video to the reader on this computer…');
    const r = await fetch(`/reader?versions=${ids}`, { method: 'POST', headers: { 'X-Start-State': Array.from(from).join('') }, body: solve.video });
    if (!r.ok) throw new Error(await r.text());
    for (const have = new Set(); ;) {
      await new Promise(ok => setTimeout(ok, 1000));
      const j = await (await fetch('/reader')).json();
      for (const [id, q] of Object.entries(j.results || {})) {
        if (have.has(id) || q.took === undefined) continue;
        have.add(id);
        const { seen, ...rest } = q, done = q.error ? q : { ...rest, moves: q.moves.map(shift), start: q.start.map(shift), end: q.end.map(shift), startTo: q.startTo + solve.offset, endFrom: q.endFrom + solve.offset };
        // Edits made while this was running must survive, so add the result to the newest copy.
        const now = current?.id === solve.id ? current : (await store.all()).find(s => s.id === solve.id);
        if (!now) throw new Error('that solve was deleted');
        if (seen?.length) keepSeen(now, seen.map(shift));
        now.readings = { ...now.readings, [id]: done }; await store.save(now);
        if (now === current) { if (view === id || seen) { selected = -1; refresh(); } else showTabs(); }
      }
      if (j.error) throw new Error(j.error);
      if (j.cancelled) { if (j.done) throw new Error('cancelled'); note('Cancelling…'); continue; }
      if (j.done) break;
      note(`${j.current ? VERSIONS[j.current][0] + ': ' : ''}${j.stage}… ${Math.floor(j.seconds / 60)}:${String(j.seconds % 60).padStart(2, '0')} so far. Keep this page open.`);
    }
    note('Finished.');
  } catch (e) { note(e.message === 'cancelled' ? 'Cancelled. Versions that had finished are kept.' : `The reader stopped: ${e.message}`); } finally { reading = false; showTabs(); }
}
$('cancelRead').onclick = async () => {
  stopping = true; showTabs(); $('readerStatus').textContent = 'Cancelling…';
  try { await fetch('/reader', { method: 'DELETE' }); } catch (e) { $('readerStatus').textContent = `Could not cancel: ${e.message}`; } finally { stopping = false; showTabs(); }
};
/** A read goes on when the page is reloaded. Its result has no solve to go to any more, but it can be cancelled. */
async function findLeftover() {
  if (reading) return;
  const ask = async () => { try { return await (await fetch('/reader')).json(); } catch { return { done: true }; } };
  let j = await ask(); if (reading || j.done !== false) return;
  reading = true; showTabs();
  while (j.done === false) { $('readerStatus').textContent = j.cancelled ? 'Cancelling…' : 'A read from before this page was reloaded is still running. Cancel it to start another.'; await new Promise(ok => setTimeout(ok, 1000)); j = await ask(); }
  reading = false; $('readerStatus').textContent = j.cancelled ? 'Cancelled.' : 'The earlier read has ended.'; showTabs();
}
$('runOne').onclick = () => runVersions([view]);
$('runAll').onclick = () => runVersions(['step', 'model', 'fit']);
$('useThese').onclick = async () => { // the saved turns may hold edits, so ask for a second click
  if ($('useThese').dataset.armed !== view) { $('useThese').dataset.armed = view; $('useThese').textContent = 'Click again to replace your saved turns'; setTimeout(() => { delete $('useThese').dataset.armed; $('useThese').textContent = 'Use these turns'; }, 3000); return; }
  current.moves = shown().map(m => ({ ...m })); current.held = !!current.seen; view = 'saved'; selected = -1; await store.save(current); refresh();
};

// ---------- wiring ----------
function show(view) {
  if (!$('learn').hidden && view !== 'learn') leaveLearn();
  $('timer').hidden = view !== 'timer'; $('review').hidden = view !== 'review'; $('learn').hidden = view !== 'learn'; $('tabLearn').classList.toggle('on', view === 'learn');
  $('tabTimer').classList.toggle('on', view === 'timer'); $('tabReview').classList.toggle('on', view === 'review');
  if (view !== 'review') player.pause();
}
setUpLearn({ stream: () => stream, start: () => startCamera(), busy: on => { mode = on ? 'learning' : 'idle'; } });
$('tabLearn').onclick = () => { if (mode === 'idle' && $('learn').hidden) { show('learn'); openLearn(); } };
$('tabTimer').onclick = () => show('timer');
$('tabReview').onclick = () => { if (mode === 'idle') { openReview(current?.id); findLeftover(); } };
$('newScramble').onclick = newScramble;
$('recheck').onclick = () => { check = new ScrambleCheck(moves0); start = check.state; showChecks(); };
$('useCube').onclick = () => { // the camera read a valid cube, so track from what it really is
  if (mode !== 'idle' || !check.result?.state) return;
  start = check.result.state; check.result = { kind: 'ok' }; showChecks(); check.accepted = true;
  $('verdict').textContent = '✓ Using your cube as it is. Ready to solve!';
};
$('startCam').onclick = () => startCamera();
$('device').onchange = e => startCamera(e.target.value);
$('scan').onclick = () => { if (mode === 'scanning') { stopScan(); showChecks(); say('Scan cancelled.'); } else if (mode === 'idle') beginScan(); };
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) analyseFile(f); };
const press = () => { if (mode === 'solving') finish(); else if (mode === 'idle' && stream) begin(); };
$('go').onclick = press;
document.addEventListener('keydown', e => {
  if (e.target.matches('input, select')) return;
  if (!$('learn').hidden) learnKey(e);
  else if (!$('timer').hidden) {
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) press(); }
    if (e.code === 'Escape' && mode === 'scanning') $('scan').click();
  } else if (current && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    const at = selected >= 0 ? selected : shown().findLastIndex(m => m.t <= clock());
    select(at + (e.code === 'ArrowRight' ? 1 : -1));
  }
});
document.addEventListener('keyup', e => { if (e.code === 'Space' && (!$('timer').hidden || !$('learn').hidden) && !e.target.matches('input, select')) e.preventDefault(); });
newScramble();
