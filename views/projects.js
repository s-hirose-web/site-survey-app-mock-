// 案件一覧：保存した案件を並べる。行を押すと案件画面へ。右上の「新規追加」で案件情報登録へ
// 一覧の上の「取り込み」欄：iPad で調査して出力したデータを、PC で開くときに取り込む（ドラッグ＆ドロップかクリックで選ぶ）
//   出力データには案件名を入れない（漏れたときの備え）ので、取り込むときに案件名を付けるか、既存の案件を選ぶ
// モック：ファイルを受け取って確認の窓を出すところまで。中身の読み込みはまだ
import { el, modal, pickFiles, toast } from '../lib/dom.js?v=202612011759';
import { icon } from '../lib/icons.js?v=202612011759';
import { listProjects, floorList, floorSummary, dateOf } from '../lib/data.js?v=202612011759';

const IMPORT_ACCEPT = '.zip,.jpg,.jpeg,.json'; // 形は「調査結果を出力する」と合わせて決める

export async function render(main) {
  const list = listProjects();
  main.append(
    el('div', { class: 'page-head' },
      el('span', { class: 'sub grow' }, `${list.length}件`),
      el('a', { class: 'button primary', href: '#/new' }, icon('plus'), '新規追加')),
    importZone(list),
    list.length
      ? el('ul', { class: 'rows' }, list.map(row))
      : el('div', { class: 'empty' }, 'まだ案件はありません。右上の「新規追加」から登録してください。'),
  );
}

// 取り込み欄（ドラッグ＆ドロップ、またはクリックで選ぶ）
function importZone(list) {
  const zone = el('button', { class: 'drop-zone', onclick: async () => { const f = await pickFiles({ accept: IMPORT_ACCEPT, multiple: true }); if (f.length) confirmImport(f, list); } },
    icon('import', 30),
    el('span', {},
      el('b', {}, '調査データを取り込む'),
      el('small', {}, 'ここにファイルをドラッグ＆ドロップ、またはクリックして選ぶ（現場で出力したデータ）')));
  let depth = 0; // 中の文字の上を通るたびに出入りが起きるので数えておく
  zone.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; zone.classList.remove('over'); } });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  zone.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; zone.classList.remove('over');
    const files = [...e.dataTransfer.files];
    if (files.length) confirmImport(files, list);
  });
  return zone;
}

// 取り込む前の確認：新しい案件にするか、既存の案件に足すか
function confirmImport(files, list) {
  const size = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const name = el('input', { type: 'text', placeholder: '例：グランドハイツ中央', maxlength: 100, autocomplete: 'off' });
  const target = el('select', { disabled: !list.length }, list.length ? list.map((p) => el('option', { value: p.id }, p.name)) : el('option', {}, '（案件がありません）'));
  const err = el('p', { class: 'err' });
  const radio = (value, checked, label, field) => el('label', { class: 'import-choice' },
    el('input', { type: 'radio', name: 'import-to', value, checked, onchange: sync }), el('span', {}, label), field);
  const choices = el('div', {},
    radio('new', true, '新しい案件として取り込む', name),
    radio('add', false, '既存の案件に足す', target));
  function sync() {
    const to = choices.querySelector('input:checked').value;
    name.disabled = to !== 'new'; target.disabled = to !== 'add' || !list.length;
  }
  sync();

  modal('調査データを取り込む',
    el('div', {},
      el('ul', { class: 'file-list' }, files.map((f) => el('li', {}, icon('projects', 18), el('span', { class: 'grow' }, f.name), el('small', {}, size(f.size))))),
      el('p', { class: 'sub' }, '出力したデータには案件名が入っていません。案件名を付けるか、足す先の案件を選んでください。'),
      choices, err),
    [
      { label: 'やめる' },
      { label: '取り込む', class: 'primary', onclick: () => {
        const to = choices.querySelector('input:checked').value;
        if (to === 'new' && !name.value.trim()) { err.textContent = '案件名を入れてください'; return false; }
        toast('取り込みはまだ作っていません（モック）');
      } },
    ]);
  setTimeout(() => name.focus(), 50);
}

function row(p) {
  const floors = floorList(p.floors);
  const sums = floors.map((f) => floorSummary(p, f));
  const photos = sums.reduce((a, s) => a + s.photos, 0);
  const done = sums.filter((s) => s.photos > 0).length;
  return el('li', {},
    el('a', { class: 'row-link', href: `#/p/${encodeURIComponent(p.id)}` },
      el('span', { class: 'row-icon' }, icon('building', 26)),
      el('span', { class: 'row-main' },
        el('b', {}, p.name),
        el('small', {}, `${floors[floors.length - 1]}〜${floors[0]}（${floors.length}階）・調査済み ${done}/${floors.length}階・写真 ${photos}枚`)),
      el('span', { class: 'row-date' }, `更新 ${dateOf(p.updatedAt)}`),
      icon('next', 20)));
}
