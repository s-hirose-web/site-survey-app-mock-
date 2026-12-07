// 案件 → 調査結果の zip。端末の中だけで作る（送るのは利用者が共有の画面で選んだときだけ）
//   案件名_YYYYMMDD.zip
//   └ 案件名
//      ├ 調査結果.xlsx
//      ├ 図面\3F.jpg（同じ階に 2枚目があれば 3F_2.jpg、階が未設定なら 階未設定_1.jpg）… 線・マーク・凡例入り。共通の図面も階ごとに 1枚
//      ├ 写真\3F_廊下_01.jpg                                                        … ペンの書き込み入り。大きさは元のまま
//      └ 取り込み用データ（さわらない）
//         ├ data.json  … { format, version, exportedAt, project: 案件そのまま, images: { 画像の ID: zip の中の場所（案件名のフォルダから） } }
//         └ 元画像\     … 書き込む前の図面・写真。写真フォルダのものが元のままなら入れない（二重にしない）
//   一覧用の小さい写真（thumb）は入れない。取り込むときに作り直す
import { countsOn, floorList, getBlob, kindOf, modelsOf, planNote, plansOf } from './data.js?v=202612071559';
import { imageExt, photoJpeg, planJpeg } from './export-image.js?v=202612071559';
import { makeReport } from './report.js?v=202612071559';
import { createZip } from './zip.js?v=202612071559';

export const DATA_DIR = '取り込み用データ（さわらない）';
export class ExportCancelled extends Error {}

// ファイル名に使えない文字を _ に。長すぎる名前は切る（Windows で開けなくなるため）
const safe = (s, max = 40) => ([...String(s).normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').trim()].slice(0, max).join('').replace(/[. ]+$/, '') || '_');
const pad = (n) => String(n).padStart(2, '0');

/**
 * @param onProgress (済んだ数, 全部の数, 今していること)
 * @param signal     AbortSignal（「やめる」を押したとき）
 * @returns { blob, name, problems: [文字] }   … problems：入れられなかった・そのまま入れた画像
 */
export async function exportProject(project, { onProgress = () => {}, signal } = {}) {
  const p = JSON.parse(JSON.stringify(project)); // 出力の途中で中身が変わらないように写しを使う
  const now = new Date();
  const dir = safe(p.name), problems = [], images = {}, floors = floorList(p.floors);
  const zip = createZip();
  const add = (path, body) => zip.add(`${dir}/${path}`, body);

  // ---- 出すものとファイル名を決める（アプリの一覧と同じ順＝上の階から） ----
  const plans = floors.flatMap((floor) => plansOf(p, floor).map((plan, i) => ({ plan, floor, name: `${safe(floor)}${i ? `_${i + 1}` : ''}` })));
  p.plans.filter((x) => !x.floors.length).forEach((plan, i) => plans.push({ plan, floor: null, name: `階未設定_${i + 1}` }));
  const used = new Map(); // 同じ名前の場所があっても番号が重ならないように、名前ごとに数える
  const photos = floors.flatMap((floor) => (p.survey[floor]?.places || []).flatMap((place) => place.photos.map((ph) => {
    const base = `${safe(floor)}_${safe(place.name)}`, key = base.toLowerCase(), n = (used.get(key) || 0) + 1;
    used.set(key, n);
    return { ph, floor, place: place.name, name: `${base}_${pad(n)}` };
  })));

  let done = 0;
  const total = plans.length + photos.length * 2 + 1; // 写真は「zip に入れる」と「Excel に貼る」の 2回
  const step = async (what) => {
    onProgress(++done, total, what);
    await new Promise((r) => setTimeout(r)); // 画面を描き直す間をあける
    if (signal?.aborted) throw new ExportCancelled();
  };
  onProgress(0, total, '図面');

  // 元の画像をそのまま入れる（同じ画像は 1回だけ）
  const keepOriginal = async (id, blob) => {
    if (images[id]) return;
    const path = `${DATA_DIR}/元画像/${id}.${await imageExt(blob)}`;
    await add(path, blob);
    images[id] = path;
  };
  const read = async (id) => { try { return await getBlob(id); } catch { return null; } };

  // ---- 図面 ----
  for (const x of plans) {
    const { plan, floor } = x, label = `図面 ${x.name}`;
    const blob = await read(plan.blob);
    if (!blob) problems.push(`${label}：画像が見つからないので入れていません`);
    else {
      await keepOriginal(plan.blob, blob);
      const here = (it) => !floor || countsOn(it, floor);
      const marks = planNote(plan).marks.filter(here);
      let jpeg = null;
      try { jpeg = await planJpeg(blob, { marks, strokes: (plan.strokes || []).filter(here), ...legendOf(p, floor, marks) }); }
      catch { problems.push(`${label}：マークと線を重ねられませんでした（元の画像をそのまま入れています）`); }
      x.file = `${x.name}.${jpeg ? 'jpg' : await imageExt(blob)}`;
      await add(`図面/${x.file}`, jpeg || blob);
    }
    await step('図面');
  }

  // ---- 写真 ----
  for (const x of photos) {
    const { ph } = x, label = `写真 ${x.name}`;
    const blob = await read(ph.blob);
    if (!blob) problems.push(`${label}：画像が見つからないので入れていません`);
    else {
      const ext = await imageExt(blob), strokes = ph.strokes || [];
      let jpeg = null;
      if (strokes.length || ext !== 'jpg') {
        try { jpeg = await photoJpeg(blob, strokes); }
        catch { problems.push(`${label}：${strokes.length ? 'ペンの書き込みを重ねられませんでした' : 'JPEG にできませんでした'}（元の写真をそのまま入れています）`); }
      }
      x.file = `${x.name}.${jpeg ? 'jpg' : ext}`;
      await add(`写真/${x.file}`, jpeg || blob);
      if (jpeg) await keepOriginal(ph.blob, blob); else images[ph.blob] = `写真/${x.file}`;
    }
    await step('写真');
  }

  // ---- 型番の小さい写真（元の写真を消していても型番は残るため） ----
  for (const m of modelsOf(p)) {
    const blob = m.img && !images[m.img] && await read(m.img);
    if (blob) await keepOriginal(m.img, blob);
  }

  await add('調査結果.xlsx', await makeReport(p, { photos, plans, today: `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}`, step: () => step('Excel') }));
  await add(`${DATA_DIR}/data.json`, JSON.stringify({ format: 'led-survey', version: 1, exportedAt: now.toISOString(), project: p, images }));
  await step('zip ');
  return { blob: zip.finish(), name: `${dir}_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.zip`, problems };
}

// 図面の下に入れる凡例（その図面・その階に出ているマークだけ）
function legendOf(p, floor, marks) {
  const map = new Map();
  for (const m of marks) {
    const k = `${m.shape}|${m.color}`;
    if (!map.has(k)) map.set(k, { shape: m.shape, color: m.color, n: 0 });
    map.get(k).n++;
  }
  return {
    title: `${floor || '階未設定'}　${marks.length ? `この図面の合計 ${marks.length}台` : 'マークなし'}`,
    legend: [...map.values()].map((g) => ({ ...g, text: `${kindOf(p, g.shape, g.color) || '（未入力）'}　${g.n}台` })),
  };
}
