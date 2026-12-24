// Solves (including video) live in this browser's IndexedDB; nothing is uploaded.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('cube-timer', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('solves', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const tx = db.transaction('solves', mode), req = fn(tx.objectStore('solves'));
      tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error);
    });
  } finally { db.close(); }
}
export const save = solve => run('readwrite', s => s.put(solve));
export const all = () => run('readonly', s => s.getAll());
export const remove = id => run('readwrite', s => s.delete(id));
