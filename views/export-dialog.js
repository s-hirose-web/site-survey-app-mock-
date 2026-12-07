// 「調査結果を出力する」の窓：中身の確認 → 作っている間の進み具合 → 共有・保存
//   作り終わったあとにもう一度ボタンを押してもらうのは、iPad の共有の画面が「押した直後」でないと開けないため
import { el, modal, toast } from '../lib/dom.js?v=202612071813';
import { PICK_SHAPES, allMarks, floorList, floorSummary } from '../lib/data.js?v=202612071813';
import { ExportCancelled, exportProject } from '../lib/export.js?v=202612071813';

export function exportDialog(p) {
  const photos = floorList(p.floors).reduce((a, f) => a + floorSummary(p, f).photos, 0);
  const marks = allMarks(p);
  const noKind = marks.filter((m) => !m.kind).length;
  const old = marks.filter((m) => !PICK_SHAPES.includes(m.shape)).length;
  const noFloor = p.plans.filter((x) => !x.floors.length).length;
  const warns = [
    noKind && `器具の種類が未入力のマークが ${noKind}個あります（Excel に「（未入力）」と出ます）`,
    old && `なくした × のマークが ${old}個残っています（台数に入ります）`,
    noFloor && `階が未設定の図面が ${noFloor}枚あります（台数に入りません）`,
  ].filter(Boolean);
  modal('調査結果を出力する',
    el('div', {},
      el('p', {}, `「${p.name}」の調査結果を、1つの zip ファイルにまとめます。`),
      el('ul', {},
        el('li', {}, '調査結果の Excel（台数・写真一覧・図面メモ・型番）'),
        el('li', {}, `図面 ${p.plans.length}枚（マーク・線・凡例入り。共通の図面は階ごとに 1枚）`),
        el('li', {}, `写真 ${photos}枚（元の大きさのまま）`),
        el('li', {}, 'PC に取り込むためのデータ')),
      warns.map((w) => el('p', { class: 'warn' }, w)),
      el('p', { class: 'sub' }, 'ファイル名と中身に案件名が入ります。この端末の中で作り、自動でどこかへ送ることはありません。')),
    [{ label: 'やめる' }, { label: '出力する', class: 'primary', onclick: () => { run(p); } }]);
}

async function run(p) {
  const stop = new AbortController();
  const bar = el('progress', { class: 'export-bar', max: 1, value: 0 });
  const text = el('p', {}, '準備しています');
  const close = modal('出力しています', el('div', {}, text, bar, el('p', { class: 'sub' }, '終わるまで、この画面を開いたままにしてください')),
    [{ label: 'やめる', onclick: () => { stop.abort(); text.textContent = 'やめています…'; return false; } }], { locked: true });
  try {
    const out = await exportProject(p, { signal: stop.signal, onProgress: (n, all, what) => {
      bar.max = all; bar.value = n;
      if (!stop.signal.aborted) text.textContent = `${what}を作っています（${Math.floor((n / all) * 100)}%）`;
    } });
    close();
    finished(out);
  } catch (e) {
    close();
    if (e instanceof ExportCancelled) { toast('出力をやめました'); return; }
    console.error(e);
    modal('出力できませんでした', el('div', {}, el('p', {}, e?.message || String(e)), el('p', { class: 'sub' }, '調査のデータはそのまま残っています。')), [{ label: '閉じる' }]);
  }
}

function finished({ blob, name, problems }) {
  const file = new File([blob], name, { type: 'application/zip' });
  const canShare = !!navigator.canShare?.({ files: [file] });
  const mb = blob.size / 1024 / 1024;
  // どちらも窓は閉じない（送り先を間違えても、もう一度選べるように）
  const share = () => {
    navigator.share({ files: [file] }).catch((e) => { if (e?.name !== 'AbortError') toast('★共有の画面を開けませんでした。「この端末に保存」を試してください'); });
    return false;
  };
  const save = () => {
    const url = URL.createObjectURL(file);
    const a = el('a', { href: url, download: name, hidden: true });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return false;
  };
  modal('出力できました',
    el('div', {},
      el('p', { class: 'export-name' }, el('b', {}, name), `　${mb < 10 ? mb.toFixed(1) : Math.round(mb)}MB`),
      canShare && el('p', { class: 'sub' }, '「共有・保存」を押すと、「ファイル」に保存するか、送るアプリを選べます。'),
      el('p', { class: 'sub' }, 'この窓を閉じると zip は消えます（もう一度出力すれば作れます）。'),
      problems.length > 0 && el('div', {}, el('p', { class: 'warn' }, `うまく入れられなかった画像が ${problems.length}件あります`), el('ul', {}, problems.map((x) => el('li', {}, x))))),
    [
      { label: '閉じる', class: 'push-left' },
      { label: canShare ? 'この端末に保存' : '保存する', class: canShare ? '' : 'primary', onclick: save },
      ...(canShare ? [{ label: '共有・保存', class: 'primary', onclick: share }] : []),
    ], { locked: true });
}
