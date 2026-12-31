// Everything the user saves lives in this IndexedDB database on the phone.
// RULE FOR FUTURE UPDATES: never rename the database, never delete or clear a store
// in onupgradeneeded. Only ever ADD to it.
const NAME = 'workout-tracker';
const VERSION = 1;
export const STORES = ['exercises', 'routines', 'programs', 'workouts', 'meta'];

let conn = null;

function open() {
  if (conn) return conn;
  const p = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES)
        if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); conn = null; };
      db.onclose = () => { conn = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The database is open in another tab.'));
  });
  conn = p;
  p.catch(() => { if (conn === p) conn = null; });
  return p;
}

// iOS sometimes drops the database connection while the app is in the background,
// so every operation gets one retry on a fresh connection.
async function withRetry(job) {
  try { return await job(await open()); }
  catch { conn = null; return job(await open()); }
}

export function loadAll() {
  return withRetry(db => new Promise((resolve, reject) => {
    const out = {};
    const tx = db.transaction(STORES, 'readonly');
    for (const s of STORES) tx.objectStore(s).getAll().onsuccess = e => { out[s] = e.target.result; };
    tx.oncomplete = () => resolve(out);
    tx.onerror = tx.onabort = () => reject(tx.error);
  }));
}

// ops: ['put', store, value] | ['del', store, id] | ['clear', store]
// All ops in one call succeed together or not at all.
let queue = Promise.resolve();
export function write(ops) {
  const run = () => withRetry(db => new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(ops.map(o => o[1]))], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Save failed'));
    for (const [op, store, v] of ops) {
      const s = tx.objectStore(store);
      if (op === 'put') s.put(v); else if (op === 'del') s.delete(v); else s.clear();
    }
  }));
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}
export const settled = () => queue;
