// 調査結果.xlsx（社内の見積用）を作る。シート：台数・写真一覧・図面メモ・型番。階はどれも上の階から
//   photos = [{ ph, floor, place, file }]、plans = [{ plan, floor（未設定は null）, file }] は export.js で決めた順・ファイル名
import { MARK_SHAPES, allMarks, countInBuilding, countsOn, floorList, getBlob, kindOf, marksOnFloor, modelsOf, plansOf } from './data.js?v=202612071559';
import { shrinkJpeg } from './export-image.js?v=202612071559';
import { makeXlsx, colName } from './xlsx.js?v=202612071559';

const LINE = '#B8C0C8', HEADBG = '#E3EAF2', SUMBG = '#FFF6DA', OFF = '#E4E6E8';
const S = {
  title: { font: { size: 16, bold: true } },
  sub: { font: { size: 10, color: '#666666' } },
  head: { font: { bold: true }, fill: HEADBG, border: LINE, h: 'center', wrap: true },
  text: { border: LINE, wrap: true },
  mid: { border: LINE, h: 'center', wrap: true },
  num: { border: LINE, h: 'center', fmt: '0' },
  zero: { border: LINE, h: 'center', fmt: '0', font: { color: '#A0A6AC' } },
  off: { border: LINE, fill: OFF },
  offHead: { font: { size: 9, color: '#666666' }, fill: OFF, border: LINE, h: 'center' },
  sum: { font: { bold: true }, fill: SUMBG, border: LINE, h: 'center', fmt: '0' },
  sumHead: { font: { bold: true }, fill: SUMBG, border: LINE, h: 'center' },
  warn: { font: { color: '#C62828' }, border: LINE },
  model: { font: { size: 12, bold: true }, border: LINE, wrap: true },
};
const c = (v, s) => ({ v, s });
const NO_FILE = '（入れられなかった）';

// 長いメモが切れないように、行の高さを文字の量から決める（全角＝2、半角＝1。Excel の行は 409 まで）
function rowHeight(text, colWidth, min) {
  const lines = String(text || '').split('\n').reduce((a, l) => a + Math.max(1, Math.ceil([...l].reduce((w, ch) => w + (ch.charCodeAt(0) < 256 ? 1 : 2), 0) / (colWidth - 3))), 0);
  return Math.min(409, Math.max(min, lines * 19 + 6));
}

// Excel に貼る小さい写真（枠 160×120 の真ん中に置く）。読めない写真は貼らない
const IMG_W = 160, IMG_H = 120, PHOTO_ROW = 99;
async function picture(...ids) {
  for (const id of ids) {
    try {
      const blob = await getBlob(id);
      const im = blob && await shrinkJpeg(blob, 480);
      if (!im) continue;
      const k = Math.min(IMG_W / im.w, IMG_H / im.h), w = im.w * k, h = im.h * k;
      return { w, h, dx: 6 + (IMG_W - w) / 2, dy: 6 + (IMG_H - h) / 2, data: im.data };
    } catch { /* 次の画像を試す */ }
  }
  return null;
}

// step()：1件進むたびに呼ぶ（進み具合を出す・やめるときは中で止める）
export async function makeReport(p, { photos, plans, today, step = async () => {} }) {
  const floors = floorList(p.floors);
  const head = (title) => [{ h: 30, cells: [c(p.name, S.title)] }, { h: 20, cells: [c(`${title}　／　出力日 ${today}`, S.sub)] }];
  const table = (name, title, cols, labels) => ({ name, titleRow: 3, freeze: { y: 3 }, cols, images: [],
    rows: [...head(title), { h: 24, cells: labels.map((t) => c(t, S.head)) }] });

  const shPhotos = table('写真一覧', '写真一覧', [6, 24, 8, 18, 46, 28], ['No.', '写真', '階', '場所', 'メモ', 'ファイル名']);
  for (const [i, x] of photos.entries()) {
    const im = await picture(x.ph.thumb, x.ph.blob);
    if (im) shPhotos.images.push({ col: 1, row: shPhotos.rows.length, ...im });
    shPhotos.rows.push({ h: rowHeight(x.ph.memo, 46, PHOTO_ROW), cells: [c(i + 1, S.num), c('', S.text), c(x.floor, S.mid), c(x.place, S.mid), c(x.ph.memo || '', S.text), c(x.file || NO_FILE, S.text)] });
    await step();
  }
  if (photos.length) shPhotos.filter = `A3:F${shPhotos.rows.length}`;

  const shPlans = table('図面メモ', '図面メモ', [10, 70, 12, 20], ['階', 'メモ', 'マークの数', 'ファイル名']);
  for (const { plan, floor, file } of plans) {
    const marks = (plan.marks || []).filter((m) => !floor || countsOn(m, floor));
    shPlans.rows.push({ h: rowHeight(plan.memo, 70, 42), cells: [c(floor || '未設定', S.mid), c(plan.memo || '', S.text), c(marks.length, S.num), c(file || NO_FILE, S.text)] });
  }

  const shModels = table('型番', '登録した型番', [6, 24, 28, 8, 18, 28], ['No.', '写真', '型番', '階', '場所', '写真のファイル名']);
  for (const [i, m] of modelsOf(p).entries()) {
    const im = await picture(m.img);
    if (im) shModels.images.push({ col: 1, row: shModels.rows.length, ...im });
    const x = photos.find((y) => y.ph.id === m.photo);
    shModels.rows.push({ h: PHOTO_ROW, cells: [c(i + 1, S.num), c('', S.text), c(m.value, S.model), c(m.floor || '', S.mid), c(m.place || '', S.mid), c(x ? x.file || NO_FILE : '（写真なし）', S.text)] });
  }
  return makeXlsx([countSheet(p, floors, head), shPhotos, shPlans, shModels]);
}

// 台数：縦に器具、横に階。同じ形・同じ色＝同じ器具。合計は数式（数字を直すと合計も変わる）
function countSheet(p, floors, head) {
  const keys = [...new Set(allMarks(p).map((m) => `${m.shape}|${m.color}`))].map((k) => k.split('|'));
  const list = keys.map(([shape, color]) => ({ shape, color, kind: kindOf(p, shape, color) })).filter((g) => countInBuilding(p, g.shape, g.color));
  const has = floors.map((f) => plansOf(p, f).length > 0);
  const F0 = 2, sumCol = colName(F0 + floors.length), lastCol = colName(F0 + floors.length - 1);
  const first = 5, last = first + list.length - 1; // 器具の行（Excel の行番号）
  const count = (f, g) => marksOnFloor(p, f).filter((m) => m.shape === g.shape && m.color === g.color).length;
  const rows = [
    ...head('器具の台数（図面に置いたマークの数）'),
    { h: 22, cells: [c('マーク', S.head), c('器具の種類', S.head), ...floors.map((f) => c(f, S.head)), c('建物全体', S.sumHead)] },
    { h: 16, cells: [c('', S.head), c('', S.head), ...floors.map((f, j) => (has[j] ? c('', S.head) : c('図面なし', S.offHead))), c('', S.sumHead)] },
    ...list.map((g, i) => {
      const r = first + i, ns = floors.map((f) => count(f, g));
      return { h: rowHeight(g.kind, 26, 24), cells: [
        c(MARK_SHAPES[g.shape], { font: { size: 15, color: g.color, bold: true }, border: LINE, h: 'center' }),
        g.kind ? c(g.kind, S.text) : c('（未入力）', S.warn),
        ...floors.map((f, j) => (has[j] ? c(ns[j], ns[j] ? S.num : S.zero) : c('', S.off))),
        { f: `SUM(C${r}:${lastCol}${r})`, v: ns.reduce((a, b) => a + b, 0), s: S.sum }] };
    }),
  ];
  if (list.length) {
    const ns = floors.map((f) => marksOnFloor(p, f).length);
    rows.push({ h: 26, cells: [c('', S.sumHead), c('合計', S.sumHead),
      ...floors.map((f, j) => (has[j] ? { f: `SUM(${colName(F0 + j)}${first}:${colName(F0 + j)}${last})`, v: ns[j], s: S.sum } : c('', S.off))),
      { f: `SUM(${sumCol}${first}:${sumCol}${last})`, v: ns.reduce((a, b) => a + b, 0), s: S.sum }] });
  } else rows.push({ h: 24, cells: [c('', S.text), c('マークなし', S.text)] });
  return { name: '台数', landscape: true, titleRow: 3, freeze: { x: 2, y: 4 }, cols: [8, 26, ...floors.map(() => 8.5), 11],
    merges: ['A3:A4', 'B3:B4', `${sumCol}3:${sumCol}4`], rows };
}
