// 動作確認用の見本の案件（架空）。初めて開いたときに 1件だけ入れる。設定画面から入れ直すこともできる
//   図面：sample\sample-plan.svg（架空の図面）を画像にして保存
//   写真：その場で描いた仮の絵（場所の名前と番号を書いた四角）
// お客様の情報は入れない（公開する画面のコードに含まれるため）
import { addProject, saveProject, floorData, putBlob, savePhoto, newId, listProjects } from './data.js?v=202612011649';

const SEEDED_KEY = 'led-survey-sample-seeded';
export const SAMPLE_NAME = '（見本）グランドハイツ中央';

// 初めて開いたときだけ入れる（消したあとに勝手に戻らないよう、入れたことを覚えておく）
export async function seedOnce() {
  if (localStorage.getItem(SEEDED_KEY)) return;
  localStorage.setItem(SEEDED_KEY, '1');
  if (listProjects().length) return;
  await addSample();
}

export async function addSample() {
  const p = await addProject({ name: SAMPLE_NAME, floors: { low: -1, high: 8, extra: ['R', 'PH'] } });

  const planImg = await svgToJpeg('./sample/sample-plan.svg');
  p.plans.push({
    id: newId(), blob: await putBlob(p.id, planImg), floors: ['1F'],
    memo: '廊下の誘導灯は2台とも B級。101 の器具は管理会社に確認中',
    marks: [
      mark('circle', '#d62828', 0.094, 0.5, '誘導灯', '共用廊下'),
      mark('square', '#1d5fd1', 0.15, 0.282, '蛍光灯（直付）', '101'),
      mark('triangle', '#1a8f3c', 0.375, 0.5, 'ダウンライト', '共用廊下'),
      mark('cross', '#111111', 0.79, 0.282, '撤去', '105'),
    ],
  });
  p.plans.push({ id: newId(), blob: await putBlob(p.id, planImg), floors: ['2F', '3F', '4F'], memo: '', marks: [] });

  const places = {
    '1F': [
      ['エントランス', ['ダウンライト 6台', '玄関灯 1台 点灯不良', '', '天井高さ 2.8m']],
      ['管理人室前', ['FL40W 2灯用']],
      ['共用廊下', ['', '誘導灯 B級', '脚立で届く']],
      ['駐輪場', ['防雨型 ブラケット 4台', '']],
    ],
    '2F': [['共用廊下', ['ブラケット 8台', '']]],
    R: [['屋上出入口', ['防雨型']]],
  };
  const colors = ['#8aa4c8', '#a3b88c', '#c8a48a', '#b49ac4', '#8cc0bc'];
  let k = 0;
  for (const [floor, list] of Object.entries(places)) {
    const data = floorData(p, floor);
    for (const [name, memos] of list) {
      const photos = [];
      for (const [i, memo] of memos.entries()) {
        const ph = await savePhoto(p.id, await fakePhoto(`${floor} ${name}`, `見本 ${i + 1}`, colors[k++ % colors.length]));
        ph.memo = memo;
        photos.push(ph);
      }
      data.places.push({ name, photos });
    }
  }
  await saveProject(p);
  return p;
}

const mark = (shape, color, x, y, kind, place) => ({ id: newId(), shape, color, x, y, kind, place });

// SVG の図面を JPEG にする（実際の図面は写真や画像で登録されるので、それに合わせる）
function svgToJpeg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 3200; c.height = img.naturalHeight || 2200;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('見本の図面を作れませんでした'))), 'image/jpeg', 0.9);
    };
    img.onerror = () => reject(new Error('見本の図面を読めませんでした'));
    img.src = url;
  });
}

// 仮の写真（4:3。場所の名前を書いた絵）
function fakePhoto(title, sub, color) {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 900;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(255,255,255,0.25)';
  for (let i = 0; i < 6; i++) g.fillRect(150 + i * 160, 120, 90, 40); // 天井の照明のつもり
  g.fillStyle = '#fff'; g.textAlign = 'center';
  g.font = 'bold 84px sans-serif'; g.fillText(title, 600, 470);
  g.font = '56px sans-serif'; g.fillText(sub, 600, 570);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}
