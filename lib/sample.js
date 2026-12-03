// 動作確認用の見本の案件（すべて架空）。初めて開いたときに 1件だけ入れる。設定画面から入れ直すこともできる
//   図面：1F は sample\sample-plan.svg（架空の図面）。2〜4F 共通・R・B1F はここで描く
//   写真：その場で描いた仮の絵（天井と照明器具のイメージ）。右下に「見本」と入れる
//   メモ・図面のメモ・マーク・ペンの書き込みも入れる
//   マークは「同じ形・同じ色＝同じ器具」にそろえてある
// お客様の情報は入れない（公開する画面のコードに含まれるため）
import { draftProject, commitProject, discardBlobs, deleteProject, floorData, putBlob, savePhoto, newId, listProjects } from './data.js?v=202612031331';

// v3：図面1枚・写真1枚に減らしていた見本を、元の件数（図面4枚・写真25枚）に戻した
//     （入らなかったのはプライベートブラウズで開いていたため。件数のせいではなかった）
const SEEDED_KEY = 'led-survey-sample-seeded-v3';
export const SAMPLE_NAME = '（見本）グランドハイツ中央';
const FULL_PLANS = 4; // ちゃんと入った見本の図面の枚数

// 入れる必要があるか（初めて開いたとき・前の版の小さい見本や作りかけが残っているとき）
export function needsSeed() {
  if (localStorage.getItem(SEEDED_KEY)) return false;
  const old = listProjects().filter((p) => p.name === SAMPLE_NAME);
  if (old.some((p) => p.plans.length >= FULL_PLANS)) { localStorage.setItem(SEEDED_KEY, '1'); return false; } // もう入っている
  return true;
}

// 初めて開いたときだけ入れる。最後まで作れたときだけ「入れた」と覚える
// （途中で閉じたら次に開いたときにやり直す。自分で消したあとは勝手に戻らない）
export async function seedOnce() {
  if (!needsSeed()) return null;
  const p = await addSample();
  // 前の版の小さい見本（図面1枚）や作りかけは、新しい見本ができてから消す
  for (const x of listProjects().filter((x) => x !== p && x.name === SAMPLE_NAME && x.plans.length < FULL_PLANS)) await deleteProject(x);
  localStorage.setItem(SEEDED_KEY, '1');
  return p;
}

// ---------------- 中身 ----------------
// 写真：[場所, [[絵の種類, メモ], ...]]
const PHOTOS = {
  '1F': [
    ['エントランス', [
      ['downlight', 'ダウンライト φ150 6台。白熱球 60W 相当、全数 LED 化'],
      ['downlight', '1台 点灯不良（入口から2台目）'],
      ['ceiling', '風除室 シーリングライト 1台。カバーにひび'],
      ['door', '玄関灯 ブラケット 1台。センサー付き、昼も点灯している'],
    ]],
    ['管理人室前', [
      ['fl', 'FL40W 2灯用 直付 2台。安定器から異音あり'],
      ['fl', '型番ラベル読めず（日焼け）'],
    ]],
    ['共用廊下', [
      ['fl', '逆富士 FL40W 1灯 8台'],
      ['exit', '誘導灯 B級（通路）2台。バッテリー交換時期'],
      ['fl', '天井高さ 2.6m。脚立で届く'],
    ]],
    ['郵便受け前', [
      ['downlight', 'ダウンライト 2台'],
      ['bracket', '壁付け ブラケット 1台'],
    ]],
    ['駐輪場', [
      ['outdoor', '防雨型ブラケット 4台。2台は人感センサー付き'],
      ['outdoor', '奥の 1台 不点灯'],
    ]],
    ['ゴミ置場', [
      ['outdoor', '防雨型 FL20W 1台。虫の死骸が多い、カバー清掃も'],
    ]],
  ],
  '2F': [
    ['共用廊下', [
      ['bracket', '外廊下 ブラケット 8台。各戸の玄関横'],
      ['bracket', '205 前の 1台 カバー割れ'],
      ['exit', '非常灯 2台（階段側）'],
    ]],
    ['階段', [['bracket', '階段踊り場 ブラケット 1台']]],
  ],
  '3F': [
    ['共用廊下', [
      ['bracket', 'ブラケット 8台（2F と同じ型）'],
      ['bracket', ''],
    ]],
  ],
  '4F': [
    ['共用廊下', [['bracket', 'ブラケット 8台。306〜309 前は配線むき出し']]],
  ],
  R: [
    ['屋上出入口', [
      ['outdoor', '防雨型 ブラケット 1台。高所、はしご必要'],
      ['outdoor', '塔屋の外灯 1台'],
    ]],
  ],
  B1F: [
    ['機械室', [
      ['fl', 'FL40W 2灯 トラフ 4台。ポンプの上は高所'],
      ['fl', '1台 片側不点灯'],
    ]],
  ],
};

// 中身を全部そろえてから 1回で保存する（途中で止まっても、作りかけの案件は残らない）
export async function addSample() {
  const p = draftProject({ name: SAMPLE_NAME, floors: { low: -1, high: 8, extra: ['R', 'PH'] } });
  try {
    await fillSample(p);
    await commitProject(p);
    localStorage.removeItem(ERROR_KEY);
    return p;
  } catch (e) {
    // うまくいかなかった理由を覚えておく（設定画面に出す。お知らせはすぐ消えて読めないため）
    localStorage.setItem(ERROR_KEY, `${new Date().toLocaleString('ja-JP')}　${e?.name || ''}：${e?.message || e}`);
    try { await discardBlobs(p.id); } catch { /* 消せなくても使える */ }
    throw e;
  }
}
const ERROR_KEY = 'led-survey-sample-error';
export const lastSampleError = () => localStorage.getItem(ERROR_KEY);

// マークの凡例（同じ形・同じ色＝同じ器具）
const RED = '#d62828', BLUE = '#1d5fd1', GREEN = '#1a8f3c', BLACK = '#111111';

async function fillSample(p) {
  // ---- 図面 ----
  const plan1F = await svgToJpeg('./sample/sample-plan.svg');
  p.plans.push({
    id: newId(), blob: await putBlob(p.id, plan1F), floors: ['1F'],
    memo: '廊下の誘導灯は2台とも B級。101 の器具は管理会社に確認中。エントランスは夜間も点灯（24時間）',
    marks: [
      mark('circle', RED, 0.094, 0.5, '誘導灯'),
      mark('square', BLUE, 0.15, 0.282, '蛍光灯（直付）'),
      mark('triangle', GREEN, 0.375, 0.5, 'ダウンライト'),
      mark('triangle', GREEN, 0.5, 0.5, 'ダウンライト'),
      mark('cross', BLACK, 0.79, 0.282, '撤去'),
    ],
    strokes: [
      circleStroke(1600, 1100, 200, 130, RED, 6),          // 廊下の真ん中を丸で囲む
      arrowStroke([2250, 650], [2500, 820], BLUE, 5),      // 104 → 105 への矢印
    ],
  });

  const typical = await drawPlan({ title: '2〜4F 照明配置図（基準階）', rooms: ['□01', '□02', '□03', '□04', '□05', '□06', '□07', '□08', '□09'], outside: true });
  p.plans.push({
    id: newId(), blob: await putBlob(p.id, typical), floors: ['2F', '3F', '4F'],
    memo: '2〜4F 共通。外廊下のブラケットは各階 8台。205 前の 1台はカバー割れ（赤丸）。4F だけ配線むき出しの所あり',
    marks: [
      mark('circle', BLUE, 0.2, 0.5, 'ブラケット'),
      mark('circle', BLUE, 0.45, 0.5, 'ブラケット'),
      mark('circle', BLUE, 0.62, 0.5, 'ブラケット'),
      mark('triangle', RED, 0.875, 0.32, '非常灯'),
    ],
    strokes: [circleStroke(1990, 1050, 150, 110, RED, 6)],
  });

  const roof = await drawPlan({ title: 'R 屋上 照明配置図', roof: true });
  p.plans.push({
    id: newId(), blob: await putBlob(p.id, roof), floors: ['R', 'PH'],
    memo: '屋上は高所作業。はしご・安全帯が必要',
    marks: [mark('square', RED, 0.81, 0.44, '防雨型ブラケット')],
    strokes: [],
  });

  const basement = await drawPlan({ title: 'B1F 照明配置図', rooms: ['機械室', '電気室', '倉庫'], wide: true });
  p.plans.push({ id: newId(), blob: await putBlob(p.id, basement), floors: ['B1F'], memo: '', marks: [], strokes: [] });

  // ---- 写真 ----
  for (const [floor, places] of Object.entries(PHOTOS)) {
    const data = floorData(p, floor);
    for (const [name, list] of places) {
      const photos = [];
      for (const [i, [kind, memo]] of list.entries()) {
        const ph = await savePhoto(p.id, await fakePhoto(kind, `${floor} ${name}`, i));
        ph.memo = memo;
        photos.push(ph);
      }
      data.places.push({ name, photos });
    }
  }
}

const mark = (shape, color, x, y, kind) => ({ id: newId(), shape, color, x, y, kind });

// ペンで書いたような線（少し揺らす）
function circleStroke(cx, cy, rx, ry, color, width) {
  const pts = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 60) * Math.PI * 2 - 0.4; // 少し重なって閉じる
    const wob = 1 + Math.sin(i * 1.7) * 0.03;
    pts.push({ x: Math.round((cx + Math.cos(a) * rx * wob) * 10) / 10, y: Math.round((cy + Math.sin(a) * ry * wob) * 10) / 10, p: 0.45 + 0.15 * Math.sin(i / 9) });
  }
  return { id: newId(), color, width, pts };
}
function arrowStroke([x1, y1], [x2, y2], color, width) {
  const pts = [];
  for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t + Math.sin(t * Math.PI) * 20, p: 0.5 }); }
  const a = Math.atan2(y2 - y1, x2 - x1), L = 60;
  pts.push({ x: x2 - L * Math.cos(a - 0.5), y: y2 - L * Math.sin(a - 0.5), p: 0.5 });
  pts.push({ x: x2, y: y2, p: 0.5 });
  pts.push({ x: x2 - L * Math.cos(a + 0.5), y: y2 - L * Math.sin(a + 0.5), p: 0.5 });
  return { id: newId(), color, width, pts };
}

// ---------------- 図面を描く ----------------
// SVG の図面を JPEG にする（実際の図面は写真や画像で登録されるので、それに合わせる）
function svgToJpeg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error('見本の図面の読み込みが終わりませんでした')), 15000);
    img.onload = () => {
      clearTimeout(timer);
      const c = canvasOf(img.naturalWidth || 3200, img.naturalHeight || 2200);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      toJpeg(c, 0.9).then(resolve, reject);
    };
    img.onerror = () => { clearTimeout(timer); reject(new Error('見本の図面（sample フォルダ）を読めませんでした')); };
    img.src = url;
  });
}

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// JPEG にしたら、すぐに描いた場所（メモリ）を空ける（iPad は使える量が少ない）
const toJpeg = (c, q = 0.85) => new Promise((ok, ng) => c.toBlob((b) => {
  c.width = 0; c.height = 0;
  if (b) ok(b); else ng(new Error('見本の画像を作れませんでした'));
}, 'image/jpeg', q));

// 架空の図面（3200×2200）。rooms：上下 2列に並べる部屋、outside：外廊下、roof：屋上、wide：大部屋
function drawPlan({ title, rooms = [], outside = false, roof = false, wide = false }) {
  const c = canvasOf(3200, 2200), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 3200, 2200);
  // 方眼
  g.strokeStyle = '#eef1f4'; g.lineWidth = 2;
  for (let x = 0; x <= 3200; x += 100) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 2200); g.stroke(); }
  for (let y = 0; y <= 2200; y += 100) { g.beginPath(); g.moveTo(0, y); g.lineTo(3200, y); g.stroke(); }
  g.fillStyle = '#222'; g.font = 'bold 64px sans-serif'; g.textAlign = 'left'; g.fillText(`テスト用 図面（架空）　${title}`, 200, 190);
  g.strokeStyle = '#222'; g.lineWidth = 14;
  const X0 = 200, X1 = 3000, Y0 = 300, Y1 = 1800;
  g.strokeRect(X0, Y0, X1 - X0, Y1 - Y0);
  g.lineWidth = 8; g.textAlign = 'center'; g.font = '56px sans-serif';
  const stairs = (x, y, w, h) => {
    g.lineWidth = 4; for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(x, y + (h * i) / 8); g.lineTo(x + w, y + (h * i) / 8); g.stroke(); }
    g.lineWidth = 8; g.strokeRect(x, y, w, h); g.fillStyle = '#222'; g.fillText('階段', x + w / 2, y + h + 70);
  };

  if (roof) {
    g.fillStyle = '#f4f6f8'; g.fillRect(X0 + 7, Y0 + 7, X1 - X0 - 14, Y1 - Y0 - 14);
    g.fillStyle = '#222'; g.font = 'bold 90px sans-serif'; g.fillText('屋上（防水シート）', 1400, 1100);
    g.font = '56px sans-serif';
    g.lineWidth = 8; g.strokeRect(2300, 400, 600, 500); g.fillText('塔屋', 2600, 680);
    g.strokeRect(500, 1300, 500, 350); g.fillText('受水槽', 750, 1500);
    bracket(g, 2600, 960);
    legend(g);
    return toJpeg(c);
  }

  if (wide) {
    const w = (X1 - X0) / rooms.length;
    rooms.forEach((name, i) => {
      const x = X0 + i * w;
      if (i) { g.beginPath(); g.moveTo(x, Y0); g.lineTo(x, Y1); g.stroke(); }
      g.fillStyle = '#222'; g.fillText(name, x + w / 2, Y0 + 120);
      for (let r = 0; r < 3; r++) for (let k = 0; k < 2; k++) fl(g, x + w * (0.3 + k * 0.4), Y0 + 400 + r * 400);
    });
    legend(g);
    return toJpeg(c);
  }

  // 上下に部屋、真ん中に廊下、右に階段
  const CY0 = 900, CY1 = 1200, SX = 2600;
  g.beginPath(); g.moveTo(X0, CY0); g.lineTo(SX, CY0); g.moveTo(X0, CY1); g.lineTo(SX, CY1); g.moveTo(SX, Y0); g.lineTo(SX, Y1); g.stroke();
  const top = rooms.slice(0, Math.ceil(rooms.length / 2)), bottom = rooms.slice(top.length);
  const row = (list, y0, y1) => {
    const w = (SX - X0) / list.length;
    list.forEach((name, i) => {
      const x = X0 + i * w;
      if (i) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); }
      g.fillStyle = '#222'; g.fillText(name, x + w / 2, y0 + (y1 - y0) / 2 - 40);
      fl(g, x + w / 2, y0 + (y1 - y0) / 2 + 60);
      // ドア
      g.lineWidth = 4; g.beginPath();
      const dy = y0 === Y0 ? y1 : y0;
      g.arc(x + w - 70, dy, 90, y0 === Y0 ? Math.PI : 0, y0 === Y0 ? Math.PI * 1.5 : Math.PI * 0.5);
      g.stroke(); g.lineWidth = 8;
    });
  };
  row(top, Y0, CY0); row(bottom, CY1, Y1);
  g.fillStyle = '#222'; g.fillText(outside ? '外廊下' : '廊下', 1400, CY0 + 170);
  const n = 5;
  for (let i = 0; i < n; i++) (outside ? bracket : downlight)(g, X0 + ((SX - X0) * (i + 0.5)) / n, CY0 + 80);
  stairs(SX + 80, Y0 + 120, 240, 520);
  exitSign(g, SX + 200, CY0 + 150);
  legend(g);
  return toJpeg(c);
}

// 図面の記号（凡例と同じ）
function fl(g, x, y) { g.lineWidth = 5; g.strokeRect(x - 90, y - 18, 180, 36); g.beginPath(); g.moveTo(x - 90, y); g.lineTo(x + 90, y); g.stroke(); g.lineWidth = 8; }
function downlight(g, x, y) { g.lineWidth = 5; g.beginPath(); g.arc(x, y, 28, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(x - 20, y - 20); g.lineTo(x + 20, y + 20); g.moveTo(x + 20, y - 20); g.lineTo(x - 20, y + 20); g.stroke(); g.lineWidth = 8; }
function bracket(g, x, y) { g.lineWidth = 5; g.beginPath(); g.arc(x, y, 28, Math.PI, 0); g.closePath(); g.stroke(); g.fillStyle = '#222'; g.fillRect(x - 34, y, 68, 8); g.lineWidth = 8; }
function exitSign(g, x, y) { g.fillStyle = '#1a8f3c'; g.fillRect(x - 60, y - 30, 120, 60); g.fillStyle = '#fff'; g.font = 'bold 36px sans-serif'; g.fillText('EX', x, y + 13); g.font = '56px sans-serif'; g.fillStyle = '#222'; }
function legend(g) {
  g.font = '44px sans-serif'; g.textAlign = 'left'; g.fillStyle = '#222';
  g.fillText('凡例：', 200, 2000);
  fl(g, 470, 1985); g.fillText('蛍光灯', 590, 2000);
  downlight(g, 900, 1985); g.fillText('ダウンライト', 950, 2000);
  bracket(g, 1310, 1995); g.fillText('ブラケット', 1360, 2000);
  exitSign(g, 1730, 1985); g.textAlign = 'left'; g.font = '44px sans-serif'; g.fillStyle = '#222'; g.fillText('誘導灯', 1810, 2000);
  g.textAlign = 'right'; g.fillText('S=1/100（架空）', 3000, 2000);
  g.textAlign = 'center'; g.font = '56px sans-serif';
}

// ---------------- 仮の写真（1200×900） ----------------
// kind：downlight／fl（蛍光灯）／ceiling（シーリング）／door（玄関）／exit（誘導灯）／bracket（外廊下）／outdoor（屋外）
function fakePhoto(kind, label, seed) {
  const W = 1200, H = 900, c = canvasOf(W, H), g = c.getContext('2d');
  const night = kind === 'outdoor';
  const shift = (seed % 3) * 40 - 40; // 同じ場所でも少し角度を変える

  // 天井・壁・床（廊下を奥へ見通した絵）
  const vx = W / 2 + shift, vy = H * 0.45;
  const sky = g.createLinearGradient(0, 0, 0, H);
  if (night) { sky.addColorStop(0, '#1b2433'); sky.addColorStop(1, '#3a4250'); } else { sky.addColorStop(0, '#d9d6cf'); sky.addColorStop(1, '#a9a49a'); }
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = night ? '#2b3240' : '#e8e5df'; poly(g, [[0, 0], [W, 0], [vx + 160, vy - 110], [vx - 160, vy - 110]]);           // 天井
  g.fillStyle = night ? '#4a4f58' : '#c9c3b8'; poly(g, [[0, 0], [vx - 160, vy - 110], [vx - 160, vy + 120], [0, H]]);             // 左の壁
  g.fillStyle = night ? '#454a52' : '#d3cdc2'; poly(g, [[W, 0], [vx + 160, vy - 110], [vx + 160, vy + 120], [W, H]]);             // 右の壁
  g.fillStyle = night ? '#30343b' : '#8f8a80'; poly(g, [[0, H], [vx - 160, vy + 120], [vx + 160, vy + 120], [W, H]]);             // 床
  g.fillStyle = night ? '#0f1520' : '#6d6a64'; g.fillRect(vx - 160, vy - 110, 320, 230);                                       // 奥

  const glow = (x, y, r, color = 'rgba(255,250,225,') => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `${color}0.95)`); gr.addColorStop(0.4, `${color}0.35)`); gr.addColorStop(1, `${color}0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  };

  if (kind === 'downlight' || kind === 'ceiling') {
    const n = kind === 'ceiling' ? 1 : 3;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.55 : 0.35 + i * 0.25;
      const x = vx + (W / 2 - vx) * t, y = (vy - 110) * (1 - t) + 40 * t;
      const r = kind === 'ceiling' ? 120 : 26 + t * 30;
      g.fillStyle = '#fffbea'; g.beginPath(); g.ellipse(x, y + 20, r, r * 0.35, 0, 0, Math.PI * 2); g.fill();
      glow(x, y + 20, r * 3);
    }
  } else if (kind === 'fl') {
    for (let i = 0; i < 3; i++) {
      const t = 0.3 + i * 0.28, x = vx + (W / 2 - vx) * t, y = (vy - 110) * (1 - t) + 40 * t, len = 60 + t * 220;
      g.fillStyle = '#9aa0a6'; g.fillRect(x - len / 2 - 10, y + 6, len + 20, 18 + t * 18);
      g.fillStyle = '#fbfdff'; g.fillRect(x - len / 2, y + 10, len, 8 + t * 10);
      glow(x, y + 20, len);
    }
  } else if (kind === 'door') {
    g.fillStyle = '#5b4a3a'; g.fillRect(vx - 120, vy - 80, 240, 200);
    g.fillStyle = '#a3c4dd'; g.fillRect(vx - 100, vy - 60, 90, 160); g.fillRect(vx + 10, vy - 60, 90, 160);
    g.fillStyle = '#fff7dd'; g.beginPath(); g.ellipse(vx + 210, vy - 60, 30, 45, 0, 0, Math.PI * 2); g.fill(); glow(vx + 210, vy - 60, 160);
  } else if (kind === 'exit') {
    const x = vx + 40, y = vy - 150;
    g.fillStyle = '#e9ecef'; g.fillRect(x - 170, y - 55, 340, 110);
    g.fillStyle = '#1a8f3c'; g.fillRect(x - 160, y - 45, 320, 90);
    g.fillStyle = '#fff'; g.font = 'bold 52px sans-serif'; g.textAlign = 'center'; g.fillText('非常口', x + 40, y + 18);
    g.fillRect(x - 135, y - 30, 40, 60);
    glow(x, y, 260, 'rgba(190,255,200,');
  } else if (kind === 'bracket' || kind === 'outdoor') {
    for (let i = 0; i < 3; i++) {
      const t = 0.25 + i * 0.3, x = (vx - 160) * t + 0 * (1 - t) + 40, y = vy - 40 + (1 - t) * -10;
      const s = 0.5 + t;
      g.fillStyle = night ? '#fff2c0' : '#fffbea';
      g.beginPath(); g.ellipse(x + (1 - t) * 60, y, 22 * s, 34 * s, 0, 0, Math.PI * 2); g.fill();
      glow(x + (1 - t) * 60, y, 120 * s, night ? 'rgba(255,235,170,' : 'rgba(255,250,225,');
    }
    if (night) { g.fillStyle = 'rgba(255,255,255,0.7)'; for (let i = 0; i < 20; i++) g.fillRect((i * 997) % W, (i * 613) % 120, 3, 3); }
  }

  // 右下に「見本」の印
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, H - 90, W, 90);
  g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.textAlign = 'left'; g.fillText(label, 30, H - 30);
  g.textAlign = 'right'; g.font = '36px sans-serif'; g.fillText('見本写真（架空）', W - 30, H - 32);
  return toJpeg(c, 0.82);
}

function poly(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }
