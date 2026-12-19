/* THE STORE — IndexedDB, the database contract mirrored in name (docs/contract.md).
   Rows live in dictionaries, their settings in settings/columns, and a dictionary reads through
   exactly one binding. No other module touches indexedDB directly. */

const DB_NAME = 'ylf';
const DB_VERSION = 2;   // v2: drops the old recordings store — practice takes are never kept

let dbPromise = null;

function upgrade(db) {
  if (!db.objectStoreNames.contains('dictionaries')) db.createObjectStore('dictionaries', { keyPath: 'id' });
  if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'id' });
  if (!db.objectStoreNames.contains('bindings')) db.createObjectStore('bindings', { keyPath: 'dictId' });
  if (!db.objectStoreNames.contains('columns')) db.createObjectStore('columns', { keyPath: ['settingId', 'number'] });
  // v2: nothing is kept — the recordings store is gone, and its clips with it.
  if (db.objectStoreNames.contains('recordings')) db.deleteObjectStore('recordings');
}

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IndexedDB in this browser.')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('The store would not open.'));
  });
  dbPromise.catch(() => { dbPromise = null; }); // a refused open is retried next time, not cached
  return dbPromise;
}

function tx(store, mode, work) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = work(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
    t.onerror = () => reject(t.error ?? new Error('The store said no.'));
    t.onabort = () => reject(t.error ?? new Error('The store aborted.'));
  }));
}

const req = (r) => ({ __req: r });

export const getAll = (store) => new Promise((resolve, reject) => {
  openDb().then((db) => {
    const r = db.transaction(store, 'readonly').objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result ?? []);
    r.onerror = () => reject(r.error);
  }, reject);
});

export const get = (store, key) => new Promise((resolve, reject) => {
  openDb().then((db) => {
    const r = db.transaction(store, 'readonly').objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }, reject);
});

export const put = (store, value, key) => tx(store, 'readwrite', (s) => req(key === undefined ? s.put(value) : s.put(value, key)));
export const del = (store, key) => tx(store, 'readwrite', (s) => req(s.delete(key)));
export const putMany = (store, values) => tx(store, 'readwrite', (s) => { values.forEach((v) => s.put(v)); return true; });
export const delMany = (store, keys) => tx(store, 'readwrite', (s) => { keys.forEach((k) => s.delete(k)); return true; });
