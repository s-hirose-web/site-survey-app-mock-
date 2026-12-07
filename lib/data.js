// 案件のデータ（IndexedDB に保存。起動時に案件を全部メモリに読み、変えるたびに書き戻す）
//
// 案件 project = {
//   id, name, createdAt, updatedAt,
//   floors: { low: -1, high: 8, extra: ['R', 'PH'] },   … 最低階・最上階（地下はマイナス）・特殊階（下から順）
//   plans:  [図面],                                     … 図面は案件ごとに登録し、どの階のものかを選ぶ（複数階可）
//   survey: { '3F': { places: [{ name, photos: [写真] }] } }
// }
// 図面 = { id, blob, floors: ['2F', '3F', '4F'], memo, marks: [マーク] }   … blob は画像の ID（blobs の入れ物）
//        メモ・マークは図面に持つ（2F〜4F 共通の図面なら、どの階で見ても同じメモ・マーク）
// 写真 = { id, blob, thumb, memo, addedAt, strokes }  … thumb は一覧用の小さい画像の ID（作れなかったときは null）
//   strokes はペンの書き込み（図面と同じ形。元の画像は変えない。出力するときに重ねて 1枚の画像にする）
// マーク = { id, shape: 'circle'|'triangle'|'square', color, x, y, kind }   …x, y は図面の幅・高さに対する割合（0〜1）
//   同じ形・同じ色のマークは同じ器具（案件の中で器具の種類をそろえる）。前の版の place（場所）は使わない
// 型番 project.models = [{ id, value, photo, img, floor, place, addedAt }]   … 銘板の写真から読み取って登録した型番（案件ごと）
//   photo は写真の ID、img は一覧用の小さい画像の ID（写真を消しても型番は残す）。マークの「器具の種類」の候補に出す
//   写真.ocr は型番の読み取り結果（lib\ocr.js）
import * as db from './store.js?v=202612071559';
import { el } from './dom.js?v=202612071559';

// × はやめた（2026-12-07）。前に置いたものは勝手に消さず、表示・変更・削除だけできるように名前を残す
export const MARK_SHAPES = { circle: '●', triangle: '▲', square: '■', cross: '×' };
export const PICK_SHAPES = ['circle', 'triangle', 'square']; // 新しく置ける形
export const COLORS = [
  { value: '#111111', label: '黒' }, { value: '#d62828', label: '赤' },
  { value: '#1d5fd1', label: '青' }, { value: '#1a8f3c', label: '緑' },
];
// 器具の種類の候補（自由に入力もできる）
export const KIND_SUGGEST = ['ダウンライト', '蛍光灯（直付）', '蛍光灯（埋込）', 'ブラケット', 'シーリング', '誘導灯', '非常灯', '防雨型', '人感センサー付き'];

// 階の名前：-1 → B1F、3 → 3F
export const floorLabel = (n) => (n < 0 ? `B${-n}F` : `${n}F`);

// 上の階から順に並べた階の一覧（特殊階は最上階の上に、下から追加した順に積む）
export function floorList({ low, high, extra = [] }) {
  const list = [...extra].reverse();
  for (let n = high; n >= low; n--) if (n !== 0) list.push(floorLabel(n));
  return list;
}

export const newId = db.newId;

// ---------------- 案件 ----------------
let projects = [];

// 起動時に 1回だけ呼ぶ
export async function loadAll() {
  projects = await db.getAll('projects');
  // 消されにくくする（iPad はホーム画面に追加したときだけ確実。ブラウザが断ることもある）
  try { await navigator.storage?.persist?.(); } catch { /* 断られても使える */ }
}

export const listProjects = () => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const getProject = (id) => projects.find((p) => p.id === id);

const now = () => new Date().toISOString();
export const dateOf = (iso) => (iso || '').slice(0, 10);

// 案件の入れ物だけ作る（まだ保存しない）。中身を全部そろえてから commitProject で保存する時に使う
export function draftProject({ name, floors }) {
  const t = now();
  return { id: db.newId(), name, floors, plans: [], survey: {}, createdAt: t, updatedAt: t };
}
export async function commitProject(p) {
  p.updatedAt = now();
  await db.put('projects', p);
  projects.push(p);
  return p;
}
// 途中でやめた案件の画像を消す（案件そのものはまだ保存していないとき）
export const discardBlobs = (projectId) => db.delByProject('blobs', projectId);

export async function addProject({ name, floors }) {
  return commitProject(draftProject({ name, floors }));
}

// 案件を書き戻す。メモの入力中のように何度も呼ぶときは { soon: true }（少し待ってまとめて書く）
const timers = new Map();
export function saveProject(p, { soon = false } = {}) {
  clearTimeout(timers.get(p.id));
  if (soon) {
    timers.set(p.id, setTimeout(() => { timers.delete(p.id); saveProject(p).catch(reportSaveError); }, 600));
    return Promise.resolve();
  }
  p.updatedAt = now();
  return db.put('projects', p);
}
let reportSaveError = (e) => console.error(e);
export const onSaveError = (fn) => { reportSaveError = fn; };
// 保存して、失敗したら画面に知らせる。うまくいったら true
export async function trySave(task) {
  try { await (typeof task === 'function' ? task() : task); return true; } catch (e) { reportSaveError(e); return false; }
}

export async function deleteProject(p) {
  await db.delByProject('blobs', p.id);
  await db.del('projects', p.id);
  projects = projects.filter((x) => x !== p);
}

// その階のデータ（なければ作る）
export function floorData(p, floor) {
  if (!p.survey[floor]) p.survey[floor] = { places: [] };
  return p.survey[floor];
}

// 図面のメモとマーク（どの階で見ても共通。なければ作る）
export function planNote(plan) {
  plan.memo ??= '';
  plan.marks ??= [];
  return plan;
}

// 案件の全部の図面のマーク
export const allMarks = (p) => p.plans.flatMap((pl) => planNote(pl).marks);
// 同じ形・同じ色ですでに器具の種類が入っているマークの種類（なければ ''）
export const kindOf = (p, shape, color) => allMarks(p).find((m) => m.shape === shape && m.color === color && m.kind)?.kind || '';
// 同じ形・同じ色のマークの器具の種類を、案件の中で全部そろえる
export function setKind(p, shape, color, kind) {
  for (const m of allMarks(p)) if (m.shape === shape && m.color === color) m.kind = kind;
}

// 登録した型番（なければ作る）
export function modelsOf(p) { p.models ??= []; return p.models; }

// その階の図面
export const plansOf = (p, floor) => p.plans.filter((x) => x.floors.includes(floor));

// 何階か共通の図面（例：1F〜3F）のマーク・線は、階ごとに違いを持てる
//   only: '3F'    … 3F だけのもの（ほかの階には出ない・数えない）
//   hide: ['3F']  … 共通のものを 3F でだけ外した（3F では薄く出して、数えない）
//   どちらもなければ共通（その図面の全部の階に出て、階ごとに数える）
export const shownOn = (item, floor) => !item.only || item.only === floor;
export const hiddenOn = (item, floor) => !!item.hide?.includes(floor);
export const countsOn = (item, floor) => shownOn(item, floor) && !hiddenOn(item, floor);
// その階で数えるマーク（その階の図面のマーク。共通の図面は階ごとに数える）
export const marksOnFloor = (p, floor) => plansOf(p, floor).flatMap((pl) => planNote(pl).marks.filter((m) => countsOn(m, floor)));
// 同じ形・同じ色（＝同じ器具）のマークが、建物全体で何台か（階ごとに数えて足す）
export function countInBuilding(p, shape, color) {
  return floorList(p.floors).reduce((a, f) => a + marksOnFloor(p, f).filter((m) => m.shape === shape && m.color === color).length, 0);
}

// 階ごとのまとめ（案件画面・現場調査画面で使う）
export function floorSummary(p, floor) {
  const f = p.survey[floor] || { places: [] };
  const all = f.places.flatMap((x) => x.photos);
  return { plans: plansOf(p, floor).length, places: f.places.length, photos: all.length, memos: all.filter((x) => x.memo).length };
}

// ---------------- 画像 ----------------
// 画像を保存して ID を返す
// iPad の Safari は File／Blob のまま IndexedDB に入れると失敗することがある（WebKit の不具合。プライベートブラウズでは必ず失敗）
// → ただのバイト列（ArrayBuffer）にして入れる。読むときに Blob に戻す
export async function putBlob(projectId, blob) {
  const id = db.newId();
  const data = await blob.arrayBuffer();
  await db.put('blobs', { id, projectId, type: blob.type || 'image/jpeg', data });
  return id;
}
// 保存してある画像 → Blob（前の版の { blob } の形も読めるようにしておく）
const toBlob = (r) => (r.blob instanceof Blob ? r.blob : new Blob([r.data], { type: r.type }));
// 画像の ID → Blob（出力するときに使う）
export async function getBlob(id) {
  const r = id && await db.get('blobs', id);
  return r ? toBlob(r) : null;
}
export async function deleteBlobs(...ids) {
  for (const id of ids) if (id) { await db.del('blobs', id); forgetUrl(id); }
}

// 写真を 1枚保存する（元の画像＋一覧用の小さい画像）
export async function savePhoto(projectId, file) {
  const thumbBlob = await makeThumb(file);
  const blob = await putBlob(projectId, file);
  const thumb = thumbBlob ? await putBlob(projectId, thumbBlob) : null;
  return { id: db.newId(), blob, thumb, memo: '', addedAt: now() };
}

// 一覧用の小さい画像（長い辺 480px の JPEG）。読めない形式のときは null
async function makeThumb(file, max = 480) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    c.width = 0; c.height = 0; // 描いた場所（メモリ）をすぐ空ける（iPad は使える量が少ない）
    return b;
  } catch { return null; }
}

// 画像の ID → 画面に出すための URL（一度作ったら覚えておく）
const urls = new Map();
export async function blobUrl(id) {
  if (!id) return null;
  if (urls.has(id)) return urls.get(id);
  const r = await db.get('blobs', id);
  if (!r) return null;
  const u = URL.createObjectURL(toBlob(r));
  urls.set(id, u);
  return u;
}
function forgetUrl(id) { const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id); } }

// 画像の ID から <img> を作る（中身はあとから入る）
export function imgFor(id, attrs = {}) {
  const img = el('img', { draggable: 'false', ...attrs });
  blobUrl(id).then((u) => { if (u) img.src = u; else img.classList.add('missing'); });
  return img;
}

// 使っている容量（設定画面で出す）
export async function storageInfo() {
  try {
    const e = await navigator.storage?.estimate?.();
    const persisted = await navigator.storage?.persisted?.();
    return e ? { usage: e.usage, quota: e.quota, persisted } : null;
  } catch { return null; }
}
