// 案件情報：登録した情報と、現場調査で集めた情報（階ごと）を見る
//   「図面登録」→ 図面登録画面 ／「現場調査をはじめる」→ 現場調査画面
//   「調査結果を出力する」→ 書き出し（写真は JPEG、階・場所・メモを中に書き込む）
//   右上の「案件一覧」で一覧に戻る
import { el, modal, notYet, toast } from '../lib/dom.js?v=202612011709';
import { icon } from '../lib/icons.js?v=202612011709';
import { getProject, floorList, floorSummary, floorLabel, dateOf, saveProject, deleteProject, trySave } from '../lib/data.js?v=202612011709';

export async function render(main, { projectId }) {
  const p = getProject(projectId);
  if (!p) { main.append(el('div', { class: 'empty' }, 'この案件は見つかりません。', el('br'), el('a', { href: '#/' }, '案件一覧へ'))); return; }
  const floors = floorList(p.floors);
  const sums = floors.map((f) => ({ floor: f, ...floorSummary(p, f) }));
  const total = (k) => sums.reduce((a, s) => a + s[k], 0);
  const base = `#/p/${encodeURIComponent(p.id)}`;
  const surveyUrl = (f) => `${base}/survey/${encodeURIComponent(f)}`;
  // 続きから：最後に写真がある階、なければいちばん下の階
  const resume = [...sums].reverse().find((s) => s.photos > 0)?.floor || floors[floors.length - 1];
  const unassigned = p.plans.filter((x) => !x.floors.length).length;

  main.append(
    el('div', { class: 'page-head' },
      el('h2', { class: 'grow' }, p.name),
      el('a', { class: 'button', href: `${base}/plans` }, icon('plan'), '図面登録'),
      el('button', { onclick: () => exportDialog(p) }, icon('export'), '調査結果を出力する'),
      el('a', { class: 'button primary', href: surveyUrl(resume) }, icon('play'), '現場調査をはじめる'),
      el('a', { class: 'button', href: '#/' }, icon('projects'), '案件一覧')),

    el('div', { class: 'cols' },
      el('section', { class: 'panel' },
        el('div', { class: 'panel-head' }, el('h3', {}, '案件情報'), el('button', { class: 'small', onclick: () => editProject(p) }, icon('edit', 18), '編集')),
        el('dl', { class: 'kv' },
          el('dt', {}, '案件名'), el('dd', {}, p.name),
          el('dt', {}, '階数'), el('dd', {}, `${floorLabel(p.floors.low)}〜${floorLabel(p.floors.high)}`),
          el('dt', {}, '特殊階'), el('dd', {}, p.floors.extra.length ? p.floors.extra.join('、') : 'なし'),
          el('dt', {}, '登録日'), el('dd', {}, dateOf(p.createdAt)),
          el('dt', {}, '更新日'), el('dd', {}, dateOf(p.updatedAt)))),
      el('section', { class: 'panel' },
        el('h3', {}, '調査の状況'),
        el('div', { class: 'stats' },
          stat('調査済みの階', `${sums.filter((s) => s.photos > 0).length} / ${floors.length}`),
          stat('図面', `${p.plans.length} 枚`, unassigned ? `うち階が未設定 ${unassigned} 枚` : ''),
          stat('写真', `${total('photos')} 枚`),
          stat('メモ付きの写真', `${total('memos')} 枚`)))),

    el('section', { class: 'panel' },
      el('h3', {}, '階ごとの調査結果'),
      el('table', { class: 'table' },
        el('thead', {}, el('tr', {}, ['階', '図面', '場所', '写真', 'メモ', ''].map((h) => el('th', {}, h)))),
        el('tbody', {}, sums.map((s) => el('tr', { class: s.photos ? '' : 'dim' },
          el('th', {}, s.floor),
          el('td', {}, s.plans ? el('span', { class: 'pill ok' }, 'あり') : el('span', { class: 'pill' }, 'なし')),
          el('td', {}, s.places || '－'),
          el('td', {}, s.photos || '－'),
          el('td', {}, s.memos || '－'),
          el('td', { class: 'right' }, el('a', { class: 'button small', href: surveyUrl(s.floor) }, 'この階を調査', icon('next', 16)))))))),
  );
}

const stat = (label, value, note) => el('div', { class: 'stat' }, el('small', {}, label), el('b', {}, value), note && el('small', { class: 'warn' }, note));

// 案件情報の編集：今は案件名の変更と、案件の削除（階数の変更はあとで）
function editProject(p) {
  const name = el('input', { type: 'text', maxlength: 100, autocomplete: 'off' });
  name.value = p.name;
  const err = el('p', { class: 'err' });
  modal('案件情報の編集',
    el('div', {},
      el('label', { class: 'field' }, el('span', { class: 'label' }, '案件名'), name),
      el('p', { class: 'sub' }, '階数・特殊階の変更はまだできません'),
      err),
    [
      { label: 'この案件を削除', class: 'danger push-left', onclick: () => confirmDelete(p) },
      { label: 'やめる' },
      { label: '保存', class: 'primary', onclick: () => {
        const v = name.value.trim();
        if (!v) { err.textContent = '案件名を入れてください'; return false; }
        p.name = v;
        trySave(saveProject(p)).then((ok) => { if (ok) dispatchEvent(new HashChangeEvent('hashchange')); });
      } },
    ]);
  setTimeout(() => name.focus(), 50);
}

function confirmDelete(p) {
  const s = floorList(p.floors).map((f) => floorSummary(p, f));
  const photos = s.reduce((a, x) => a + x.photos, 0);
  modal('案件を削除',
    el('div', {},
      el('p', {}, `「${p.name}」を削除します。`),
      el('p', { class: 'warn' }, `写真 ${photos}枚・図面 ${p.plans.length}枚もこの端末から消えます。元に戻せません。`)),
    [
      { label: 'やめる' },
      { label: '削除する', class: 'danger', onclick: async () => {
        if (await trySave(deleteProject(p))) { toast('案件を削除しました'); location.hash = '#/'; }
      } },
    ]);
}

function exportDialog(p) {
  modal('調査結果を出力する',
    el('div', {},
      el('p', {}, `「${p.name}」の調査結果を書き出します。`),
      el('ul', {},
        el('li', {}, '写真と図面は JPEG に変換します'),
        el('li', {}, '各 JPEG の中に「階・場所・メモ」を書き込みます'),
        el('li', {}, '案件名は JPEG の中に書き込みません（写真だけが外に出たときに備えて）'))),
    [{ label: 'やめる' }, { label: '出力する', class: 'primary', onclick: notYet('調査結果の出力') }]);
}
