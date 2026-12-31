import { FACES, solved, applyAll, apply, parse, scramble, isSolved } from './cube.js';
import { COLOUR_NAMES, DEFAULT_COLOURS, createFinder, references } from './vision.js';
import { ScrambleCheck } from './check.js';
import { Scan, coloursAfter, sortColours } from './scan.js';
import { draw, dragLook, USUAL_LOOK } from './render.js';
import * as store from './store.js';
import { modelTurns, takeModel } from './turns.js';
import { cubeFinder, dropLive, endTime, grab, inside, liveSolve, onScreen, OUTDATED, warm } from './live.js';
import { learnKey, leaveLearn, openLearn, setUpLearn } from './learn.js';
import { isRotation, tilts } from './held.js';
import { steps } from './steps.js';
import { crossHint } from './cross.js';
import { ollHint, pairHint, pairsSolved, pllHint, stateBefore } from './suggest.js';

const $ = id => document.getElementById(id);
const CSS = ['#f4f4f4', '#e0414f', '#25b564', '#f5d90a', '#ff8a35', '#4b86ee'];
const say = text => { $('status').textContent = text; };

let mode = 'idle'; // idle | scanning | solving | busy | learning (recording on the Learn tab)
let start, moves0, check;
let colours = JSON.parse(localStorage.getItem('scannedColours') || 'null') || DEFAULT_COLOURS;
let refs = references(colours);

// ---------- scramble ----------
function newScramble() {
  stopFollow(); moves0 = scramble(); start = applyAll(solved(), moves0); showScramble();
  check = new ScrambleCheck(moves0); showChecks();
}
/** step: turns already made (none given: not following). wrong: a turn that does not belong there. */
function showScramble(step = -1, wrong = null) {
  $('scramble').replaceChildren(...moves0.flatMap((m, i) => {
    const e = document.createElement('span'); e.textContent = m; e.className = i < step ? 'done' : i === step ? (wrong ? 'wrong' : 'next') : ''; return i ? [' ', e] : [e];
  }));
  showNet(step, wrong);
}
/** The whole cube unfolded, as it should look now. A sticker that differs has a dot in the colour it has instead. */
function showNet(step = -1, wrong = null) {
  const following = step >= 0 && step < moves0.length, want = applyAll(solved(), following ? moves0.slice(0, step) : moves0);
  let has = want;
  if (step >= 0) { if (wrong) has = apply(want, wrong); }
  else if (check?.result && !check.ok) has = check.faces.flatMap(f => f.seen);
  const differs = want.some((c, i) => c !== has[i]);
  $('net').replaceChildren(...[...FACES].map((name, f) => {
    const face = document.createElement('div'); face.className = 'grid'; face.style.gridArea = name;
    for (let i = f * 9; i < f * 9 + 9; i++) {
      const e = document.createElement('i'); e.style.background = CSS[want[i]]; e.title = `Should be ${COLOUR_NAMES[want[i]]}`;
      if (has[i] !== want[i]) { const dot = document.createElement('b'); dot.style.background = CSS[has[i]]; e.className = 'wrong'; e.title += `, is ${COLOUR_NAMES[has[i]]}`; e.append(dot); }
      face.append(e);
    }
    return face;
  }));
  $('netNote').textContent = (following ? `How the cube should look after ${step} of ${moves0.length} turns.` : 'How the scrambled cube should look.')
    + (differs ? ' Outlined stickers are wrong: the dot is the colour seen there.' : '');
}
function showChecks() {
  showNet();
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
function showBox(box) { // where the trained model sees the cube
  const c = $('overlay'), x = c.getContext('2d'); c.width = live.videoWidth; c.height = live.videoHeight; if (!box) return;
  const b = onScreen(box, c.width, c.height); x.strokeStyle = '#4ade80'; x.lineWidth = c.width / 240; x.strokeRect(b.x, b.y, b.w, b.h);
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
  stopFollow();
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
  warmLive();
}
// ---------- live reader: the trained model follows the solve, in the local server ----------
// How sure the model must be that it sees a cube: before the solve, and while scanning, where one face shown straight on
// looks less like a cube (0: do not ask). During the solve it is always forgiving, because hands cover the cube then.
const SURE = { strict: { follow: 0.97, scan: 0.8 }, normal: { follow: 0.9, scan: 0.55 }, loose: { follow: 0.5, scan: 0 } };
let liveReady = false, finder = null;
async function warmLive() {
  $('liveState').className = ''; $('liveState').textContent = 'Getting the trained model ready…';
  try {
    const { device, ms, waits } = await warm(); if (!waits) throw new Error(OUTDATED); liveReady = true; finder = cubeFinder();
    $('liveState').textContent = `Trained model ready on the ${device === 'gpu' ? 'graphics card' : 'processor'} (${ms} ms per frame). It reads your solve while you do it.`;
  } catch (e) { liveReady = false; finder = null; $('liveState').className = e.message === OUTDATED ? 'alarm' : ''; $('liveState').textContent = `Solves are tracked without the trained model: ${e.message}`; }
}
const liveStopped = e => { $('liveState').className = 'alarm'; $('liveState').textContent = `The trained model is not running: ${e.message}`; };
/** s: when the cube was solved, on the clock of the frames. */
function sawSolved(reader, s) { const t = s - (rec?.began - rec?.t0) / 1000; if (rec?.live !== reader || !(t > 2)) return; if (mode === 'solving') finish(t); else { rec.saw = true; rec.onSaw?.(); } }
function followLive(from) { const l = liveSolve(from, { onSolved: s => sawSolved(l, s), onError: liveStopped }); return l; }

// ---------- hands-free: follow the scramble, start on the first turn ----------
let follow = null, retryAt = 0; // follow: { live, t0, phase, recs }
const inverse = m => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'");
function endRecorder({ r }) { if (r.state !== 'inactive') r.stop(); }
function stopFollow() {
  if (!follow) return;
  const old = follow; follow = null; old.recs.forEach(endRecorder); dropLive(old.live); showScramble();
}
function startFollow() {
  if (check.explained) return;
  if (follow || !liveReady || !$('handsFree').checked || mode !== 'idle' || $('timer').hidden || performance.now() < retryAt) return;
  const mine = follow = { t0: performance.now(), phase: '', recs: [] };
  mine.live = liveSolve(start, {
    follow: { ...(check.ok ? { ready: true } : { scramble: moves0 }), need: SURE[$('sure').value].follow }, onStatus: s => { if (follow === mine) followed(mine, s); }, onSolved: s => sawSolved(mine.live, s),
    onError: e => { liveStopped(e); if (follow === mine) { retryAt = performance.now() + 5000; stopFollow(); } },
  });
  mine.live.waiting = true; showFaces([]); $('sight').textContent = '';
}
function followed(mine, s) {
  showBox(s.box); $('sight').className = s.box ? 'ok' : 'bad'; $('sight').textContent = s.box ? '● Cube found' : '● No cube found. Hold it closer, or set cube detection to Loose.';
  if (s.phase === 'solving') return startByTurn(mine, s.began);
  if (s.phase === 'scramble') {
    showScramble(s.step, s.wrong); $('verdict').className = s.wrong ? 'bad' : '';
    $('verdict').textContent = s.wrong ? `✗ That was ${s.wrong}. Undo it with ${inverse(s.wrong)}.` : s.step >= moves0.length ? 'Scrambled. Show every side of the cube…' : `Following your scramble: ${s.step} of ${moves0.length} turns.`;
    if (!mine.phase) say('Hands-free: start from a solved cube and scramble it in view of the camera, white on top and green in front.');
  } else {
    if (mine.phase !== 'ready') { check.result = { kind: 'ok' }; showChecks(); check.accepted = true; showScramble(moves0.length); }
    if (mine.armed !== s.armed) say(s.armed ? 'Ready. Look at the cube as long as you like: the clock starts on your first turn.' : 'Hold the scrambled cube up to the camera…');
    mine.armed = s.armed;
  }
  mine.phase = s.phase;
}
/** Records while waiting, so that the video has the first turn. Starts afresh now and then to keep a long inspection out of it. */
function recordWaiting({ recs }) {
  const now = performance.now(); if (!recs.length || now - recs.at(-1).at > 15000) recs.push(newRecorder());
  if (recs.length > 1 && now - recs.at(-1).at > 3000) endRecorder(recs.shift());
}
function startByTurn(mine, began) {
  const [video = newRecorder(), ...others] = mine.recs; others.forEach(endRecorder); follow = null; mine.live.waiting = false;
  solving({ ...video, t0: mine.t0, began: mine.t0 + began * 1000, live: mine.live, armed: true });
}
live.addEventListener('loadeddata', () => {
  const tick = () => { live.requestVideoFrameCallback(tick); onLiveFrame(); };
  if (!live.dataset.running) { live.dataset.running = '1'; live.requestVideoFrameCallback(tick); }
});
function onLiveFrame() {
  if (mode === 'busy' && rec?.after) { const t = (performance.now() - rec.t0) / 1000; if (rec.live.wants(t)) rec.live.add(t, grab(live)); return; }
  if (mode === 'busy' || mode === 'learning' || !$('learn').hidden) return;
  startFollow();
  const now = performance.now(), reader = mode === 'solving' ? rec.live : mode === 'idle' ? follow?.live : null;
  if (reader?.ok) { // leaves out the older face finder: it would cost frames
    const t = (now - (follow ?? rec).t0) / 1000; if (reader.wants(t)) reader.add(t, grab(live));
    if (mode === 'solving') $('clock').textContent = ((now - rec.began) / 1000).toFixed(2); else if (follow.phase === 'ready') recordWaiting(follow);
    return;
  }
  let faces = look(live); const need = SURE[$('sure').value].scan;
  if (finder?.ok && need) { finder.look(live, need); faces = inside(faces, finder.box(), work.width, work.height); } // the shapes alone can be fingers or tiles
  showFaces(faces); showSight(faces);
  if (mode === 'scanning') {
    if (scan.add(faces)) { if (scan.done) endScan(); else askFace(); }
    else if (scan.same >= 0 && faces.length) $('scanHint').textContent = `Already have ${COLOUR_NAMES[scan.same]}. Turn to the next face.`;
    else $('scanHint').textContent = 'Face it straight at the camera and hold still.';
  } else if (mode === 'idle') {
    let changed = false;
    if (!check.accepted && !check.explained) for (const f of faces) changed = check.add(f.face, f.grid) || changed;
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
  stopFollow();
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
  check.explained = !check.ok; // stays on screen until "Check again" or another scan
  colours = coloursAfter(check.ok, colours, sorted.colours, names);
  refs = references(colours);
  if (check.ok) localStorage.setItem('scannedColours', JSON.stringify(colours)); // only keep colours known to be right
  showChecks();
  say(check.ok ? 'Colours learned and scramble confirmed. Hold Space, then let go to start.' : 'Scan finished, but it does not match the scramble. See the check on the right. When it is fixed, scan again or press Check again.');
}

// ---------- solve ----------
function newRecorder() {
  const type = ['video/webm;codecs=h264', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
  const chunks = []; r.ondataavailable = e => chunks.push(e.data); r.start();
  return { r, chunks, at: performance.now() };
}
function begin() {
  stopFollow(); const now = performance.now();
  solving({ ...newRecorder(), t0: now, began: now, live: liveReady ? followLive(start) : undefined });
}
const START = 'Hold to start (Space)';
function dropHold() { clearTimeout(hold?.timer); hold = null; $('clock').className = ''; }
function solving(how) {
  dropHold(); // the first turn can start the clock while Space is held
  rec = { sightings: [], watch: solvedWatcher(), scramble: moves0, start, ...how }; mode = 'solving';
  if (rec.live) { showFaces([]); $('sight').textContent = ''; }
  $('go').textContent = 'Stop (Space)'; $('scan').disabled = $('newScramble').disabled = $('file').disabled = $('device').disabled = true;
  say(check.ok ? `Solving. The clock stops when the camera sees the cube solved, or press Space.${rec.armed ? ' Started too early? Press Esc.' : ''}` : 'Solving. The scramble was not confirmed, so tracking may be wrong.');
}
function idleAgain() {
  mode = 'idle'; $('go').textContent = START;
  $('go').disabled = $('scan').disabled = !stream; $('newScramble').disabled = $('file').disabled = $('device').disabled = false;
}
function cancelSolve() {
  if (rec.live) dropLive(rec.live);
  endRecorder(rec); $('clock').textContent = '0.00'; idleAgain(); say('Solve cancelled, nothing was saved. Put the cube back in the scrambled position, or take a new scramble.');
}
async function finish(time) {
  mode = 'busy';
  const mine = rec, end = (performance.now() - mine.began) / 1000, auto = time !== undefined;
  time ??= end; $('clock').textContent = time.toFixed(2); $('go').disabled = true;
  await new Promise(ok => { mine.r.onstop = ok; mine.r.stop(); });
  if (!auto && mine.live?.ok && !mine.saw) { // stopped by hand, usually before the camera can have seen the solved cube: look a little longer. The time stays.
    say('Stopped. Keep the cube in view for a moment…'); mine.after = true;
    await Promise.race([new Promise(ok => { mine.onSaw = ok; }), new Promise(ok => setTimeout(ok, 1000))]); mine.after = false;
  }
  const video = new Blob(mine.chunks, { type: mine.r.mimeType });
  // The recorder can start well after the clock, so line them up by when they ended. Hands-free, it starts before the clock.
  const lead = end - await duration(video), offset = mine.armed ? lead : Math.max(0, lead);
  await analyse({ ...mine, time, auto, video, offset, byHand: !auto, saw: () => mine.saw, stoppedAt: (mine.began - mine.t0) / 1000 + time });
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
async function analyse({ scramble: scr, start: s0, sightings, time, auto, video, offset, fromFile, byHand = false, saw = () => false, stoppedAt, live: follower }) {
  try {
    say('Working out your turns…');
    let read = null, note = '';
    if (follower) try {
      read = await follower.finish(() => (byHand && !saw() ? stoppedAt : undefined)); // what came after the stop counts only if it showed the solved cube
      note = read.joined ? ` The trained model worked out all turns in ${read.took} s.` : ' The trained model could not work out part of it, see Review.';
      const really = auto ? endTime(time, read) : time;
      if (really < time) { note += ` The clock had stopped late, at ${time.toFixed(2)} s; the cube was already solved at ${really.toFixed(2)} s.`; time = really; $('clock').textContent = time.toFixed(2); }
      if (follower.dropped) note += ` ${follower.dropped} frames were left out because the reader could not keep up.`;
    } catch (e) { note = ` The live reader failed (${e.message}). Reading the video instead.`; }
    const result = read?.moves.length ? { moves: read.moves, by: 'model' } : await track(s0, sightings, Math.max(time, 0.1));
    // An uploaded video has no Start press, so its time runs from the first turn.
    const startAt = fromFile ? result.moves[0]?.t ?? 0 : 0;
    const solve = {
      id: Date.now(), scramble: scr.join(' '), startState: Array.from(s0), time: Math.max(time - startAt, 0.01), startAt, offset, sawSolved: auto || !!saw(), byHand, sightings, video, colours,
      detected: result, moves: result.moves,
    };
    if (read) { const { seen, ...rest } = read; takeModel(solve, rest, seen); }
    await store.save(solve);
    newScramble(); await openReview(solve.id);
    say(`Solve saved.${note}`); $('readerStatus').textContent = note.trim();
    if (!read) readVideo(); // goes on by itself; Review shows the older tracking until it is done
  } catch (e) { say(`Could not process that solve: ${e.message}`); } finally { idleAgain(); }
}
async function analyseFile(file) {
  if (mode !== 'idle') return;
  stopFollow(); mode = 'busy'; $('go').disabled = $('newScramble').disabled = $('file').disabled = true;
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
const UNDO = 'Undo my edits';
let current, from, selected = -1, url;
let turnButtons = [], stepRows = []; // turnButtons: for each turn, its buttons
// stepRows: { row, from, to (turns), start, end (on the solve's clock) }
let trying = null; // a suggestion shown on the cube in place of your solve: { state, moves, buttons, done: turns made }
let jumped = null; // the video time of the last step jumped to
const clock = () => player.currentTime + current.offset; // video position on the solve's clock
const lead = () => Math.max(0, -current.offset - 0.5); // where the solve begins in the video
const spot = () => (selected < 0 ? jumped ?? lead() : Math.max(0, current.moves[selected].t + 0.001 - current.offset)); // the video time of the selected turn or step
async function openReview(id) {
  show('review');
  const list = (await store.all()).reverse();
  $('solves').replaceChildren(...list.map(s => new Option(`${new Date(s.id).toLocaleString()} — ${s.time.toFixed(2)} s`, s.id)));
  current = list.find(s => s.id === id) || list[0];
  for (const b of ['export', 'remove', 'insert', 'replace', 'erase', 'setAll']) $(b).disabled = !current;
  $('solveScrambleBox').hidden = !current;
  if (url) URL.revokeObjectURL(url);
  if (!current) { url = null; player.removeAttribute('src'); showReader(); $('summary').textContent = 'No solves yet.'; $('moves').replaceChildren(); paint(); return; }
  $('solves').value = current.id; from = current.startState || applyAll(solved(), parse(current.scramble)); selected = -1; jumped = trying = null;
  // Solves from before the model's turns were used by themselves.
  const old = current.readings?.model;
  if (old?.moves && current.detected.by !== 'model') { const { seen, ...rest } = old; current.startState ??= Array.from(from); takeModel(current, rest, current.seen ? null : seen?.map(f => ({ ...f, t: f.t + current.offset }))); await store.save(current); }
  $('solveScramble').textContent = current.scramble;
  // Different when the solve began with "use my cube as it is".
  $('scrambleNote').hidden = applyAll(solved(), parse(current.scramble)).join() === Array.from(from).join();
  url = URL.createObjectURL(current.video); player.src = url;
  // Recorded WebM has no duration until the end has been visited; without it seeking fails.
  // A turn may be clicked before that is done, so go to where the page is by then.
  const go = () => { player.currentTime = spot(); };
  player.ontimeupdate = null; player.onloadedmetadata = () => { if (player.duration === Infinity) { player.currentTime = 1e7; player.ontimeupdate = () => { player.ontimeupdate = null; go(); }; } else go(); };
  refresh();
}
const turnsIn = ms => ms.filter(m => !isRotation(m.move)).length; // turning the whole cube is not a turn
function refresh() {
  showReader();
  const ms = current.moves, names = ms.map(m => m.move), ok = isSolved(applyAll(from, names)), d = current.detected;
  $('summary').textContent = `${current.time.toFixed(2)} s · ${turnsIn(ms)} turns · ${(turnsIn(ms) / current.time).toFixed(1)} turns/s · `
    + (current.sawSolved ? 'camera saw the cube solved' : current.byHand ? 'stopped by hand' : 'camera did not confirm the solve') + ' · '
    + (ok ? 'these turns solve the scramble' : 'these turns do NOT solve the scramble yet, so some are wrong or missing')
    + (d.by === 'model' ? '' : ` · tracked without the trained model, fits ${Math.round(d.agreement * 100)}% of ${current.sightings.length} face readings`);
  turnButtons = [];
  showSteps(steps(from, names), (i, move = ms[i].move) => { // a turn shared by two steps has a button in both
    const b = document.createElement('button'), m = ms[i]; (turnButtons[i] ??= []).push(b);
    b.textContent = move; b.dataset.spin = isRotation(m.move); b.title = `${m.t.toFixed(2)} s${m.guessed ? ' (guessed)' : ''}`; b.onclick = () => select(i); return b;
  });
  paint();
}
const sideText = () => (trying ? `The cube shows a suggestion (${trying.title}), after ${trying.done} of ${trying.moves.length}, starting with ${trying.hold}. ← → to step. Click one of your own turns or times to go back.`
  : !current.seen ? 'The cube is shown with white on top and green in front. Only the trained model can tell how you held it.'
    : !current.held ? 'Your edited turns are kept as you wrote them, so this cube starts with white on top and green in front.'
      : 'The cube is shown from your side and tilts the way yours did. Dashed x, y and z are whole-cube rotations, not turns.');
/** The turns, one row for each step. In one plain row (list: null) while they do not solve the scramble. */
function showSteps(list, button) {
  stepRows = []; trying = null; $('moves').classList.toggle('moves', !list);
  if (!list) { $('moves').replaceChildren(...current.moves.map((_, i) => button(i))); return; }
  const ms = current.moves, end = i => (i > 0 ? Math.max(current.startAt, ms[i - 1].t) : current.startAt);
  const at = p => (Number.isInteger(p) ? end(p) : Math.max(end(p - 0.5), end(p + 0.5) - 0.1)); // a step starts when the one before it ends, maybe halfway through a turn
  const make = (tag, className, ...inside) => { const e = document.createElement(tag); e.className = className; e.append(...inside); return e; };
  const size = own => { const a = own[0].from, b = own.at(-1).to, n = turnsIn(own.flatMap(s => s.turns).filter(m => !m.unseen)); return `${(at(b) - at(a)).toFixed(2)} s · ${n} turn${n === 1 ? '' : 's'}`; };
  $('moves').replaceChildren(...['Cross', 'F2L', 'OLL', 'PLL'].map(phase => {
    const own = list.filter(s => s.phase === phase); if (!own.length) return '';
    return make('div', 'phase', make('h3', '', phase, make('small', '', size(own))), ...own.flatMap(step => {
      const { name, from: a, to: b, turns } = step, start = at(a), first = turns.find(m => !m.unseen && !isRotation(m.move)), pause = first ? ms[first.i].t - start : 0;
      const shown = turns.map(m => { if (!m.unseen) return button(m.i, m.move); const e = make('span', 'unseen', m.move); e.title = 'Cancels with the same turn in the other step, so it was not recorded'; return e; });
      const jump = make('button', 'jump', `▶ ${start.toFixed(1)}`); jump.title = `Jump to the start of: ${name}`; jump.onclick = () => jumpTo(start);
      const row = make('div', 'step', jump, make('b', '', phase === 'Cross' ? capital(`${COLOUR_NAMES[step.colour]} ${name.toLowerCase()}`) : name, ...(phase === 'F2L' ? [make('small', '', pairsSolved(stateBefore(from, list, step), step).map(pairName).join(', '))] : [])), make('div', 'moves', ...shown), make('small', '', !turns.length ? '' : size([step]) + (pause >= 0.3 ? ` · ${pause.toFixed(1)} s pause` : '')));
      stepRows.push({ row, from: a, to: b, start, end: at(b) }); return phase === 'Cross' || phase === 'F2L' ? [row, suggest(list, [step], make)] : [row];
    }), ...(phase === 'OLL' || phase === 'PLL' ? [suggest(list, own, make)] : []));
  }));
}
const capital = text => text[0].toUpperCase() + text.slice(1);
const turnsText = n => `${n} turn${n === 1 ? '' : 's'}`, pairName = colours => `${colours.map(c => COLOUR_NAMES[c]).join('-')} pair`;
/** What could have been better, under your own steps: the row for one step (or a whole phase), or ''. */
function suggest(list, own, make) {
  const step = own[0], before = stateBefore(from, list, step);
  if (step.phase === 'Cross') {
    const hint = crossHint(from, step), colour = COLOUR_NAMES[step.colour]; if (!hint) return '';
    const more = hint.used - hint.moves.length; if (more <= 0) return make('p', 'hint', `Your ${colour} cross was as short as it can be.`);
    return showHint({ ...hint, spin: hint.spin ? [hint.spin] : [], title: `Shortest ${colour} cross`, note: `you used ${more} more${step.name === 'Cross' ? '' : ', but also solved a pair'}` }, make);
  }
  if (step.phase === 'F2L') {
    const hint = pairHint(before, step); if (!hint) return '';
    const other = hint.kind === 'other pair'; return showHint({ ...hint, title: `${other ? 'Easier first' : 'Shorter'}: ${pairName(hint.colours)}`, note: `you used ${hint.used}${other ? ' on yours' : ''}` }, make);
  }
  const hint = (step.phase === 'OLL' ? ollHint : pllHint)(before, own); if (!hint) return '';
  return showHint({ ...hint, title: `${hint.kind === 'one' ? 'In one' : 'Shorter'}: ${hint.name}`, note: `you used ${hint.used}${hint.kind === 'one' ? ` in ${hint.algorithms} algorithms` : ''}` }, make);
}
/** A suggestion whose turns can be tried on the cube. state: the cube after `spin`, which is how to hold it first. */
function showHint({ title, spin, state, moves, note }, make) {
  const hold = `${COLOUR_NAMES[state[31]]} on the bottom, ${COLOUR_NAMES[state[22]]} in front`;
  const buttons = moves.map((m, i) => { const b = make('button', '', m); b.onclick = () => tryOut(i + 1); return b; });
  const tryOut = done => { trying = { state, moves, buttons, title, hold, done: Math.max(0, Math.min(moves.length, done)), go: tryOut }; selected = -1; player.pause(); paint(); };
  const show = make('button', 'jump', 'Try it'); show.title = 'Show this on the cube, from the start'; show.onclick = () => tryOut(0);
  return make('div', 'step hint', show, make('b', '', title), make('div', 'moves', ...spin.map(m => make('span', 'spin', m)), ...buttons),
    make('small', '', `${turnsText(turnsIn(moves.map(move => ({ move }))))} · ${note}`), make('small', 'hold', `${spin.length ? `After ${spin.join(' ')}, hold` : 'Hold'} it with ${hold}.`));
}
function jumpTo(t) {
  trying = null; selected = -1; jumped = Math.max(0, t + 0.001 - current.offset); player.pause();
  player.currentTime = jumped; paint();
}
function select(i) {
  trying = null;
  selected = Math.max(-1, Math.min(current.moves.length - 1, i)); player.pause();
  player.currentTime = spot(); paint();
}
let eyes = USUAL_LOOK; // where you look at the cube from; dragging it changes this
function paint() {
  if (!current) return draw($('cube').getContext('2d'), solved(), null, null, eyes);
  $('side').textContent = sideText();
  for (const b of document.querySelectorAll('#moves .hint .moves button')) { const i = trying ? trying.buttons.indexOf(b) : -1; b.className = i < 0 || i >= trying.done ? '' : i === trying.done - 1 ? 'now' : 'past'; }
  const t = selected >= 0 ? current.moves[selected].t : clock(), ms = current.moves;
  let s = from, turning;
  ms.forEach((m, i) => {
    const p = (t - m.t) / (isRotation(m.move) ? 0.25 : 0.12) + 1; // animate the moment leading up to each turn
    if (p >= 1) s = apply(s, m.move); else if (p > 0 && !turning) turning = { move: m.move, progress: p };
    for (const e of turnButtons[i] || []) e.className = [i === selected ? 'now' : p >= 1 ? 'past' : '', m.guessed ? 'guess' : ''].join(' ');
  });
  for (const r of stepRows) r.row.classList.toggle('here', selected >= 0 ? selected + 0.5 >= r.from && selected + 0.5 < r.to : t >= r.start && t < r.end);
  if (trying) draw($('cube').getContext('2d'), applyAll(trying.state, trying.moves.slice(0, trying.done)), null, null, eyes); else draw($('cube').getContext('2d'), s, turning, tiltAt(t), eyes);
}
let grabbed; // the pointer's last place while dragging the cube
$('cube').onpointerdown = e => { if (e.button || !e.isPrimary) return; grabbed = e; $('cube').setPointerCapture(e.pointerId); $('cube').classList.add('held'); };
$('cube').onpointermove = e => { if (!e.isPrimary || !$('cube').hasPointerCapture(e.pointerId)) return; const w = $('cube').clientWidth; eyes = dragLook(eyes, (e.clientX - grabbed.clientX) / w, (e.clientY - grabbed.clientY) / w); grabbed = e; paint(); };
$('cube').onlostpointercapture = () => $('cube').classList.remove('held');
$('cube').ondblclick = () => { eyes = USUAL_LOOK; paint(); };
(function loop() { if (!$('review').hidden && !player.paused) { selected = -1; trying = null; paint(); } requestAnimationFrame(loop); })();
player.onseeked = paint;
player.onseeking = () => { trying = null; if (!player.ontimeupdate && current && selected >= 0 && Math.abs(player.currentTime - Math.max(0, current.moves[selected].t - current.offset)) > 0.05) selected = -1; };

async function change(fn) {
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

// ---------- the trained model on a solve's video, in the local server: only when it could not follow the solve live ----------
let reading = false, stopping = false, tilting = {};
function tiltAt(t) { // how the real cube was tilted at that moment, if the turns say how it was held
  const { moves, seen, held } = current; if (!seen || !moves.length || !held) return;
  if (tilting.moves !== moves || tilting.seen !== seen) tilting = { moves, seen, at: tilts(moves, seen) };
  return tilting.at(t);
}
function showReader() {
  const r = current?.readings?.model, own = current && modelTurns(current), mine = own && JSON.stringify(own) !== JSON.stringify(current.moves);
  $('readVideo').hidden = !current || !!r?.moves || reading; $('undoEdits').hidden = !mine; $('cancelRead').hidden = !reading; $('cancelRead').disabled = stopping;
  const g = $('gap'); g.hidden = !r?.moves || r.joined || !!mine;
  if (!g.hidden) g.textContent = !r.moves.length ? 'The trained model could not find any turns in this video.' : `Not worked out: ${r.startTo.toFixed(1)} s to ${r.endFrom.toFixed(1)} s. The 3D cube is wrong after that gap, because turns are missing.`;
}
async function readVideo() {
  if (reading || !current) return;
  const solve = current, startState = Array.from(from), note = t => { $('readerStatus').textContent = t; }, shift = m => ({ ...m, t: m.t + solve.offset }); reading = true; showReader();
  try {
    note('Reading the video with the trained model…');
    const r = await fetch('/reader?versions=model', { method: 'POST', headers: { 'X-Start-State': startState.join('') }, body: solve.video });
    if (!r.ok) throw new Error(await r.text());
    for (;;) {
      await new Promise(ok => setTimeout(ok, 1000));
      const j = await (await fetch('/reader')).json(), q = j.results?.model;
      if (j.error || q?.error) throw new Error(j.error || q.error);
      if (j.cancelled) { if (j.done) throw new Error('cancelled'); note('Cancelling…'); continue; }
      if (!j.done) { note(`${j.stage}… ${Math.floor(j.seconds / 60)}:${String(j.seconds % 60).padStart(2, '0')} so far. Keep this page open.`); continue; }
      if (!q) throw new Error('it gave no answer');
      const { seen, ...rest } = q, done = { ...rest, moves: q.moves.map(shift), start: q.start.map(shift), end: q.end.map(shift), startTo: q.startTo + solve.offset, endFrom: q.endFrom + solve.offset };
      // Edits made while this was running must survive, so add the result to the newest copy.
      const now = current?.id === solve.id ? current : (await store.all()).find(s => s.id === solve.id);
      if (!now) throw new Error('that solve was deleted');
      now.startState ??= startState; takeModel(now, done, seen?.map(shift)); await store.save(now);
      if (now === current) { selected = -1; refresh(); }
      break;
    }
    note('');
  } catch (e) { note(e.message === 'cancelled' ? 'Cancelled.' : `The trained model could not read this video: ${e.message}`); } finally { reading = false; showReader(); }
}
$('readVideo').onclick = readVideo;
$('cancelRead').onclick = async () => {
  stopping = true; showReader(); $('readerStatus').textContent = 'Cancelling…';
  try { await fetch('/reader', { method: 'DELETE' }); } catch (e) { $('readerStatus').textContent = `Could not cancel: ${e.message}`; } finally { stopping = false; showReader(); }
};
/** A read goes on when the page is reloaded. Its result has no solve to go to any more, but it can be cancelled. */
async function findLeftover() {
  if (reading) return;
  const ask = async () => { try { return await (await fetch('/reader')).json(); } catch { return { done: true }; } };
  let j = await ask(); if (reading || j.done !== false) return;
  reading = true; showReader();
  while (j.done === false) { $('readerStatus').textContent = j.cancelled ? 'Cancelling…' : 'A read from before this page was reloaded is still running. Cancel it to start another.'; await new Promise(ok => setTimeout(ok, 1000)); j = await ask(); }
  reading = false; $('readerStatus').textContent = j.cancelled ? 'Cancelled.' : 'The earlier read has ended.'; showReader();
}
let undoArmed = 0; // a second click within 3 s confirms
$('undoEdits').onclick = async () => {
  if (Date.now() - undoArmed > 3000) { undoArmed = Date.now(); $('undoEdits').textContent = 'Click again to undo your edits'; setTimeout(() => { $('undoEdits').textContent = UNDO; }, 3000); return; }
  undoArmed = 0; $('undoEdits').textContent = UNDO; current.moves = modelTurns(current); current.held = !!current.seen; selected = -1; await store.save(current); refresh();
};

// ---------- wiring ----------
function show(view) {
  if (view !== 'timer') stopFollow();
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
$('recheck').onclick = () => { stopFollow(); check = new ScrambleCheck(moves0); start = check.state; showChecks(); };
$('useCube').onclick = () => { // the camera read a valid cube, so track from what it really is
  if (mode !== 'idle' || !check.result?.state) return;
  stopFollow(); start = check.result.state; check.result = { kind: 'ok' }; showChecks(); check.accepted = true;
  $('verdict').textContent = '✓ Using your cube as it is. Ready to solve!';
};
$('handsFree').checked = localStorage.getItem('handsFree') !== 'off';
$('handsFree').onchange = e => { localStorage.setItem('handsFree', e.target.checked ? 'on' : 'off'); e.target.blur(); if (!e.target.checked) { stopFollow(); showChecks(); say('Hands-free is off. Hold Space and let go to start, press it to stop.'); } };
$('sure').value = localStorage.getItem('sure') in SURE ? localStorage.getItem('sure') : 'normal';
$('sure').onchange = e => { localStorage.setItem('sure', e.target.value); e.target.blur(); stopFollow(); };
$('startCam').onclick = () => startCamera();
$('device').onchange = e => startCamera(e.target.value);
$('scan').onclick = () => { if (mode === 'scanning') { stopScan(); showChecks(); say('Scan cancelled.'); } else if (mode === 'idle') beginScan(); };
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) analyseFile(f); };
// Like a competition timer: hold until it is ready, for as long as you like, and the clock starts when you let go. A press stops it.
const HOLD = 550; // milliseconds before it is ready, as on a Stackmat
let hold = null; // { ready, timer, was: what the clock showed }
function press() {
  if (mode === 'solving') { finish(); return; }
  if (mode !== 'idle' || !stream || hold) return;
  const mine = hold = { ready: false, was: $('clock').textContent };
  mine.timer = setTimeout(() => { mine.ready = true; $('clock').className = 'ready'; $('go').textContent = 'Let go to start'; }, HOLD);
  $('clock').textContent = '0.00'; $('clock').className = 'holding'; $('go').textContent = 'Keep holding…';
}
function letGo(start = true) {
  if (!hold) return;
  const { ready, was } = hold; dropHold();
  if (start && ready && mode === 'idle' && !$('timer').hidden) { begin(); return; }
  $('clock').textContent = was; $('go').textContent = START;
  if (start && !ready) say('Let go too early. Hold until the clock turns green, then let go to start.');
}
$('go').onpointerdown = e => { if (e.button) return; $('go').setPointerCapture(e.pointerId); press(); };
$('go').onpointerup = () => letGo(); $('go').onpointercancel = () => letGo(false);
$('go').onclick = e => { if (e.detail) return; if (mode === 'solving') finish(); else if (mode === 'idle' && stream) begin(); }; // Enter and screen readers cannot hold
window.addEventListener('blur', () => letGo(false));
document.addEventListener('keyup', e => { if (e.code === 'Space') letGo(); });
document.addEventListener('keydown', e => {
  if (e.target.matches('input, select')) return;
  if (!$('learn').hidden) learnKey(e);
  else if (!$('timer').hidden) {
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) press(); }
    if (e.code === 'Escape' && mode === 'scanning') $('scan').click();
    if (e.code === 'Escape') { if (hold) letGo(false); else if (mode === 'solving') cancelSolve(); }
  } else if (current && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    if (trying) { trying.go(trying.done + (e.code === 'ArrowRight' ? 1 : -1)); return; }
    const at = selected >= 0 ? selected : current.moves.findLastIndex(m => m.t <= clock());
    select(at + (e.code === 'ArrowRight' ? 1 : -1));
  }
});
document.addEventListener('keyup', e => { if (e.code === 'Space' && (!$('timer').hidden || !$('learn').hidden) && !e.target.matches('input, select')) e.preventDefault(); });
newScramble();
