// 型番の読み取りを別スレッドで行う（画面が固まらないように）
//   受け取る：{ id, blob }（写真）  返す：{ id, items: [{ value, conf, note }], ms } または { id, error }
//   途中で何度か { id, progress: 0〜99 }（進み具合の %）も返す
//   写真は長い辺 3000px までに縮めてから読む（iPad のメモリに合わせて。ocr-lab は 4000px）
import { runOcr, load } from './ocr-core.js?v=202612021713';
import rule from './model-number.js?v=202612021713';

const MAX = 3000;

// 写真 → BGR の画素（EXIF の向きは createImageBitmap が直す）
async function toBGR(blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const d = g.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { out[j] = d[i + 2]; out[j + 1] = d[i + 1]; out[j + 2] = d[i]; }
  c.width = 0; c.height = 0;
  return { w, h, data: out };
}

self.onmessage = async (e) => {
  const { id, blob, warm } = e.data;
  try {
    if (warm) { await load(); self.postMessage({ id, ok: true }); return; }
    const t0 = performance.now();
    // 進み具合を % で知らせる（1% 進んだときだけ）。写真の準備とモデルの読み込みで 5%、残りが読み取り
    let last = -1;
    const progress = (f) => { const pct = Math.min(99, Math.floor(f * 100)); if (pct > last) { last = pct; self.postMessage({ id, progress: pct }); } };
    progress(0);
    const img = await toBGR(blob);
    await load();
    progress(0.05);
    const { lines } = await runOcr(img, undefined, (f) => progress(0.05 + 0.95 * f));
    const out = rule.extract(lines, {}, { w: img.w, h: img.h });
    self.postMessage({ id, items: out.items.map(({ value, conf, note }) => ({ value, conf, note })), ms: Math.round(performance.now() - t0) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
