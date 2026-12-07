// 写真から銘板の型番を読み取る（OCR。lib\ocr\ の部品を別スレッドで動かす）
//   読み取りは遅いので自動では読まない。写真を大きく出して「型番を読む」を押したときだけ読む
//   scanPhoto(案件, 写真) … 読み取りの順番待ちに入れる（押した順に 1枚ずつ）。終わったら 写真.ocr に結果を入れて保存する
//     写真.ocr = { state: 'wait' | 'run' | 'done' | 'error', items: [{ value, conf, note }], error, handled }
//       wait ＝ 型番読み取り待機中、run ＝ 型番読み取り中（進み具合は progressOf(写真) の %）
//       items が 1つ以上 ＝ 型番らしい英数字が見つかった（右のメニューの「型番」に候補を出す）
//       handled ＝ 型番を登録した・× を押した（右のメニューの候補に出さない）
//   onOcrChange(fn)   … 待機中→読み取り中→終わり と状態が変わるたびに fn を呼ぶ（戻り値を呼ぶとやめる）
//   onOcrProgress(fn) … 読み取り中の % が進むたびに fn(写真, %) を呼ぶ（画面は文字だけ書き換える）
//   ブラウザの中だけで動き、写真を外へ送ることはない
import { getBlob, saveProject } from './data.js?v=202612071813';

let worker = null, seq = 0;
const waiting = new Map(); // 頼んだ番号 → { done, progress }
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./ocr/worker.js?v=202612071813', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      if ('progress' in e.data) { w.progress?.(e.data.progress); return; }
      waiting.delete(e.data.id); w.done(e.data);
    };
    worker.onerror = (e) => { // 読み込めない（古い iPad など）
      for (const w of waiting.values()) w.done({ error: e.message || '読み取りの部品を読み込めませんでした' });
      waiting.clear(); worker = null; warming = null;
    };
  }
  return worker;
}
const ask = (msg, progress) => new Promise((done) => { const id = ++seq; waiting.set(id, { done, progress }); getWorker().postMessage({ ...msg, id }); });

// 部品とモデル（約 35MB）の先読み。現場調査を開いたときに裏で呼ぶ（1枚目を待たせないため）。読み取りの前にも必ず通る
//   失敗（電波がないなど）したら別スレッドごと捨てて、次に呼ばれたときに最初からやり直す（同じスレッドのままだと、部品の読み込みをやり直せないことがある）
let warming = null;
export function warmOcr() {
  warming ??= ask({ warm: true }).then((r) => {
    if (r.error) { worker?.terminate(); worker = null; warming = null; }
    return r;
  });
  return warming;
}

const listeners = new Set(), progressListeners = new Set();
export function onOcrChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onOcrProgress(fn) { progressListeners.add(fn); return () => progressListeners.delete(fn); }
const changed = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

// 読み取り中の % （保存はしない）
const progress = new WeakMap();
export const progressOf = (ph) => progress.get(ph) ?? 0;

// 1枚ずつ順番に読む（同時に読むと iPad のメモリが足りなくなる）
let chain = Promise.resolve();
const queued = new Set();
export function scanPhoto(p, ph) {
  if (queued.has(ph)) return;
  queued.add(ph);
  ph.ocr = { state: 'wait', items: [] };
  saveProject(p, { soon: true });
  changed();
  chain = chain.then(async () => {
    ph.ocr = { state: 'run', items: [] };
    progress.set(ph, 0);
    changed();
    try {
      const blob = await getBlob(ph.blob);
      const ready = blob ? await warmOcr() : null;
      const r = ready?.error ? ready : blob
        ? await ask({ blob }, (pct) => { progress.set(ph, pct); progressListeners.forEach((fn) => { try { fn(ph, pct); } catch (e) { console.error(e); } }); })
        : { error: '写真が見つかりません' };
      ph.ocr = r.error ? { state: 'error', items: [], error: r.error } : { state: 'done', items: r.items, ms: r.ms };
    } catch (e) {
      ph.ocr = { state: 'error', items: [], error: String(e?.message || e) };
    }
    queued.delete(ph);
    progress.delete(ph);
    saveProject(p, { soon: true });
    changed();
  });
}
export const ocrBusy = () => queued.size;

// 読み取りの途中（待機中・読み取り中）で閉じた写真を、もう一度順番待ちに入れる
export function resumeOcr(p) {
  for (const f of Object.values(p.survey)) for (const pl of f.places) for (const ph of pl.photos) {
    if ((ph.ocr?.state === 'run' || ph.ocr?.state === 'wait') && !queued.has(ph)) scanPhoto(p, ph);
  }
}

// 型番の候補が見つかった写真
export const hasPlate = (ph) => ph.ocr?.state === 'done' && ph.ocr.items.length > 0;

// 読み取りの状態を表す文字（写真の一覧・ボタン・メニューで使う）。読んでいなければ ''
export function ocrLabel(ph) {
  if (ph.ocr?.state === 'wait') return '型番読み取り待機中';
  if (ph.ocr?.state === 'run') return `型番読み取り中 ${progressOf(ph)}%`;
  return '';
}
