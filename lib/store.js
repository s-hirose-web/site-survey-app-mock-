// 保存の部品（ブラウザの IndexedDB。PC でも iPad でも同じコードで動く）
// まだ中身は最小限。案件（projects）・器具の記録（records）・写真（photos）の入れ物だけ用意してある。
//   projects : { id, name, kind: 'bulk'|'single', floors, createdAt, updatedAt, ... }
//   records  : { id, projectId, floor, place, symbol, qty, ... }   … 索引 projectId
//   photos   : { id, projectId, recordId, blob, ... }              … 索引 projectId
const DB_NAME = 'led-survey';
const DB_VERSION = 1;
let dbp = null;

export function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('このブラウザは IndexedDB が使えません'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' }).createIndex('projectId', 'projectId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
async function store(name, mode = 'readonly') { return (await openDb()).transaction(name, mode).objectStore(name); }

export const getAll = async (name) => wrap((await store(name)).getAll());
export const get = async (name, id) => wrap((await store(name)).get(id));
export const put = async (name, obj) => wrap((await store(name, 'readwrite')).put(obj));
export const del = async (name, id) => wrap((await store(name, 'readwrite')).delete(id));
export const byProject = async (name, projectId) => wrap((await store(name)).index('projectId').getAll(projectId));

export function newId() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const rand = crypto.getRandomValues(new Uint8Array(2)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}-${rand}`;
}
