// 出力する画像を作る（元の画像は変えない）
//   写真：ペンの書き込みを重ねる ／ 図面：線とマークを重ね、下に余白を足して凡例と台数を入れる
//   マークの大きさ・濃さは端末の設定に関係なく、いつも同じ（図面の長い辺の 1/60）
import { paintStroke } from './plan-canvas.js?v=202612071813';
import { drawMark } from './mark-svg.js?v=202612071813';

// iPad の Safari が一度に描ける広さ（約 1677万画素）を超えないように、超える画像だけ縮める
const MAX_PIXELS = 16000000;

async function openImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error('画像を読めませんでした')); i.src = url; });
  } finally { URL.revokeObjectURL(url); }
}

function canvasOf(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h));
  const g = cv.getContext('2d');
  if (!g) throw new Error('画像を作れませんでした');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  return [cv, g];
}

async function toJpeg(cv, quality) {
  try {
    return await new Promise((ok, ng) => cv.toBlob((b) => (b ? ok(b) : ng(new Error('画像を作れませんでした'))), 'image/jpeg', quality));
  } finally { cv.width = 0; cv.height = 0; } // メモリをすぐ空ける（iPad）
}

// 中身を見て画像の種類を決める（名前や type は当てにならないことがある）
export async function imageExt(blob) {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer()), s = String.fromCharCode(...b);
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.endsWith('WEBP')) return 'webp';
  if (s.slice(4, 8) === 'ftyp') return /avif/.test(s) ? 'avif' : 'heic';
  return 'bin';
}

// 写真 → JPEG（線がなければ大きさはそのまま）
export async function photoJpeg(blob, strokes = []) {
  const im = await openImage(blob), W = im.naturalWidth, H = im.naturalHeight;
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (W * H)));
  const [cv, g] = canvasOf(W * k, H * k);
  g.scale(k, k);
  g.drawImage(im, 0, 0, W, H);
  for (const s of strokes) paintStroke(g, s);
  return toJpeg(cv, 0.92);
}

// 図面 → JPEG。title：凡例の頭（例：3F　合計 4台）、legend：[{ shape, color, text }]
export async function planJpeg(blob, { strokes, marks, title, legend }) {
  const im = await openImage(blob), W = im.naturalWidth, H = im.naturalHeight;
  const k = Math.min(1, Math.sqrt((MAX_PIXELS * 0.85) / (W * H))); // 残りは下の余白の分
  const w = Math.round(W * k), h = Math.round(H * k), long = Math.max(w, h);
  const size = Math.max(12, long / 60), font = Math.max(12, long / 75), pad = font * 1.2, line = font * 2;
  const face = (bold) => `${bold ? 'bold ' : ''}${font}px "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif`;

  // 凡例の置き場所を先に決める（横に並べて、入らなければ次の行へ）
  const [mc, mg] = canvasOf(1, 1);
  mg.font = face(false);
  let x = pad, row = 1;
  const items = legend.map((it) => {
    const tw = Math.min(mg.measureText(it.text).width, w - pad * 2 - font * 1.7), iw = font * 1.7 + tw;
    if (x > pad && x + iw > w - pad) { x = pad; row++; }
    const at = { ...it, x, row, tw };
    x += iw + font * 2;
    return at;
  });
  mc.width = 0;
  const foot = pad * 2 + line * (items.length ? row + 1 : 1);

  const [cv, g] = canvasOf(w, h + foot);
  g.save();
  g.scale(k, k);
  g.drawImage(im, 0, 0, W, H);
  g.beginPath(); g.rect(0, 0, W, H); g.clip(); // 線が余白にはみ出さないように
  for (const s of strokes) paintStroke(g, s);
  g.restore();
  for (const m of marks) drawMark(g, m.shape, m.color, m.x * w, m.y * h, size);

  g.strokeStyle = '#8a929a'; g.lineWidth = Math.max(1, font / 14);
  g.beginPath(); g.moveTo(0, h); g.lineTo(w, h); g.stroke();
  g.textBaseline = 'middle'; g.fillStyle = '#222';
  g.font = face(true);
  g.fillText(title, pad, h + pad + line / 2, w - pad * 2);
  g.font = face(false);
  for (const it of items) {
    const y = h + pad + line * (it.row + 0.5);
    drawMark(g, it.shape, it.color, it.x + font * 0.65, y, font * 1.3);
    g.fillStyle = '#222';
    g.fillText(it.text, it.x + font * 1.7, y, Math.max(1, it.tw));
  }
  return toJpeg(cv, 0.92);
}

// Excel に貼る小さい JPEG（長い辺 max まで）。もう小さい JPEG ならそのまま使う
export async function shrinkJpeg(blob, max) {
  const im = await openImage(blob), W = im.naturalWidth, H = im.naturalHeight;
  const k = Math.min(1, max / Math.max(W, H));
  if (k < 1 || await imageExt(blob) !== 'jpg') {
    const [cv, g] = canvasOf(W * k, H * k);
    g.drawImage(im, 0, 0, cv.width, cv.height);
    blob = await toJpeg(cv, 0.8);
  }
  return { w: W * k, h: H * k, data: new Uint8Array(await blob.arrayBuffer()) };
}
