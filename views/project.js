// 案件情報：登録した情報と、現場調査で集めた情報（階ごと）を見る
//   ヘッダーに「案件情報　案件名」。左上の「戻る」で案件一覧へ ／「現場調査をはじめる」→ 現場調査画面
//   メニュー欄：「調査結果を出力する」→ 書き出し（写真は JPEG、階・場所・メモを中に書き込む）／「図面を登録する」→ 図面登録画面
//   建物全体の調査結果・階ごとの調査結果：器具ごとの台数（図面のマークの数。何階か共通の図面は階ごとに数える）
//   案件情報の「編集」：案件名・階数（最低階〜最上階）・特殊階を変える、案件を削除する
import { el, modal, notYet, setPageTitle, toast } from '../lib/dom.js?v=202612031730';
import { icon } from '../lib/icons.js?v=202612031730';
import { getProject, floorList, floorSummary, floorLabel, dateOf, saveProject, deleteProject, trySave, deleteBlobs, modelsOf,
  plansOf, planNote, allMarks, kindOf, marksOnFloor } from '../lib/data.js?v=202612031730';
import { markSvg } from '../lib/mark-svg.js?v=202612031730';

const LOW_OPTIONS = [-5, -4, -3, -2, -1, 1];
const HIGH_MAX = 60;
const QUICK_EXTRA = ['R', 'PH', 'RF', 'M2F'];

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
  setPageTitle('案件情報', p.name);
  // 器具の台数：階ごと（その階の図面のマーク）と建物全体（階ごとの合計）
  const allOrder = countFixtures(p, allMarks(p)).map((r) => `${r.shape}|${r.color}`);
  const sortRows = (rows) => rows.sort((a, b) => allOrder.indexOf(`${a.shape}|${a.color}`) - allOrder.indexOf(`${b.shape}|${b.color}`));
  const perFloor = floors.map((f) => {
    const rows = sortRows(countFixtures(p, marksOnFloor(p, f)));
    return { floor: f, plans: plansOf(p, f).length, rows, total: rows.reduce((a, r) => a + r.count, 0) };
  });
  const building = (() => {
    const map = new Map();
    for (const s of perFloor) for (const r of s.rows) {
      const k = `${r.shape}|${r.color}`;
      if (!map.has(k)) map.set(k, { ...r, count: 0 });
      map.get(k).count += r.count;
    }
    const rows = sortRows([...map.values()]);
    return { rows, total: rows.reduce((a, r) => a + r.count, 0) };
  })();
  const shared = p.plans.some((pl) => pl.floors.length > 1 && planNote(pl).marks.length);
  const unassignedMarks = p.plans.filter((pl) => !pl.floors.length).reduce((a, pl) => a + planNote(pl).marks.length, 0);

  main.append(
    el('div', { class: 'page-head' },
      el('a', { class: 'button switch-btn', href: '#/' }, icon('back', 20), '戻る'),
      el('span', { class: 'grow' }),
      el('a', { class: 'button primary', href: surveyUrl(resume) }, icon('play'), '現場調査をはじめる')),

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
        el('h3', {}, 'メニュー'),
        el('div', { class: 'menu-btns' },
          el('button', { onclick: () => exportDialog(p) }, icon('export'), '調査結果を出力する',
            el('small', {}, `写真 ${total('photos')}枚`)),
          el('a', { class: 'button', href: `${base}/plans` }, icon('plan'), '図面を登録する',
            el('small', { class: unassigned ? 'warn' : '' }, `${p.plans.length}枚登録済み${unassigned ? `（階が未設定 ${unassigned}枚）` : ''}`))))),

    // 器具の台数は図面のマークの数で数える（同じ形・同じ色＝同じ器具）
    el('section', { class: 'panel' },
      el('h3', {}, '建物全体の調査結果', el('small', { class: 'sub' }, `　全 ${building.total}台`)),
      fixtureList(building.rows, '図面にマークがまだありません'),
      shared && el('p', { class: 'sub' }, '何階か共通の図面（例：2F〜4F）のマークは、その階ごとに数えて足しています（「この階だけ」のマークはその階だけ、外したマークはその階では数えない）'),
      unassignedMarks > 0 && el('p', { class: 'warn' }, `階が未設定の図面のマーク ${unassignedMarks}個は数えていません（図面登録で階を選んでください）`)),

    el('section', { class: 'panel' },
      el('h3', {}, '階ごとの調査結果'),
      el('table', { class: 'table floor-fixtures' },
        el('thead', {}, el('tr', {}, ['階', '器具の台数', ''].map((h) => el('th', {}, h)))),
        el('tbody', {}, perFloor.map((s) => el('tr', { class: s.total ? '' : 'dim' },
          el('th', {}, s.floor),
          el('td', {}, s.plans ? fixtureList(s.rows, 'マークなし') : el('span', { class: 'sub' }, '図面なし')),
          el('td', { class: 'right' }, el('a', { class: 'button small', href: surveyUrl(s.floor) }, 'この階を調査', icon('next', 16)))))))),
  );
}

// マークを器具ごとにまとめる：[{ shape, color, kind, count }]（凡例と同じ順）
function countFixtures(p, marks) {
  const map = new Map();
  for (const m of marks) {
    const k = `${m.shape}|${m.color}`;
    if (!map.has(k)) map.set(k, { shape: m.shape, color: m.color, kind: kindOf(p, m.shape, m.color), count: 0 });
    map.get(k).count++;
  }
  return [...map.values()];
}

// 器具と台数の並び（●ダウンライト 4台 …）
const fixtureList = (rows, empty) => rows.length
  ? el('ul', { class: 'fixture-list' }, rows.map((r) => el('li', {},
      markSvg(r.shape, r.color, 18), el('span', {}, r.kind || '（種類未入力）'), el('b', {}, `${r.count}台`))))
  : el('span', { class: 'sub' }, empty);

// 案件情報の編集：案件名・階数・特殊階の変更と、案件の削除
function editProject(p) {
  const name = el('input', { type: 'text', maxlength: 100, autocomplete: 'off' });
  name.value = p.name;
  const lows = LOW_OPTIONS.includes(p.floors.low) ? LOW_OPTIONS : [...LOW_OPTIONS, p.floors.low].sort((a, b) => a - b);
  const low = el('select', {}, lows.map((n) => el('option', { value: n, selected: n === p.floors.low }, floorLabel(n))));
  const high = el('select', {}, Array.from({ length: Math.max(HIGH_MAX, p.floors.high) }, (_, i) => i + 1)
    .map((n) => el('option', { value: n, selected: n === p.floors.high }, floorLabel(n))));
  const extra = [...p.floors.extra];
  const extraInput = el('input', { type: 'text', placeholder: '例：R、PH', maxlength: 10, autocomplete: 'off' });
  const extraChips = el('div', { class: 'chips' });
  const preview = el('div', { class: 'chips' });
  const err = el('p', { class: 'err' });
  const floors = () => ({ low: Number(low.value), high: Number(high.value), extra: [...extra] });
  const before = new Set(floorList(p.floors));
  function refresh() {
    extraChips.replaceChildren(...(extra.length
      ? extra.map((x, i) => el('span', { class: 'chip' }, x,
          el('button', { class: 'chip-x', 'aria-label': `${x} を外す`, onclick: () => { extra.splice(i, 1); refresh(); } }, icon('close', 16))))
      : [el('span', { class: 'sub' }, 'なし')]));
    const f = floors();
    preview.replaceChildren(...(f.low > f.high
      ? [el('span', { class: 'err' }, '最低階が最上階より上になっています')]
      : floorList(f).map((x) => el('span', { class: `chip ghost${before.has(x) ? '' : ' new'}` }, x))));
  }
  function addExtra(v) {
    v = String(v).trim();
    if (!v) return;
    if (extra.includes(v) || floorList({ ...floors(), extra: [] }).includes(v)) return toast(`${v} はもうあります`);
    extra.push(v); extraInput.value = ''; refresh();
  }
  low.addEventListener('change', refresh);
  high.addEventListener('change', refresh);
  extraInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(extraInput.value); } });
  refresh();

  modal('案件情報の編集',
    el('div', {},
      el('label', { class: 'field' }, el('span', { class: 'label' }, '案件名'), name),
      el('div', { class: 'field' },
        el('span', { class: 'label' }, '階数'),
        el('div', { class: 'row' },
          el('label', { class: 'inline' }, '最低階', low),
          el('span', { class: 'sub' }, '〜'),
          el('label', { class: 'inline' }, '最上階', high))),
      el('div', { class: 'field' },
        el('span', { class: 'label' }, '特殊階'),
        extraChips,
        el('div', { class: 'row' }, QUICK_EXTRA.map((x) => el('button', { onclick: () => addExtra(x) }, icon('plus', 18), x))),
        el('div', { class: 'row nowrap' },
          el('span', { class: 'grow' }, extraInput),
          el('button', { onclick: () => addExtra(extraInput.value) }, icon('plus', 18), '追加')),
        el('small', { class: 'sub' }, '最上階の上に、追加した順に積み上げます（例：R → PH）')),
      el('div', { class: 'field' }, el('span', { class: 'label' }, '階（上から）'), preview),
      err),
    [
      { label: 'この案件を削除', class: 'danger push-left', onclick: () => confirmDelete(p) },
      { label: 'やめる' },
      { label: '保存', class: 'primary', onclick: () => {
        const v = name.value.trim();
        const f = floors();
        if (!v) { err.textContent = '案件名を入れてください'; return false; }
        if (f.low > f.high) { err.textContent = '階数を見直してください'; return false; }
        // なくなる階に調査の中身（場所・写真）があれば、消してよいか聞く
        const after = new Set(floorList(f));
        const gone = [...before].filter((x) => !after.has(x));
        const lost = gone.map((x) => ({ floor: x, ...floorSummary(p, x) })).filter((s) => s.places || s.photos);
        const apply = () => {
          p.name = v;
          p.floors = f;
          const blobs = dropFloors(p, gone);
          const used = new Set(modelsOf(p).map((m) => m.img));
          trySave(async () => { await saveProject(p); await deleteBlobs(...blobs.filter((id) => !used.has(id))); })
            .then((ok) => { if (ok) { if (gone.length) toast(`${gone.join('・')} を外しました`); dispatchEvent(new HashChangeEvent('hashchange')); } });
        };
        if (!lost.length) { apply(); return; }
        modal('階を外す', el('div', {},
          el('p', {}, '次の階を外すと、その階の調査の中身も消えます。'),
          el('ul', {}, lost.map((s) => el('li', {}, `${s.floor}：場所 ${s.places}か所・写真 ${s.photos}枚`))),
          el('p', { class: 'sub' }, 'その階に付けていた図面は消えません（階が未設定になります）。'),
          el('p', { class: 'warn' }, '元に戻せません。')), [
          { label: 'やめる' },
          { label: '外して保存', class: 'danger', onclick: () => { apply(); closeEdit(); } },
        ]);
        return false; // 編集の窓は、外すと決めたときに閉じる
      } },
    ]);
  const closeEdit = () => document.querySelectorAll('.modal-back').forEach((b) => b.remove());
  setTimeout(() => name.focus(), 50);
}

// 外した階の調査の中身を消し、図面からその階を外す。消す画像の ID を返す
function dropFloors(p, gone) {
  const blobs = [];
  for (const f of gone) {
    for (const pl of p.survey[f]?.places || []) for (const ph of pl.photos) blobs.push(ph.blob, ph.thumb);
    delete p.survey[f];
  }
  for (const plan of p.plans) {
    plan.floors = plan.floors.filter((x) => !gone.includes(x));
    // 外した階だけのマーク・線は消し、「その階でだけ外した」の印も消す
    for (const key of ['marks', 'strokes']) {
      if (!plan[key]) continue;
      plan[key] = plan[key].filter((it) => !gone.includes(it.only)).map((it) => {
        if (!it.hide?.some((x) => gone.includes(x))) return it;
        const hide = it.hide.filter((x) => !gone.includes(x));
        const out = { ...it, hide };
        if (!hide.length) delete out.hide;
        return out;
      });
    }
  }
  return blobs.filter(Boolean);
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
