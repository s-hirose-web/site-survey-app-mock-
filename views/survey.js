// 現場調査画面
//  左：見る場所（写真の一覧 ⇔ 写真1枚 ⇔ 図面）。図面には ●▲■× のマーク（器具の種類・色）を置ける
//      同じ形・同じ色のマークは同じ器具：すでにあれば聞かずにその種類で置く。初めての組み合わせのときだけ種類を入れてもらう
//  右：メニュー（階・場所・写真。図面を見ているときは 階・図面のメモ・マークの一覧）。× で閉じられる
//
//  図面：図面登録画面で「この図面は何階か」を決めておくと、その階で「図面」を押すだけで出る
//        図面のメモ・マークは図面に持つ（2F〜4F 共通の図面なら、どの階で見ても同じ）
//  写真：右で選んでいる「場所」に追加される（種類は分けない）
// 追加・変更したものは、そのたびにこの端末の中（IndexedDB）に保存する
import { el, modal, pickImages, setPageTitle, toast } from '../lib/dom.js?v=202612011759';
import { icon } from '../lib/icons.js?v=202612011759';
import { createPlanCanvas, PEN_WIDTHS } from '../lib/plan-canvas.js?v=202612011759';
import { getProject, floorList, floorSummary, floorData, plansOf, planNote, newId, MARK_SHAPES, COLORS, KIND_SUGGEST, allMarks, kindOf, setKind,
  imgFor, savePhoto, deleteBlobs, saveProject, trySave } from '../lib/data.js?v=202612011759';

// 画面を作り直しても覚えておくもの
let menuOpen = true;                          // 右のメニューを開いているか
let planMode = false;                         // 図面を見ているか（階を変えても図面のまま）
const tool = { mode: 'pen', shape: null, color: COLORS[1].value, width: 1 }; // 書き込みの道具（最初は赤・中）
let pv = null;                                // 図面の表示と書き込み（lib\plan-canvas.js）
const LABELS_KEY = 'led-survey-mark-labels';
let showLabels = localStorage.getItem(LABELS_KEY) !== '0'; // 図面のマークの横に器具の種類を出すか（この端末で覚えておく）

export async function render(main, { projectId, floor }) {
  const p = getProject(projectId);
  if (!p) { main.append(el('div', { class: 'empty' }, 'この案件は見つかりません。', el('br'), el('a', { href: '#/' }, '案件一覧へ'))); return; }
  const floors = floorList(p.floors);
  if (!floors.includes(floor)) floor = floors[floors.length - 1];
  setPageTitle('現場調査', p.name);
  const data = floorData(p, floor);
  const plans = plansOf(p, floor);
  const base = `#/p/${encodeURIComponent(p.id)}`;
  const floorUrl = (f) => `${base}/survey/${encodeURIComponent(f)}`;

  // 画面の中だけの状態（階を変えると URL が変わり、作り直される）
  const state = {
    view: planMode && plans.length ? { kind: 'plan', index: 0 } : null,
    place: data.places[0]?.name || null,
  };

  main.className = 'full';
  const stage = el('section', { class: 'stage' });
  const menu = el('aside', { class: 'survey-menu' });
  const survey = el('div', { class: 'survey' }, stage, menu);
  main.append(survey);

  function draw() {
    pv?.destroy(); pv = null;
    planMode = state.view?.kind === 'plan';
    survey.classList.toggle('menu-closed', !menuOpen);
    stage.replaceChildren(state.view ? viewer(state.view) : grid());
    drawMenu();
  }
  const toggleMenu = () => { menuOpen = !menuOpen; draw(); };
  // メニューを閉じているときだけ「開く」ボタンを出す（開いているときはメニューの × で閉じる）
  const menuOpenBtn = () => !menuOpen && el('button', { class: 'icon-btn', 'aria-label': 'メニューを開く', title: 'メニューを開く', onclick: toggleMenu }, icon('menu'));

  // 図面 ⇔ 写真 の切り替え
  function viewSwitchBtn() {
    if (state.view?.kind === 'plan') return el('button', { class: 'switch-btn', onclick: () => { state.view = null; draw(); } }, icon('image'), '写真');
    return el('button', { class: `switch-btn${plans.length ? '' : ' off'}`,
      onclick: () => {
        if (!plans.length) { toast(`${floor} の図面はまだありません。案件情報 →「図面登録」で登録できます`); return; }
        state.view = { kind: 'plan', index: 0 }; draw();
      } }, icon('plan'), '図面');
  }

  // ================= 左：写真の一覧（場所ごと） =================
  function grid() {
    const s = floorSummary(p, floor);
    const head = el('div', { class: 'stage-head' },
      el('a', { class: 'back', href: base }, icon('back', 20), '案件に戻る'),
      el('h2', {}, `${floor} の写真`),
      el('span', { class: 'sub' }, `${s.photos}枚`),
      el('span', { class: 'grow' }),
      viewSwitchBtn(), menuOpenBtn());
    const body = el('div', { class: 'stage-body' },
      data.places.length
        ? data.places.map((pl) => el('div', { class: `place-block${pl.name === state.place ? ' current' : ''}` },
            el('h3', {},
              el('button', { class: 'place-name', onclick: () => { state.place = pl.name; draw(); } }, icon('place', 18), pl.name),
              el('small', {}, `${pl.photos.length}枚`),
              pl.name === state.place && el('span', { class: 'pill on-pill' }, '撮影先')),
            pl.photos.length
              ? el('div', { class: 'thumbs' }, pl.photos.map((ph) => thumb(ph, pl.name)))
              : el('p', { class: 'sub' }, 'まだ写真がありません')))
        : el('div', { class: 'empty' },
            icon('camera', 40), el('br'),
            `${floor} の写真はまだありません。`, el('br'),
            '右のメニューで「場所」を登録して、写真を撮ってください。'));
    return el('div', { class: 'stage-inner' }, head, body);
  }

  function thumb(ph, place) {
    return el('button', { class: 'thumb', onclick: () => { state.view = { kind: 'photo', photo: ph, place }; draw(); } },
      imgFor(ph.thumb || ph.blob, { class: 'ph', alt: '' }),
      ph.strokes?.length > 0 && el('span', { class: 'thumb-badge', title: '書き込みあり' }, icon('pen', 16)), // 一覧の小さい画像には線は入らないので印を出す
      el('span', { class: 'thumb-memo' }, ph.memo || 'メモなし'));
  }

  // ================= 左：1枚を大きく表示（図面 or 写真） =================
  function viewer(v) {
    const isPlan = v.kind === 'plan';
    const title = isPlan ? `${floor} の図面` : `${floor}・${v.place}`;

    // 前後に移る：写真なら同じ階の写真の中、図面なら同じ階の図面の中
    const flat = data.places.flatMap((pl) => pl.photos.map((photo) => ({ photo, place: pl.name })));
    const idx = isPlan ? v.index : flat.findIndex((x) => x.photo === v.photo);
    const count = isPlan ? plans.length : flat.length;
    const go = (d) => {
      if (isPlan) { if (plans[idx + d]) state.view = { kind: 'plan', index: idx + d }; }
      else { const n = flat[idx + d]; if (n) state.view = { kind: 'photo', ...n }; }
      draw();
    };
    const what = isPlan ? '図面' : '写真';

    // 図面も写真も同じ部品で表示する（拡大縮小・ペン・消しゴム・元に戻す）。マークは図面だけ
    const wrap = el('div', { class: 'canvas-wrap' });
    if (!isPlan && tool.mode === 'mark') Object.assign(tool, { mode: 'pen', shape: null });
    pv = createPlanCanvas({
      plan: isPlan ? planNote(plans[v.index]) : v.photo,
      getTool: () => ({ mode: tool.mode, color: tool.color, width: PEN_WIDTHS[tool.width].px }),
      markEl: (m) => [markSvg(m.shape, m.color, 28), showLabels && el('span', { class: 'mark-label' }, m.kind || '？')],
      onPlaceMark: (x, y) => isPlan && placeMark(plans[v.index], x, y),
      onEditMark: (m) => isPlan && editMark(plans[v.index], m),
      onChange: ({ marks } = {}) => { saveProject(p, { soon: true }); paintTools(); if (marks) drawMenu(); }, // マークが変わったら凡例も
    });
    wrap.append(pv.el, toolsBox);
    paintTools();

    const memo = !isPlan && el('textarea', { rows: 2, placeholder: 'テキストのメモ（例：ダウンライト 4台、1台点灯不良）' }, v.photo.memo);
    return el('div', { class: 'viewer' },
      el('div', { class: 'stage-head' },
        !isPlan && el('button', { onclick: () => { state.view = null; draw(); } }, icon('back', 20), '一覧'),
        el('h2', {}, title),
        count > 1 && el('button', { class: 'icon-btn', 'aria-label': `前の${what}`, disabled: idx <= 0, onclick: () => go(-1) }, icon('back')),
        count > 1 && el('span', { class: 'sub' }, `${idx + 1} / ${count}`),
        count > 1 && el('button', { class: 'icon-btn', 'aria-label': `次の${what}`, disabled: idx >= count - 1, onclick: () => go(1) }, icon('next')),
        el('span', { class: 'grow' }),
        viewSwitchBtn(), menuOpenBtn()),
      wrap,
      !isPlan && el('div', { class: 'memo-bar' },
        icon('memo'), memo,
        el('button', { class: 'primary', onclick: async () => { v.photo.memo = memo.value.trim(); if (await trySave(saveProject(p))) toast('メモを保存しました'); } }, '保存'),
        el('button', { class: 'icon-btn danger', 'aria-label': 'この写真を削除', title: 'この写真を削除', onclick: () => deletePhoto(v) }, icon('trash'))));
  }

  function deletePhoto(v) {
    modal('写真を削除', el('p', {}, `「${v.place}」の写真を 1枚削除します。元に戻せません。`), [
      { label: 'やめる' },
      { label: '削除する', class: 'danger', onclick: async () => {
        const pl = data.places.find((x) => x.name === v.place);
        pl.photos.splice(pl.photos.indexOf(v.photo), 1);
        state.view = null;
        draw();
        await trySave(async () => { await saveProject(p); await deleteBlobs(v.photo.blob, v.photo.thumb); });
      } },
    ]);
  }

  // 書き込みの道具（図面・写真の左上に縦に並べる）。押しても作り直さない（拡大した位置のまま）
  const toolsBox = el('div', { class: 'tools' });
  function setTool(t) { Object.assign(tool, t); paintTools(); pv?.refreshMarks(); }
  function paintTools() {
    const btn = (on, label, child, onclick, extra = {}) => el('button', { class: `icon-btn${on ? ' on' : ''}`, 'aria-label': label, title: label, onclick, ...extra }, child);
    const w = PEN_WIDTHS[tool.width];
    toolsBox.replaceChildren(...[
      btn(tool.mode === 'pen', 'ペン', icon('pen'), () => setTool({ mode: 'pen', shape: null })),
      btn(false, `線の太さ：${w.label}（押すと変わる）`, el('span', { class: 'width-label' }, w.label), () => setTool({ width: (tool.width + 1) % PEN_WIDTHS.length })),
      COLORS.map((c) => btn(tool.color === c.value, `色：${c.label}`, el('i', { class: 'dot', 'data-c': c.value }),
        () => setTool({ color: c.value, mode: tool.mode === 'eraser' ? 'pen' : tool.mode }))),
      el('hr'),
      state.view?.kind === 'plan' && Object.keys(MARK_SHAPES).map((s) => btn(tool.mode === 'mark' && tool.shape === s, `マーク ${MARK_SHAPES[s]}`, markSvg(s, tool.color, 22),
        () => {
          setTool({ mode: 'mark', shape: s });
          const k = kindOf(p, s, tool.color);
          toast(k ? `図面をタップすると「${k}」のマークを置けます` : `図面をタップすると ${MARK_SHAPES[s]} のマークを置けます（初めてなので器具の種類を聞きます）`);
        })),
      state.view?.kind === 'plan' && el('hr'),
      btn(tool.mode === 'eraser', state.view?.kind === 'plan' ? '消しゴム（触れた線・マークを消す）' : '消しゴム（触れた線を消す）', icon('eraser'), () => setTool({ mode: 'eraser', shape: null })),
      btn(false, '元に戻す', icon('undo'), () => pv?.undo(), { disabled: !pv?.canUndo() }),
      btn(false, '全体を表示', icon('fit'), () => pv?.fit())].flat().filter(Boolean)); // 写真のときはマークの道具を出さない
  }

  // マークを変えたあと：図面と右のメニューだけ描き直す（拡大した位置はそのまま）
  function refreshPlan() { pv?.refreshMarks(); drawMenu(); paintTools(); }
  function setShowLabels(on) { showLabels = on; localStorage.setItem(LABELS_KEY, on ? '1' : '0'); pv?.refreshMarks(); }

  // 図面をタップしてマークを置く：同じ形・同じ色がもうあれば、聞かずにその器具として置く
  function placeMark(plan, x, y) {
    const m = { id: null, shape: tool.shape, color: tool.color, x, y, kind: kindOf(p, tool.shape, tool.color) };
    if (!m.kind) return editMark(plan, m); // 初めての組み合わせ → 器具の種類を入れてもらう
    m.id = newId();
    pv?.beforeChange(); // 「元に戻す」で取り消せるように
    planNote(plan).marks.push(m);
    refreshPlan();
    trySave(saveProject(p));
  }

  // マークの登録・変更（器具の種類・形・色）
  //   器具の種類は「同じ形・同じ色」で 1つ。変えると、案件の中の同じ形・同じ色のマーク全部が変わる
  function editMark(plan, m) {
    const isNew = !m.id;
    const pick = { shape: m.shape, color: m.color };
    const kind = el('input', { type: 'text', list: 'kind-list', placeholder: '例：ダウンライト', autocomplete: 'off' });
    kind.value = m.kind;
    const hint = el('p', { class: 'sub' });
    const shapes = el('div', { class: 'row' });
    const colors = el('div', { class: 'row' });
    const same = () => allMarks(p).filter((x) => x !== m && x.shape === pick.shape && x.color === pick.color).length;
    const paint = () => {
      shapes.replaceChildren(...Object.keys(MARK_SHAPES).map((s) => el('button', { class: `icon-btn${pick.shape === s ? ' on' : ''}`, 'aria-label': MARK_SHAPES[s], onclick: () => repick({ shape: s }) }, markSvg(s, pick.color, 24))));
      colors.replaceChildren(...COLORS.map((c) => el('button', { class: `icon-btn${pick.color === c.value ? ' on' : ''}`, 'aria-label': c.label, onclick: () => repick({ color: c.value }) }, el('i', { class: 'dot', 'data-c': c.value }))));
      const n = same();
      hint.textContent = n ? `同じ形・同じ色のマークがほかに ${n}個あります。器具の種類を変えると、それも全部変わります` : '';
    };
    // 形・色を変えたら、その組み合わせの器具の種類を入れ直す（もうある組み合わせなら、その種類にそろえる）
    const repick = (t) => { Object.assign(pick, t); const k = kindOf(p, pick.shape, pick.color); if (k) kind.value = k; paint(); };
    paint();
    const note = planNote(plan);
    const buttons = [
      { label: 'やめる' },
      { label: isNew ? '置く' : '保存', class: 'primary', onclick: () => {
        Object.assign(m, pick, { kind: kind.value.trim() });
        delete m.place; // 前の版の「場所」は使わない
        if (isNew) { m.id = newId(); pv?.beforeChange(); note.marks.push(m); }
        if (m.kind) setKind(p, m.shape, m.color, m.kind);
        refreshPlan();
        trySave(saveProject(p));
      } },
    ];
    if (!isNew) buttons.unshift({ label: 'このマークを削除', class: 'danger push-left', onclick: () => { pv?.beforeChange(); note.marks.splice(note.marks.indexOf(m), 1); refreshPlan(); trySave(saveProject(p)); } });
    const known = [...new Set([...allMarks(p).map((x) => x.kind).filter(Boolean), ...KIND_SUGGEST])];
    modal(isNew ? 'マークを置く' : 'マークを変更',
      el('div', { class: 'mark-form' },
        el('label', { class: 'field' }, el('span', { class: 'label' }, '器具の種類'), kind),
        el('div', { class: 'field' }, el('span', { class: 'label' }, '形'), shapes),
        el('div', { class: 'field' }, el('span', { class: 'label' }, '色'), colors),
        hint,
        el('datalist', { id: 'kind-list' }, known.map((k) => el('option', { value: k })))),
      buttons);
    if (isNew) setTimeout(() => kind.focus(), 50);
  }

  // ================= 右：メニュー =================
  function drawMenu() {
    const i = floors.indexOf(floor);
    const isPlan = state.view?.kind === 'plan';
    const floorSelect = el('select', { class: 'grow', 'aria-label': '階', onchange: (e) => { location.hash = floorUrl(e.target.value); } },
      floors.map((f) => { const n = floorSummary(p, f).photos; return el('option', { value: f, selected: f === floor }, n ? `${f}（写真 ${n}）` : f); }));

    menu.replaceChildren(
      el('div', { class: 'menu-top' },
        el('span', { class: 'sub' }, 'メニュー'),
        el('button', { class: 'icon-btn', 'aria-label': 'メニューを閉じる', onclick: toggleMenu }, icon('close'))),

      // 階：ドロップダウン＋上下ボタン
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('building', 18), '階'),
        el('div', { class: 'row nowrap' },
          floorSelect,
          el('a', { class: `button icon-btn${i <= 0 ? ' disabled' : ''}`, 'aria-label': '上の階', href: i > 0 ? floorUrl(floors[i - 1]) : null }, '▲'),
          el('a', { class: `button icon-btn${i >= floors.length - 1 ? ' disabled' : ''}`, 'aria-label': '下の階', href: i < floors.length - 1 ? floorUrl(floors[i + 1]) : null }, '▼'))),

      ...(isPlan ? planMenu(plans[state.view.index]) : photoMenu()),
    );
  }

  // 写真を見ているとき：場所・写真
  function photoMenu() {
    const placeSelect = el('select', { class: 'grow', 'aria-label': '場所', disabled: !data.places.length, onchange: (e) => { state.place = e.target.value; draw(); } },
      data.places.length
        ? data.places.map((pl) => el('option', { value: pl.name, selected: pl.name === state.place }, pl.name))
        : el('option', {}, '（場所がありません）'));
    return [
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('place', 18), '場所'),
        el('div', { class: 'row nowrap' }, placeSelect, el('button', { onclick: addPlace }, icon('plus', 18), '新規'))),
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('camera', 18), '写真', el('small', {}, state.place ? `→ ${state.place}` : '（先に場所を登録）')),
        el('div', { class: 'row2' },
          el('button', { class: 'shoot-btn primary', disabled: !state.place, onclick: () => addPhotos(true) }, icon('camera', 30), '撮影'),
          el('button', { class: 'shoot-btn', disabled: !state.place, onclick: () => addPhotos(false) }, icon('image', 30), 'アルバムから追加'))),
    ];
  }

  // 図面を見ているとき：図面のメモ・マークの一覧
  function planMenu(plan) {
    const note = planNote(plan);
    const memo = el('textarea', { rows: 4, placeholder: 'この図面についてのメモ（出力するとき、図面の画像と一緒に保存）', oninput: () => { note.memo = memo.value; saveProject(p, { soon: true }); } }, note.memo);
    return [
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('memo', 18), '図面のメモ', el('small', {}, plan.floors.length > 1 ? `${plan.floors.join('・')} 共通` : floor)),
        memo),
      // マークの凡例：同じ形・同じ色（＝同じ器具）は 1行にまとめて、この図面での個数を出す
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('place', 18), 'マーク（凡例）', el('small', {}, `${note.marks.length}個`)),
        el('label', { class: 'check-row' },
          el('input', { type: 'checkbox', checked: showLabels, onchange: (e) => setShowLabels(e.target.checked) }),
          '図面のマークの横に器具の種類を出す'),
        note.marks.length
          ? el('ul', { class: 'mark-list' }, legendOf(note.marks).map((g) => el('li', {},
              el('button', { onclick: () => editKind(g) },
                markSvg(g.shape, g.color, 22),
                el('span', { class: 'mark-text grow' }, el('b', {}, g.kind || '（種類未入力）')),
                el('span', { class: 'sub' }, `${g.count}個`)))))
          : el('p', { class: 'sub' }, '左の道具で ●▲■× を選んで図面をタップすると、器具のマークを置けます')),
    ];
  }

  // 凡例：形・色ごとにまとめる（置いた順）
  function legendOf(marks) {
    const map = new Map();
    for (const m of marks) {
      const k = `${m.shape}|${m.color}`;
      if (!map.has(k)) map.set(k, { shape: m.shape, color: m.color, kind: kindOf(p, m.shape, m.color), count: 0 });
      map.get(k).count++;
    }
    return [...map.values()];
  }

  // 凡例の行を押したとき：その器具の種類を変える（案件の中の同じ形・同じ色のマーク全部）
  function editKind(g) {
    const kind = el('input', { type: 'text', list: 'kind-list', placeholder: '例：ダウンライト', autocomplete: 'off' });
    kind.value = g.kind;
    const total = allMarks(p).filter((m) => m.shape === g.shape && m.color === g.color).length;
    const known = [...new Set([...allMarks(p).map((x) => x.kind).filter(Boolean), ...KIND_SUGGEST])];
    modal('器具の種類を変更',
      el('div', { class: 'mark-form' },
        el('div', { class: 'row' }, markSvg(g.shape, g.color, 28), el('span', { class: 'sub' }, `この案件の ${total}個のマークがまとめて変わります`)),
        el('label', { class: 'field' }, el('span', { class: 'label' }, '器具の種類'), kind),
        el('p', { class: 'sub' }, '1個だけ消したり動かしたりするときは、左の道具でマークを選んで、図面のマークを押してください'),
        el('datalist', { id: 'kind-list' }, known.map((k) => el('option', { value: k })))),
      [{ label: 'やめる' },
        { label: '保存', class: 'primary', onclick: () => { setKind(p, g.shape, g.color, kind.value.trim()); refreshPlan(); trySave(saveProject(p)); } }]);
  }

  // 場所を新しく登録する
  function addPlace() {
    const input = el('input', { type: 'text', placeholder: '例：共用廊下、101号室前', maxlength: 50, autocomplete: 'off' });
    const err = el('p', { class: 'err' });
    modal(`${floor} に場所を追加`, el('div', {}, input, err), [
      { label: 'やめる' },
      { label: '追加', class: 'primary', onclick: () => {
        const name = input.value.trim();
        if (!name) { err.textContent = '場所の名前を入れてください'; return false; }
        if (data.places.some((x) => x.name === name)) { err.textContent = 'この階にもうある場所です'; return false; }
        data.places.push({ name, photos: [] });
        state.place = name;
        draw();
        trySave(saveProject(p));
      } },
    ]);
    setTimeout(() => input.focus(), 50);
  }

  // 撮影（すぐカメラ）・アルバムから追加（複数枚）
  async function addPhotos(camera) {
    const files = await pickImages({ camera, multiple: !camera });
    if (!files.length) return;
    const place = data.places.find((x) => x.name === state.place);
    toast('保存しています…');
    let n = 0;
    await trySave(async () => {
      // 1枚ずつ保存して、そのたびに案件も書き戻す（途中で止まっても、そこまでは残る）
      for (const f of files) { place.photos.push(await savePhoto(p.id, f)); n++; await saveProject(p); }
    });
    state.view = null;
    draw();
    if (n) toast(`「${place.name}」に ${n}枚 保存しました`);
  }

  draw();
}

// ●▲■ の形（SVG）
function markSvg(shape, color, size) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.classList.add('mark-svg');
  if (shape === 'cross') {
    // ×：白いふちを下に敷いて、図面の線の上でも見えるようにする
    const d = 'M5 5L19 19M19 5L5 19';
    for (const [stroke, w] of [['#fff', 7], [color, 4]]) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', stroke);
      path.setAttribute('stroke-width', w); path.setAttribute('stroke-linecap', 'round');
      svg.append(path);
    }
    return svg;
  }
  const s = document.createElementNS(NS, shape === 'circle' ? 'circle' : shape === 'square' ? 'rect' : 'path');
  if (shape === 'circle') { s.setAttribute('cx', 12); s.setAttribute('cy', 12); s.setAttribute('r', 9); }
  else if (shape === 'square') { s.setAttribute('x', 3.5); s.setAttribute('y', 3.5); s.setAttribute('width', 17); s.setAttribute('height', 17); s.setAttribute('rx', 1.5); }
  else s.setAttribute('d', 'M12 2.5L22 20.5H2z');
  s.setAttribute('fill', color); s.setAttribute('stroke', '#fff'); s.setAttribute('stroke-width', 2); s.setAttribute('stroke-linejoin', 'round');
  svg.append(s);
  return svg;
}
