// 保存の部品（ブラウザの IndexedDB。PC でも iPad でも同じコードで動く）
//   projects : 案件 1件 = 1レコード（写真・図面の画像そのものは入れない。画像の ID だけ持つ）
//   blobs    : 画像そのもの { id, projectId, type, data(ArrayBuffer) }   … 索引 projectId（案件を消すときにまとめて消す）
// データはこの端末のブラウザの中だけ。外へは送らない
const DB_NAME = 'led-survey';
const DB_VERSION = 2;
let dbp = null;

export function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('このブラウザは IndexedDB が使えません'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      // 土台のときに作った使っていない入れ物は消す
      for (const old of ['records', 'photos']) if (db.objectStoreNames.contains(old)) db.deleteObjectStore(old);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('ほかのタブでこのアプリが開いています。閉じてから開き直してください'));
  });
  return dbp;
}

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
// 書き込みは、書き終わる（complete）まで待つ
// 失敗の理由は、Safari だと tx.error が空（null）で、書き込み（request）の方にだけ入っていることがある → 両方見る
const done = (tx) => new Promise((resolve, reject) => {
  let reqErr = null;
  const fail = () => reject(reqErr || tx.error || new Error('保存できませんでした（理由がわかりません）'));
  tx.oncomplete = () => resolve();
  tx.onerror = (e) => { reqErr = reqErr || e.target?.error || null; };
  tx.onabort = fail;
});
async function store(name, mode = 'readonly') { return (await openDb()).transaction(name, mode).objectStore(name); }

export const getAll = async (name) => wrap((await store(name)).getAll());
export const get = async (name, id) => wrap((await store(name)).get(id));
export async function put(name, obj) { const s = await store(name, 'readwrite'); s.put(obj); return done(s.transaction); }
export async function del(name, id) { const s = await store(name, 'readwrite'); s.delete(id); return done(s.transaction); }
export async function delByProject(name, projectId) {
  const s = await store(name, 'readwrite');
  const keys = await wrap(s.index('projectId').getAllKeys(projectId));
  keys.forEach((k) => s.delete(k));
  return done(s.transaction);
}

export function newId() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const rand = crypto.getRandomValues(new Uint8Array(3)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}-${rand}`;
}
