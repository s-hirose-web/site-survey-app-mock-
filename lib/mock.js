// モック用の見本データ（画面の確認用）。メモリの中だけに持ち、再読み込みで元に戻る
// 本番では lib\store.js（IndexedDB）に「案件ごと」に保存する。形はこれに合わせる予定
//
// 案件 project = {
//   id, name, createdAt, updatedAt,
//   floors: { low: -1, high: 8, extra: ['R', 'PH'] },   … 最低階・最上階（地下はマイナス）・特殊階（下から順）
//   plans:  [図面],                                     … 図面は案件ごとに登録し、どの階のものかを選ぶ（複数階可）
//   survey: { '3F': { places: [{ name, photos: [写真] }] } }
// }
// 図面 = { id, src, floors: ['2F', '3F', '4F'], memo, marks: [マーク] }   … src は画像の URL（見本は sample-plan.svg）
//        メモ・マークは図面に持つ（2F〜4F 共通の図面なら、どの階で見ても同じメモ・マーク）
// 写真 = { id, src, memo }                         … src が null のものは見本（仮の絵を出す）
// マーク = { id, shape: 'circle'|'triangle'|'square'|'cross', color, x, y, kind, place }   … x, y は図面の幅・高さに対する割合（0〜1）

export const MARK_SHAPES = { circle: '●', triangle: '▲', square: '■', cross: '×' };
export const COLORS = [
  { value: '#111111', label: '黒' }, { value: '#d62828', label: '赤' },
  { value: '#1d5fd1', label: '青' }, { value: '#1a8f3c', label: '緑' },
];
// 器具の種類の候補（自由に入力もできる）
export const KIND_SUGGEST = ['ダウンライト', '蛍光灯（直付）', '蛍光灯（埋込）', 'ブラケット', 'シーリング', '誘導灯', '非常灯', '防雨型', '人感センサー付き'];

export const SAMPLE_PLAN = './mock/sample-plan.svg';

// 階の名前：-1 → B1F、3 → 3F
export const floorLabel = (n) => (n < 0 ? `B${-n}F` : `${n}F`);

// 上の階から順に並べた階の一覧（特殊階は最上階の上に、下から追加した順に積む）
export function floorList({ low, high, extra = [] }) {
  const list = [...extra].reverse();
  for (let n = high; n >= low; n--) if (n !== 0) list.push(floorLabel(n));
  return list;
}

let seq = 100;
export const newMockId = () => `m${seq++}`;
const photos = (memos) => memos.map((memo) => ({ id: newMockId(), src: null, memo }));

const projects = [
  {
    id: 'demo1', name: '（見本）グランドハイツ中央', createdAt: '2026-11-20', updatedAt: '2026-11-28',
    floors: { low: -1, high: 8, extra: ['R', 'PH'] },
    plans: [
      { id: newMockId(), src: SAMPLE_PLAN, floors: ['1F'],
        memo: '廊下の誘導灯は2台とも B級。101 の器具は管理会社に確認中',
        marks: [
          { id: newMockId(), shape: 'circle', color: '#d62828', x: 0.094, y: 0.5, kind: '誘導灯', place: '共用廊下' },
          { id: newMockId(), shape: 'square', color: '#1d5fd1', x: 0.15, y: 0.282, kind: '蛍光灯（直付）', place: '101' },
          { id: newMockId(), shape: 'triangle', color: '#1a8f3c', x: 0.375, y: 0.5, kind: 'ダウンライト', place: '共用廊下' },
          { id: newMockId(), shape: 'cross', color: '#111111', x: 0.79, y: 0.282, kind: '撤去', place: '105' },
        ] },
      { id: newMockId(), src: SAMPLE_PLAN, floors: ['2F', '3F', '4F'] },
      { id: newMockId(), src: SAMPLE_PLAN, floors: [] },
    ],
    survey: {
      '1F': {
        places: [
          { name: 'エントランス', photos: photos(['ダウンライト 6台', '玄関灯 1台 点灯不良', '', '天井高さ 2.8m']) },
          { name: '管理人室前', photos: photos(['FL40W 2灯用']) },
          { name: '共用廊下', photos: photos(['', '誘導灯 B級', '脚立で届く']) },
          { name: '郵便受け前', photos: photos(['ダウンライト 2台', '']) },
          { name: '駐輪場', photos: photos(['防雨型 ブラケット 4台', '', '', '高さ 3m']) },
          { name: 'ゴミ置場', photos: photos(['人感センサー付き']) },
        ],
      },
      '2F': { places: [{ name: '共用廊下', photos: photos(['ブラケット 8台', '']) }] },
      '3F': { places: [{ name: '共用廊下', photos: photos(['']) }] },
      R: { places: [{ name: '屋上出入口', photos: photos(['防雨型', '高所']) }] },
    },
  },
  {
    id: 'demo2', name: '（見本）さくらコーポ', createdAt: '2026-11-25', updatedAt: '2026-11-25',
    floors: { low: 1, high: 4, extra: [] }, plans: [], survey: {},
  },
];

export const listProjects = () => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const getProject = (id) => projects.find((p) => p.id === id);

export function addProject({ name, floors }) {
  const today = new Date().toISOString().slice(0, 10);
  const p = { id: `p${Date.now()}`, name, floors, plans: [], survey: {}, createdAt: today, updatedAt: today };
  projects.push(p);
  return p;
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

// その階の図面
export const plansOf = (p, floor) => p.plans.filter((x) => x.floors.includes(floor));

// 階ごとのまとめ（案件画面・現場調査画面で使う）
export function floorSummary(p, floor) {
  const f = p.survey[floor] || { places: [] };
  const all = f.places.flatMap((x) => x.photos);
  return { plans: plansOf(p, floor).length, places: f.places.length, photos: all.length, memos: all.filter((x) => x.memo).length };
}
