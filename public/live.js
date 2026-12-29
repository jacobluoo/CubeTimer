// Sends the frames of a solve to the reader on this computer while the solve is going on.
const APART = 0.027; // seconds: at most about 30 frames per second, which is what a good graphics card keeps up with
const BATCH = 8, W = 640, H = 360;

/** start() => id, send(id, times, frames) => { solved }, finish(id) => turns. Frames wait here while a request is under way,
 *  so a slow reader gets several at once. Beyond `limit` waiting frames (about 1 MB each) new ones are dropped and counted. */
export function createLive({ start, send, finish, onSolved = () => {}, onError = () => {}, onStatus = () => {}, limit = 150 }) {
  const queue = []; let last = -1, error = null, heard = false, sending = null;
  const fail = e => { if (error) return; error = e; queue.length = 0; onError(e); };
  const id = start(); id.catch(fail);
  async function pump() {
    try {
      const n = await id;
      while (queue.length && !error) {
        const list = queue.splice(0, BATCH), status = await send(n, list.map(f => f.t), list.map(f => f.pixels)), { solved } = status;
        onStatus(status);
        if (solved != null && !heard) { heard = true; onSolved(solved); }
      }
    } catch (e) { fail(e); }
    sending = null;
  }
  const self = {
    dropped: 0,
    /** Before the solve only the present matters: skip frames rather than fall behind. */
    waiting: false,
    get ok() { return !error; },
    /** Whether a frame at this time is needed; ask before taking the picture. */
    wants: t => !error && t - last >= APART && !(self.waiting && queue.length >= 3),
    add(t, pixels) { if (error) return; last = t; if (queue.length >= limit) { self.dropped++; return; } queue.push({ t, pixels }); sending ??= pump(); },
    /** Sends nothing more; gives the id, for telling the server. */
    async stop() { error = new Error('stopped'); queue.length = 0; return id; },
    /** Waits until every frame has been read, then asks for the turns. until(): leave out frames after this time, if any. */
    async finish(until = () => undefined) { while (sending) await sending; if (error) throw error; return finish(await id, until()); },
  };
  return self;
}

/** The clock stops when the cube is first seen solved, which can be late. Once all turns are known, an earlier frame may turn out to show it too. */
export const endTime = (seen, { joined, solvedAt }) => (joined && solvedAt != null && seen - solvedAt > 0.1 ? solvedAt : seen);

async function post(query, { body, headers } = {}) {
  const r = await fetch(`/live?${query}`, { method: 'POST', headers: { 'X-Live': '1', ...headers }, body }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `the server answered ${r.status}`);
  return j;
}
export const OUTDATED = 'the app was updated while it was running. Stop it with Ctrl+C, run npm start again and reload this page.';
export const warm = () => post('do=warm');
/** follow: { scramble: turns to follow first } or { ready: true } to wait for the first turn; without it the solve has begun. */
export const liveSolve = (state, { follow = {}, ...hooks }) => createLive({
  start: async () => {
    const { id, waits } = await post('do=start', { headers: { 'X-Start-State': Array.from(state).join(''), ...(follow.scramble && { 'X-Scramble': follow.scramble.join(' ') }), ...(follow.ready && { 'X-Ready': '1' }), ...(follow.need && { 'X-Need': String(follow.need) }) } });
    // The page always comes fresh from disk, the server may still be an older one that would start the clock at once.
    if (waits !== (follow.scramble ? 'scramble' : follow.ready ? 'ready' : undefined)) throw new Error(OUTDATED);
    return id;
  },
  send: (id, times, frames) => post(`do=frames&id=${id}`, { body: new Blob(frames), headers: { 'X-Times': times.map(t => t.toFixed(4)).join() } }),
  finish: (id, until) => post(`do=finish&id=${id}${until === undefined ? '' : `&until=${until.toFixed(4)}`}`), ...hooks,
});
export const dropLive = live => { live.stop().then(id => post(`do=drop&id=${id}`)).catch(() => {}); };

/** Where a picture of w x h goes, [x, y, width, height], so that it is not stretched: a squashed cube is read badly. */
export function fit(w, h) { const s = Math.min(W / w, H / h), a = Math.round(w * s), b = Math.round(h * s); return [Math.round((W - a) / 2), Math.round((H - b) / 2), a, b]; }
/** The part of a w x h picture that a box of the reader covers. */
export function onScreen(box, w, h) { const [x, y, a] = fit(w, h), s = w / a; return { x: (box.x - x) * s, y: (box.y - y) * s, w: box.w * s, h: box.h * s }; }
/** Only the faces, found in a w x h picture by their shape, that lie on the cube the reader found. */
export function inside(faces, box, w, h) {
  const b = box && onScreen(box, w, h), edge = b && 0.08 * Math.max(b.w, b.h);
  const on = ([x, y]) => x >= b.x - edge && y >= b.y - edge && x <= b.x + b.w + edge && y <= b.y + b.h + edge;
  return Object.assign(b ? faces.filter(f => f.cells.every(on)) : [], { shapes: faces.shapes });
}
/** Asks the reader where the cube is, a few times a second; box() is null when it saw none lately. */
export function cubeFinder() {
  let box = null, at = -1e9, asked = -1e9, busy = false, pause = -1e9; const self = {
    get ok() { return performance.now() > pause; }, // after a failure, do without it for a while
    box: () => (performance.now() - at < 600 ? box : null),
    async look(video, need) {
      const now = performance.now(); if (busy || !self.ok || now - asked < 100) return; busy = true; asked = now;
      try { const r = await post('do=find', { body: new Blob([grab(video)]), headers: { 'X-Need': String(need) } }); if (r.box) { box = r.box; at = performance.now(); } } catch { pause = performance.now() + 5000; } finally { busy = false; }
    },
  };
  return self;
}
let ctx;
/** The current picture at the size the reader works with. */
export function grab(video) {
  if (!ctx) { const c = document.createElement('canvas'); c.width = W; c.height = H; ctx = c.getContext('2d', { willReadFrequently: true }); }
  ctx.clearRect(0, 0, W, H); ctx.drawImage(video, ...fit(video.videoWidth, video.videoHeight)); return ctx.getImageData(0, 0, W, H).data;
}
