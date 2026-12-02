// OCR 本体（ocr-lab の src\ocr-core.mjs をブラウザ用に移したもの）
//   PaddleOCR v5 mobile × onnxruntime-web（WASM・1スレッド）。ブラウザの中だけで動き、外へは何も送らない
//   runOcr(画像) → { lines }   画像は { w, h, data: Uint8Array（BGR 8bit × w × h） }
//   読み取りの流れ・調整値は ocr-lab と同じ（検出 → 認識（逆さまも試す）→ 拡大読み直し → 写真全体を 90° 回して読み直し）
//   違うところ：検出時の最大辺は 1920px（iPad のメモリに合わせて。ocr-lab は 2560px）
//   このファイルは worker.js（別スレッド）の中で使う。画面が固まらないように
import * as ort from '../../ocr/ort.wasm.min.mjs';

const DIR = new URL('../../ocr/', import.meta.url).href;
ort.env.wasm.numThreads = 1;      // GitHub Pages では複数スレッドが使えない（サーバーの設定が要る）
ort.env.wasm.wasmPaths = DIR;
ort.env.logLevel = 'error';

const MODEL = { det: 'ch_PP-OCRv5_det_mobile.onnx', rec: 'ch_PP-OCRv5_rec_mobile.onnx' };
export const PARAMS = { det: 0.3, box: 0.5, unclip: 1.6, limit: 1920, min: 736, rot180: 1, tilt: 1, zoom: 1, orient: 1 };

// モデルは 1回だけ読み込んで使い回す
let loading = null;
export function load() {
  if (!loading) {
    loading = (async () => {
      const get = async (f) => { const r = await fetch(DIR + f); if (!r.ok) throw new Error(`モデルを読めません: ${f}`); return new Uint8Array(await r.arrayBuffer()); };
      const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      const detBytes = await get(MODEL.det);
      const det = await ort.InferenceSession.create(detBytes, opts);
      const recBytes = await get(MODEL.rec);
      const chars = loadChars(recBytes);
      const rec = await ort.InferenceSession.create(recBytes, opts);
      return { det, rec, chars };
    })();
    loading.catch(() => { loading = null; }); // 失敗したら次にもう一度試す
  }
  return loading;
}

// ---------- 画像処理 ----------
function crop(img, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(img.w, Math.ceil(x1)); y1 = Math.min(img.h, Math.ceil(y1));
  const w = Math.max(0, x1 - x0), h = Math.max(0, y1 - y0), data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.w + x0) * 3, ((y0 + y) * img.w + x1) * 3), y * w * 3);
  return { w, h, data };
}
function rotate(img, deg) {
  const { w, h, data } = img, o = new Uint8Array(data.length);
  if (deg === 180) { for (let i = 0, n = w * h; i < n; i++) o.set(data.subarray(i * 3, i * 3 + 3), (n - 1 - i) * 3); return { w, h, data: o }; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o.set(data.subarray((y * w + x) * 3, (y * w + x) * 3 + 3), ((w - 1 - x) * h + y) * 3);
  return { w: h, h: w, data: o }; // 反時計回り90°
}
// 1画素を両隣の画素から補間して取り出す（傾き補正・拡大で使う）
function sampler(img) {
  const { w, h, data } = img;
  return (fx, fy, out, o) => {
    fx = Math.min(w - 1, Math.max(0, fx)); fy = Math.min(h - 1, Math.max(0, fy));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), dx = fx - x0, dy = fy - y0;
    for (let c = 0; c < 3; c++) {
      const v = (data[(y0 * w + x0) * 3 + c] * (1 - dx) + data[(y0 * w + x1) * 3 + c] * dx) * (1 - dy)
        + (data[(y1 * w + x0) * 3 + c] * (1 - dx) + data[(y1 * w + x1) * 3 + c] * dx) * dy;
      out[o + c] = v;
    }
  };
}
// 傾いた四角形（左上・右上・右下・左下）の中身を、まっすぐな長方形として切り出す
function warpQuad(img, q) {
  const [a, b, , d] = q;
  const W = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]))), H = Math.max(1, Math.round(Math.hypot(d[0] - a[0], d[1] - a[1])));
  const out = new Uint8Array(W * H * 3), s = sampler(img);
  const ux = (b[0] - a[0]) / W, uy = (b[1] - a[1]) / W, vx = (d[0] - a[0]) / H, vy = (d[1] - a[1]) / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    s(a[0] + (x + 0.5) * ux + (y + 0.5) * vx - 0.5, a[1] + (x + 0.5) * uy + (y + 0.5) * vy - 0.5, out, (y * W + x) * 3);
  }
  return { w: W, h: H, data: out };
}
function resize(img, W, H) {
  const out = new Uint8Array(W * H * 3), s = sampler(img), sx = img.w / W, sy = img.h / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) s((x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5, out, (y * W + x) * 3);
  return { w: W, h: H, data: out };
}
function toTensor(img, W, H, mean, std, padW = W) {
  const out = new Float32Array(3 * H * padW), sx = img.w / W, sy = img.h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(img.h - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(img.h - 1, y0 + 1), dy = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(img.w - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(img.w - 1, x0 + 1), dx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const p = (yy, xx) => img.data[(yy * img.w + xx) * 3 + c];
        const v = (p(y0, x0) * (1 - dx) + p(y0, x1) * dx) * (1 - dy) + (p(y1, x0) * (1 - dx) + p(y1, x1) * dx) * dy;
        out[c * H * padW + y * padW + x] = (v / 255 - mean[c]) / std[c];
      }
    }
  }
  return out;
}

// ---------- 文字検出（DB） ----------
async function detect(sess, img, p) {
  let r = Math.min(img.w, img.h) < p.min ? p.min / Math.min(img.w, img.h) : 1;
  if (Math.max(img.w, img.h) * r > p.limit) r = p.limit / Math.max(img.w, img.h);
  const W = Math.max(32, Math.round(img.w * r / 32) * 32), H = Math.max(32, Math.round(img.h * r / 32) * 32);
  const t = new ort.Tensor('float32', toTensor(img, W, H, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]), [1, 3, H, W]);
  const res = await sess.run({ [sess.inputNames[0]]: t });
  t.dispose?.();
  const out = res[sess.outputNames[0]];
  const prob = out.data, [mh, mw] = out.dims.slice(-2), th = p.det;
  const seen = new Uint8Array(mw * mh), stack = new Int32Array(mw * mh), comp = new Int32Array(mw * mh), boxes = [];
  for (let i = 0; i < mw * mh; i++) {
    if (seen[i] || prob[i] <= th) continue;
    let sp = 0, n = 0, sum = 0, minx = mw, miny = mh, maxx = 0, maxy = 0, sx = 0, sy = 0;
    stack[sp++] = i; seen[i] = 1;
    while (sp) {
      const k = stack[--sp], x = k % mw, y = (k / mw) | 0;
      comp[n++] = k; sum += prob[k]; sx += x; sy += y;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (x + 1 < mw && !seen[k + 1] && prob[k + 1] > th) { seen[k + 1] = 1; stack[sp++] = k + 1; }
      if (x > 0 && !seen[k - 1] && prob[k - 1] > th) { seen[k - 1] = 1; stack[sp++] = k - 1; }
      if (y + 1 < mh && !seen[k + mw] && prob[k + mw] > th) { seen[k + mw] = 1; stack[sp++] = k + mw; }
      if (y > 0 && !seen[k - mw] && prob[k - mw] > th) { seen[k - mw] = 1; stack[sp++] = k - mw; }
    }
    const score = sum / n, bw = maxx - minx + 1, bh = maxy - miny + 1;
    if (score < p.box || Math.min(bw, bh) < 3) continue;
    const d = (bw * bh * p.unclip) / (2 * (bw + bh)), kx = img.w / mw, ky = img.h / mh;
    const box = {
      x0: Math.max(0, (minx - d) * kx), y0: Math.max(0, (miny - d) * ky),
      x1: Math.min(img.w, (maxx + 1 + d) * kx), y1: Math.min(img.h, (maxy + 1 + d) * ky), score, angle: 0,
    };
    if (p.tilt && n >= 20) Object.assign(box, tiltedBox(comp, n, mw, sx / n, sy / n, p.unclip, kx, ky));
    boxes.push(box);
  }
  out.dispose?.();
  boxes.sort((a, b) => (Math.abs(a.y0 - b.y0) < 10 ? a.x0 - b.x0 : a.y0 - b.y0));
  return boxes;
}

// 文字のかたまりの向きを求め、それに沿った傾いた四角形を作る（ocr-lab と同じ）
function tiltedBox(comp, n, mw, cx, cy, unclip, kx, ky) {
  let xx = 0, yy = 0, xy = 0;
  for (let j = 0; j < n; j++) { const x = comp[j] % mw - cx, y = ((comp[j] / mw) | 0) - cy; xx += x * x; yy += y * y; xy += x * y; }
  const th = 0.5 * Math.atan2(2 * xy, xx - yy), deg = (th * 180) / Math.PI;
  if (Math.abs(deg) < 1 || Math.abs(deg) > 89) return {};
  const c = Math.cos(th), s = Math.sin(th);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let j = 0; j < n; j++) {
    const x = comp[j] % mw - cx, y = ((comp[j] / mw) | 0) - cy, u = x * c + y * s, v = -x * s + y * c;
    if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  u0 -= 0.5; u1 += 0.5; v0 -= 0.5; v1 += 0.5;
  const w = u1 - u0, h = v1 - v0;
  if (w < h * 1.5) return {};
  const d = (w * h * unclip) / (2 * (w + h));
  u0 -= d; u1 += d; v0 -= d; v1 += d;
  const ext = 0.3 * (v1 - v0); u0 -= ext; u1 += ext;
  const pt = (u, v) => [(cx + 0.5 + u * c - v * s) * kx, (cy + 0.5 + u * s + v * c) * ky];
  return { quad: [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)], angle: Math.round(deg * 10) / 10 };
}

// ---------- 文字認識（CTC） ----------
// 文字の一覧は認識モデルの中（メタデータの character）に入っている
function loadChars(b) {
  const key = [0x0a, 0x09, ...new TextEncoder().encode('character')];
  let p = -1;
  outer: for (let i = b.length - key.length; i >= 0; i--) {
    for (let j = 0; j < key.length; j++) if (b[i + j] !== key[j]) continue outer;
    p = i; break;
  }
  if (p < 0) throw new Error('文字一覧が見つかりません');
  p += 2 + 9; if (b[p] !== 0x12) throw new Error('文字一覧の形式が不正です');
  p++; let len = 0, shift = 0, x; do { x = b[p++]; len += (x & 0x7f) * 2 ** shift; shift += 7; } while (x & 0x80);
  return ['', ...new TextDecoder().decode(b.subarray(p, p + len)).split('\n'), ' '];
}
async function recognize(sess, chars, img) {
  const H = 48, ratio = img.w / img.h;
  const padW = Math.min(3200, Math.ceil(H * Math.max(320 / 48, ratio)));
  const W = Math.min(padW, Math.ceil(H * ratio));
  const t = new ort.Tensor('float32', toTensor(img, W, H, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], padW), [1, 3, H, padW]);
  const res = await sess.run({ [sess.inputNames[0]]: t });
  t.dispose?.();
  const out = res[sess.outputNames[0]];
  const [, T, C] = out.dims, d = out.data;
  let text = '', s = 0, n = 0, prev = -1;
  for (let i = 0; i < T; i++) {
    let best = 0, bv = -1; for (let c = 0; c < C; c++) { const v = d[i * C + c]; if (v > bv) { bv = v; best = c; } }
    if (best !== 0 && best !== prev) { text += chars[best] ?? '?'; s += bv; n++; }
    prev = best;
  }
  out.dispose?.();
  return { text, conf: n ? s / n : 0 };
}

// 進み具合：pr = { lo, hi, cb }（全体のうち lo〜hi の区間を受け持つ）。cb(0〜1) を呼ぶ
const span = (pr, a, b) => pr && { lo: pr.lo + (pr.hi - pr.lo) * a, hi: pr.lo + (pr.hi - pr.lo) * b, cb: pr.cb };
const tick = (pr, f) => pr?.cb(pr.lo + (pr.hi - pr.lo) * f);

// 1回分の読み取り：検出で 4割、文字の行ごとの認識で残りの 6割
async function readImage(m, img, p, pr) {
  const lines = [];
  const boxes = await detect(m.det, img, p);
  tick(pr, 0.4);
  for (const [i, b] of boxes.entries()) {
    tick(pr, 0.4 + 0.6 * (i / boxes.length));
    let c = b.quad ? warpQuad(img, b.quad) : crop(img, b.x0, b.y0, b.x1, b.y1);
    if (c.w < 4 || c.h < 4) continue;
    const vertical = !b.quad && c.h >= c.w * 1.5;
    if (vertical) c = rotate(c, 90);
    let best = await recognize(m.rec, m.chars, c), flipped = false;
    if (p.rot180) {
      const r = await recognize(m.rec, m.chars, rotate(c, 180));
      if (r.conf > best.conf + 0.05) { best = r; flipped = true; }
    }
    if (!best.text.trim()) continue;
    const r1 = (v) => Math.round(v * 10) / 10;
    lines.push({
      text: best.text, conf: Math.round(best.conf * 1000) / 1000, vertical, flipped,
      box: { x0: r1(b.x0), y0: r1(b.y0), x1: r1(b.x1), y1: r1(b.y1) },
      angle: b.angle, ...(b.quad ? { quad: b.quad.map(([x, y]) => [r1(x), r1(y)]) } : {}),
    });
  }
  tick(pr, 1);
  return { lines };
}

// ---------- 拡大して読み直す（ocr-lab と同じ） ----------
const ZOOM_AREA = 0.3, ZOOM_TARGET = 1600, ZOOM_MAX = 4, ZOOM_CENTER = 3;
function textCluster(lines, img) {
  let bs = lines.map((l) => ({ ...l.box, h: Math.min(l.box.y1 - l.box.y0, l.box.x1 - l.box.x0), weight: l.text.replace(/\s/g, '').length * l.conf }));
  const med = bs.map((b) => b.h).sort((a, b) => a - b)[bs.length >> 1];
  bs = bs.filter((b) => b.h <= med * 4);
  const parent = bs.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], b = bs[j], g = 2 * Math.max(a.h, b.h);
    if (a.x0 - g < b.x1 && b.x0 - g < a.x1 && a.y0 - g < b.y1 && b.y0 - g < a.y1) parent[find(i)] = find(j);
  }
  const groups = new Map();
  bs.forEach((b, i) => {
    const k = find(i), gr = groups.get(k) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, weight: 0, hs: [] };
    gr.x0 = Math.min(gr.x0, b.x0); gr.y0 = Math.min(gr.y0, b.y0); gr.x1 = Math.max(gr.x1, b.x1); gr.y1 = Math.max(gr.y1, b.y1);
    gr.weight += b.weight; gr.hs.push(b.h); groups.set(k, gr);
  });
  const cx = img.w / 2, cy = img.h / 2, half = Math.hypot(cx, cy);
  const value = (g) => g.weight / (1 + ZOOM_CENTER * Math.hypot(Math.max(g.x0 - cx, 0, cx - g.x1), Math.max(g.y0 - cy, 0, cy - g.y1)) / half);
  return [...groups.values()].sort((a, b) => value(b) - value(a))[0];
}
// 進み具合：1回目で 6割、拡大して読み直すときは残りの 4割（読み直さないときはそこで 100%）
async function readWithZoom(m, img, p, pr) {
  const done = (r) => { tick(pr, 1); return r; };
  const first = await readImage(m, img, p, span(pr, 0, 0.6));
  if (!p.zoom || !first.lines.length) return done(first);
  const g = textCluster(first.lines, img);
  if (!g) return done(first);
  const hs = g.hs.sort((a, b) => a - b), lineH = hs[hs.length >> 1];
  const mg = Math.max(4 * lineH, 0.4 * Math.max(g.x1 - g.x0, g.y1 - g.y0));
  const roi = { x0: Math.max(0, g.x0 - mg), y0: Math.max(0, g.y0 - mg), x1: Math.min(img.w, g.x1 + mg), y1: Math.min(img.h, g.y1 + mg) };
  const area = ((roi.x1 - roi.x0) * (roi.y1 - roi.y0)) / (img.w * img.h);
  const c = crop(img, roi.x0, roi.y0, roi.x1, roi.y1);
  const scale = Math.min(ZOOM_MAX, ZOOM_TARGET / Math.max(c.w, c.h));
  if (area >= ZOOM_AREA || scale < 1.2) return done(first);
  const big = resize(c, Math.round(c.w * scale), Math.round(c.h * scale));
  const second = await readImage(m, big, { ...p, limit: Math.max(p.limit, ZOOM_TARGET) }, span(pr, 0.6, 1));
  const ox = Math.floor(roi.x0), oy = Math.floor(roi.y0), kx = c.w / big.w, ky = c.h / big.h, r1 = (v) => Math.round(v * 10) / 10;
  const back = (x, y) => [r1(ox + x * kx), r1(oy + y * ky)];
  const inRoi = (l) => { const x = (l.box.x0 + l.box.x1) / 2, y = (l.box.y0 + l.box.y1) / 2; return x >= roi.x0 && x <= roi.x1 && y >= roi.y0 && y <= roi.y1; };
  return {
    lines: [
      ...first.lines.filter((l) => !inRoi(l)),
      ...second.lines.map((l) => {
        const [x0, y0] = back(l.box.x0, l.box.y0), [x1, y1] = back(l.box.x1, l.box.y1);
        return { ...l, box: { x0, y0, x1, y1 }, ...(l.quad ? { quad: l.quad.map(([x, y]) => back(x, y)) } : {}), zoomed: true };
      }),
    ],
  };
}

// ---------- 写真全体の向き（ocr-lab と同じ） ----------
const ORIENT_SHARE = 0.5, ORIENT_LONG = 2, ORIENT_POOR = 8;
const quality = (lines) => lines.reduce((a, l) => a + l.text.replace(/\s/g, '').length * l.conf * l.conf, 0);
function uprightShare(lines) {
  let up = 0, all = 0;
  for (const l of lines) {
    let long, short, upright;
    if (l.quad) {
      const [a, b, , d] = l.quad;
      long = Math.hypot(b[0] - a[0], b[1] - a[1]); short = Math.hypot(d[0] - a[0], d[1] - a[1]); upright = Math.abs(l.angle) > 45;
    } else {
      const w = l.box.x1 - l.box.x0, h = l.box.y1 - l.box.y0;
      long = Math.max(w, h); short = Math.min(w, h); upright = h > w;
    }
    if (long < short * ORIENT_LONG) continue;
    all += long; if (upright) up += long;
  }
  return all ? up / all : 0;
}
// 進み具合：1回目で 7割、写真を回して読み直すときは 90° で 1.5割・270° で 1.5割
async function readOriented(m, img, p, pr) {
  const first = await readWithZoom(m, img, p, span(pr, 0, 0.7));
  if (!p.orient) return first;
  const poor = first.lines.filter((l) => l.conf >= 0.8).reduce((a, l) => a + l.text.replace(/\s/g, '').length, 0) < ORIENT_POOR;
  if (uprightShare(first.lines) <= ORIENT_SHARE && !poor) return first;
  let best = { r: first, q: quality(first.lines), deg: 0 };
  for (const deg of [90, 270]) {
    const r = await readWithZoom(m, deg === 90 ? rotate(img, 90) : rotate(rotate(img, 180), 90), p, deg === 90 ? span(pr, 0.7, 0.85) : span(pr, 0.85, 1));
    const q = quality(r.lines);
    if (q > best.q) best = { r, q, deg };
    const good = r.lines.filter((l) => l.conf >= 0.8), chars = (ls) => ls.reduce((a, l) => a + l.text.replace(/\s/g, '').length, 0);
    if (chars(good) >= ORIENT_POOR && chars(good.filter((l) => l.flipped)) <= chars(good) / 2) break;
  }
  if (!best.deg) return first;
  const W = img.w, H = img.h, r1 = (v) => Math.round(v * 10) / 10;
  const back = best.deg === 90 ? ([x, y]) => [r1(W - y), r1(x)] : ([x, y]) => [r1(y), r1(H - x)];
  const backBox = (b) => {
    const [ax, ay] = back([b.x0, b.y0]), [bx, by] = back([b.x1, b.y1]);
    return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
  };
  return { lines: best.r.lines.map((l) => ({ ...l, box: backBox(l.box), ...(l.quad ? { quad: l.quad.map(back) } : {}), turned: best.deg })) };
}

// onProgress(0〜1) … 進み具合（途中で読み直しが増えることがあるので、目安）
export async function runOcr(img, p = PARAMS, onProgress = null) {
  const m = await load();
  return readOriented(m, img, p, onProgress && { lo: 0, hi: 1, cb: onProgress });
}
