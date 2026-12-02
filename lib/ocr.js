// 写真から銘板の型番を読み取る（OCR。lib\ocr\ の部品を別スレッドで動かす）
//   scanPhoto(案件, 写真) … 読み取りの順番待ちに入れる。終わったら 写真.ocr に結果を入れて保存する
//     写真.ocr = { state: 'run' | 'done' | 'error', items: [{ value, conf, note }], error, handled }
//       items が 1つ以上 ＝ 銘板が写っている（型番らしい英数字が見つかった）とみなす
//       handled ＝ 型番を登録した・「銘板じゃない」を押した（右のメニューの候補に出さない）
//   onOcrChange(fn) … 読み取りの状態が変わるたびに fn を呼ぶ（戻り値を呼ぶとやめる）
//   ブラウザの中だけで動き、写真を外へ送ることはない
import { getBlob, saveProject } from './data.js?v=202612021651';

let worker = null, seq = 0;
const waiting = new Map();
function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./ocr/worker.js?v=202612021651', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) { waiting.delete(e.data.id); w(e.data); } };
    worker.onerror = (e) => { // 読み込めない（古い iPad など）
      for (const w of waiting.values()) w({ error: e.message || '読み取りの部品を読み込めませんでした' });
      waiting.clear(); worker = null;
    };
  }
  return worker;
}
const ask = (msg) => new Promise((resolve) => { const id = ++seq; waiting.set(id, resolve); getWorker().postMessage({ ...msg, id }); });

const listeners = new Set();
export function onOcrChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const changed = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

// 1枚ずつ順番に読む（同時に読むと iPad のメモリが足りなくなる）
let chain = Promise.resolve();
const queued = new Set();
export function scanPhoto(p, ph) {
  if (queued.has(ph)) return;
  queued.add(ph);
  ph.ocr = { state: 'run', items: [] };
  changed();
  chain = chain.then(async () => {
    try {
      const blob = await getBlob(ph.blob);
      const r = blob ? await ask({ blob }) : { error: '写真が見つかりません' };
      ph.ocr = r.error ? { state: 'error', items: [], error: r.error } : { state: 'done', items: r.items, ms: r.ms };
    } catch (e) {
      ph.ocr = { state: 'error', items: [], error: String(e?.message || e) };
    }
    queued.delete(ph);
    saveProject(p, { soon: true });
    changed();
  });
}
export const ocrBusy = () => queued.size;

// 読み取りの途中で閉じた写真を、もう一度順番待ちに入れる
export function resumeOcr(p) {
  for (const f of Object.values(p.survey)) for (const pl of f.places) for (const ph of pl.photos) {
    if (ph.ocr?.state === 'run' && !queued.has(ph)) { ph.ocr = null; scanPhoto(p, ph); }
  }
}

// 銘板の型番の候補が出ていて、まだ登録も「銘板じゃない」もしていない写真
export const hasPlate = (ph) => ph.ocr?.state === 'done' && ph.ocr.items.length > 0;
