// 現場調査画面
//  左：見る場所（写真の一覧 ⇔ 写真1枚 ⇔ 図面）。図面には ●▲■ のマーク（器具の種類・色）を置ける
//      同じ形・同じ色のマークは同じ器具：すでにあれば聞かずにその種類で置く。初めての組み合わせのときだけ種類を入れてもらう
//  右：メニュー（階・場所・写真。図面を見ているときは 階・図面のメモ・マークの一覧）。× で閉じられる
//      写真の一覧は全部の階を 1画面に上から並べる（スクロールで見る）。メニューの階・場所は「撮影先」
//      メニューで階を変えると、一覧はその階のところまで自動でスクロールする
//
//  図面：図面登録画面で「この図面は何階か」を決めておくと、その階で「図面」を押すだけで出る
//        図面のメモ・マークは図面に持つ（2F〜4F 共通の図面なら、どの階で見ても同じ）
//  写真：右で選んでいる「場所」に追加される（種類は分けない）
//  型番：写真を大きく出して「型番を読む」を押すと、銘板の型番を読み取る（lib\ocr.js。iPad の中だけで動く）。
//        読み取りは遅いので、自動では読まない。押した順に 1枚ずつ読む（待機中・読み取り中 n% を出す）
//        型番らしい文字があれば右のメニューの「型番」に候補が出て、選んで登録できる。
//        登録した型番は、マークの「器具の種類」を入れるときに写真付きの候補として出る
//  凡例：同じ形・同じ色のマーク（器具）は案件で共通。どの階の図面でも同じ凡例が出て、押すとそのマークを置ける
// 追加・変更したものは、そのたびにこの端末の中（IndexedDB）に保存する
import { el, modal, pickImages, setPageTitle, toast } from '../lib/dom.js?v=202612071813';
import { icon } from '../lib/icons.js?v=202612071813';
import { markSvg, dropSvg } from '../lib/mark-svg.js?v=202612071813';
import { createPlanCanvas, PEN_WIDTHS, forgetHistory } from '../lib/plan-canvas.js?v=202612071813';
import { getProject, floorList, floorSummary, floorData, plansOf, planNote, newId, MARK_SHAPES, PICK_SHAPES, COLORS, KIND_SUGGEST, allMarks, kindOf, setKind, countsOn, countInBuilding,
  imgFor, savePhoto, deleteBlobs, saveProject, trySave, modelsOf } from '../lib/data.js?v=202612071813';
import { scanPhoto, warmOcr, onOcrChange, onOcrProgress, ocrBusy, resumeOcr, hasPlate, ocrLabel } from '../lib/ocr.js?v=202612071813';

// 画面を作り直しても覚えておくもの
let menuOpen = true;                          // 右のメニューを開いているか
let planMode = false;                         // 図面を見ているか（階を変えても図面のまま）
const tool = { mode: 'pen', shape: null, color: COLORS[1].value, width: 1 }; // 書き込みの道具（最初は赤・中）
let pv = null;                                // 図面の表示と書き込み（lib\plan-canvas.js）
const LABELS_KEY = 'led-survey-mark-labels';
let showLabels = localStorage.getItem(LABELS_KEY) !== '0'; // 図面のマークの横に器具の種類を出すか（この端末で覚えておく）
// 書き込みの入力：'pencil'＝Apple Pencil で書く（指は動かす・拡大）／'finger'＝指で書く（2本指で動かす・拡大）。この端末で覚えておく
//   初めては、画面の小さいタッチの端末（iPhone）なら指、それ以外は Apple Pencil
const INPUT_KEY = 'led-survey-input';
const smallTouch = navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 600;
let inputMode = localStorage.getItem(INPUT_KEY) || (smallTouch ? 'finger' : 'pencil');
// 図面の見え方（この端末で覚えておく）：マークの濃さ・手書きの線の濃さ（10〜100%）、マークの大きさ（px）
const clampNum = (v, lo, hi, def) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, n)) : def; };
const PLAN_LOOK = {
  markOpacity: { key: 'led-survey-mark-opacity', label: 'マークの濃さ', min: 10, max: 100, step: 5, def: 100, unit: '%' },
  inkOpacity: { key: 'led-survey-ink-opacity', label: '線の濃さ', min: 10, max: 100, step: 5, def: 100, unit: '%' },
  markSize: { key: 'led-survey-mark-size', label: 'マークの大きさ', min: 14, max: 56, step: 2, def: 28, unit: 'px' },
};
// 前の版の「マーク・線の濃さ」（まとめて 1つ）を引き継ぐ
const oldOpacity = localStorage.getItem('led-survey-plan-opacity');
const look = Object.fromEntries(Object.entries(PLAN_LOOK).map(([k, d]) =>
  [k, clampNum(localStorage.getItem(d.key) ?? (d.unit === '%' ? oldOpacity : null), d.min, d.max, d.def)]));

export async function render(main, { projectId, floor }) {
  const p = getProject(projectId);
  if (!p) { main.append(el('div', { class: 'empty' }, 'この案件は見つかりません。', el('br'), el('a', { href: '#/' }, '案件一覧へ'))); return; }
  const floors = floorList(p.floors);
  if (!floors.includes(floor)) floor = floors[floors.length - 1];
  setPageTitle('現場調査', p.name);
  // floor・data・plans は「いま撮影する階」。右のメニューで変えると入れ替わる（画面は作り直さない）
  let data = floorData(p, floor);
  let plans = plansOf(p, floor);
  const base = `#/p/${encodeURIComponent(p.id)}`;
  const floorUrl = (f) => `${base}/survey/${encodeURIComponent(f)}`;

  // 画面の中だけの状態
  const state = {
    view: planMode ? { kind: 'plan', index: 0 } : null,
    place: data.places[0]?.name || null,
  };
  let scrollTarget = { floor, smooth: false }; // 写真の一覧で、次に描いたときにスクロールして見せる階
  let gridScroll = 0;                          // 写真の一覧のスクロール位置（1枚表示から戻ったときに元の位置に）

  // 撮影する階・場所を変える（URL も書き換えるが、画面は作り直さない）
  function pickFloor(f, place) {
    floor = f;
    data = floorData(p, f);
    plans = plansOf(p, f);
    state.place = place ?? (data.places.some((x) => x.name === state.place) ? state.place : data.places[0]?.name || null);
    history.replaceState(null, '', floorUrl(f));
  }
  // 右のメニューで階を変えたとき：その階の写真のところまでスクロールする
  function setFloor(f) {
    if (f === floor) return;
    pickFloor(f);
    // 図面を見ているときは、図面のない階でも図面の画面のまま（「図面が登録されていません」と出す）
    state.view = state.view?.kind === 'plan' ? { kind: 'plan', index: 0 } : null;
    scrollTarget = { floor: f, smooth: true };
    draw();
  }

  main.className = 'full';
  const stage = el('section', { class: 'stage' });
  const menu = el('aside', { class: 'survey-menu' });
  const survey = el('div', { class: 'survey' }, stage, menu);
  main.append(survey);

  function draw() {
    pv?.destroy(); pv = null;
    planMode = state.view?.kind === 'plan';
    survey.classList.toggle('menu-closed', !menuOpen);
    const old = stage.querySelector('.grid-body');
    if (old) gridScroll = old.scrollTop;
    stage.replaceChildren(state.view ? viewer(state.view) : grid());
    drawMenu();
    const body = stage.querySelector('.grid-body');
    if (!body) return;
    if (scrollTarget) {
      const sec = body.querySelector(`[data-floor="${CSS.escape(scrollTarget.floor)}"]`);
      if (sec) body.scrollTo({ top: body.scrollTop + sec.getBoundingClientRect().top - body.getBoundingClientRect().top, behavior: scrollTarget.smooth ? 'smooth' : 'auto' });
      scrollTarget = null;
    } else body.scrollTop = gridScroll;
  }
  const toggleMenu = () => { menuOpen = !menuOpen; draw(); };
  // メニューを閉じているときだけ「開く」ボタンを出す（開いているときはメニューの × で閉じる）
  const menuOpenBtn = () => !menuOpen && el('button', { class: 'icon-btn', 'aria-label': 'メニューを開く', title: 'メニューを開く', onclick: toggleMenu }, icon('menu'));
  // 案件情報へ戻る（図面・写真の切り替えボタンと同じ見た目）
  const backBtn = () => el('a', { class: 'button switch-btn', href: base }, icon('back', 20), '戻る');
  // 見出しの行：左・中央（題名）・右。題名はいつも真ん中に出す
  const stageHead = (left, title, right) => el('div', { class: 'stage-head three' },
    el('div', { class: 'head-side' }, left), el('h2', { class: 'head-title' }, title), el('div', { class: 'head-side right' }, right));

  // 図面 ⇔ 写真 の切り替え
  function viewSwitchBtn() {
    if (state.view?.kind === 'plan') return el('button', { class: 'switch-btn', onclick: () => { state.view = null; draw(); } }, icon('image'), '写真');
    return el('button', { class: `switch-btn${plans.length ? '' : ' off'}`,
      onclick: () => { state.view = { kind: 'plan', index: 0 }; draw(); } }, icon('plan'), '図面');
  }

  // ================= 左：写真の一覧（全部の階を上から順に。階ごと・場所ごと） =================
  function grid() {
    const total = floors.reduce((n, f) => n + floorSummary(p, f).photos, 0);
    const head = stageHead([backBtn()], ['全階の写真', el('small', {}, ` ${total}枚`)], [viewSwitchBtn(), menuOpenBtn()]);
    const body = el('div', { class: 'stage-body grid-body' }, floors.map(floorSection));
    return el('div', { class: 'stage-inner' }, head, body);
  }

  function floorSection(f) {
    const places = p.survey[f]?.places || []; // 見るだけ（空の階のデータは作らない）
    const isCur = f === floor;
    return el('section', { class: `floor-sec${isCur ? ' current' : ''}`, 'data-floor': f },
      el('h3', { class: 'floor-head' },
        el('span', { class: 'floor-name' }, f),
        el('small', {}, `${floorSummary(p, f).photos}枚`),
        isCur && el('span', { class: 'pill on-pill' }, '撮影する階')),
      places.length
        ? places.map((pl) => {
            const on = isCur && pl.name === state.place;
            return el('div', { class: `place-block${on ? ' current' : ''}` },
              el('h3', {},
                // 場所の名前を押すと、そこを撮影先にする（階も変わるが、スクロールはしない）
                el('button', { class: 'place-name', onclick: () => { pickFloor(f, pl.name); draw(); } }, icon('place', 18), pl.name),
                el('small', {}, `${pl.photos.length}枚`),
                on && el('span', { class: 'pill on-pill' }, '撮影先')),
              pl.photos.length
                ? el('div', { class: 'thumbs' }, pl.photos.map((ph) => thumb(ph, pl.name, f)))
                : el('p', { class: 'sub' }, 'まだ写真がありません'));
          })
        : el('p', { class: 'sub floor-empty' }, isCur ? '写真はまだありません。右のメニューで「場所」を登録して、写真を撮ってください。' : '写真はまだありません'));
  }

  function thumb(ph, place, f) {
    return el('button', { class: 'thumb', onclick: () => { state.view = { kind: 'photo', photo: ph, place, floor: f }; draw(); } },
      imgFor(ph.thumb || ph.blob, { class: 'ph', alt: '' }),
      ph.strokes?.length > 0 && el('span', { class: 'thumb-badge', title: '書き込みあり' }, icon('pen', 16)), // 一覧の小さい画像には線は入らないので印を出す
      ocrLabel(ph) && el('span', { class: 'thumb-ocr run', 'data-ocr': ph.id }, ocrLabel(ph)), // 待機中・読み取り中 n%
      hasPlate(ph) && el('span', { class: 'thumb-ocr' }, '銘板'),
      el('span', { class: 'thumb-memo' }, ph.memo || 'メモなし'));
  }

  // ================= 左：1枚を大きく表示（図面 or 写真） =================
  function viewer(v) {
    const isPlan = v.kind === 'plan';
    if (isPlan && !plans[v.index]) return noPlan();
    const title = isPlan ? `${floor} の図面` : `${v.floor}・${v.place}`;

    // 前後に移る：写真なら全部の階の写真の中（一覧と同じ順）、図面ならいまの階の図面の中
    const flat = isPlan ? [] : floors.flatMap((f) => (p.survey[f]?.places || []).flatMap((pl) => pl.photos.map((photo) => ({ photo, place: pl.name, floor: f }))));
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
      getTool: () => ({ mode: tool.mode, color: tool.color, width: PEN_WIDTHS[tool.width].px, finger: inputMode === 'finger' }),
      markEl: (m) => [markSvg(m.shape, m.color, look.markSize), showLabels && el('span', { class: 'mark-label' }, m.kind || '？'),
        m.only && el('span', { class: 'mark-only' }, `${m.only}だけ`)],
      onPlaceMark: (x, y) => isPlan && placeMark(plans[v.index], x, y),
      onEditMark: (m) => isPlan && editMark(plans[v.index], m),
      // 共通の図面：書く先が「この階だけ」のときは、この階だけに書く・この階でだけ外す
      floor: isPlan ? floor : null,
      getScope: () => scope,
      onTapHidden: (m) => isPlan && restoreMark(plans[v.index], m),
      onChange: ({ marks } = {}) => { saveProject(p, { soon: true }); paintTools(); if (marks) drawMenu(); }, // マークが変わったら凡例も
    });
    wrap.append(pv.el, toolsBox);
    if (isPlan) pv.setOpacity({ marks: look.markOpacity / 100, ink: look.inkOpacity / 100 });
    paintTools();

    // メモは打ったらそのまま保存する（少し待ってまとめて書く）
    const memo = !isPlan && el('textarea', { rows: 2, placeholder: 'テキストのメモ（例：ダウンライト 4台、1台点灯不良）。打ったら自動で保存します',
      oninput: () => { v.photo.memo = memo.value; saveProject(p, { soon: true }); },
      onblur: () => { const t = memo.value.trim(); if (t !== v.photo.memo) { v.photo.memo = t; saveProject(p, { soon: true }); } } }, v.photo.memo);
    return el('div', { class: 'viewer' },
      stageHead(
        [isPlan ? backBtn() : el('button', { class: 'switch-btn', onclick: () => { state.view = null; draw(); } }, icon('back', 20), '一覧'),
          count > 1 && el('button', { class: 'icon-btn', 'aria-label': `前の${what}`, disabled: idx <= 0, onclick: () => go(-1) }, icon('back')),
          count > 1 && el('span', { class: 'sub' }, `${idx + 1} / ${count}`),
          count > 1 && el('button', { class: 'icon-btn', 'aria-label': `次の${what}`, disabled: idx >= count - 1, onclick: () => go(1) }, icon('next'))],
        title,
        [viewSwitchBtn(), menuOpenBtn()]),
      wrap,
      !isPlan && el('div', { class: 'memo-bar' },
        icon('memo'), memo,
        readBtn(v.photo),
        el('button', { class: 'icon-btn danger', 'aria-label': 'この写真を削除', title: 'この写真を削除', onclick: () => deletePhoto(v) }, icon('trash'))));
  }

  // 図面のない階で図面の画面を出したとき
  function noPlan() {
    return el('div', { class: 'viewer' },
      stageHead([backBtn()], `${floor} の図面`, [viewSwitchBtn(), menuOpenBtn()]),
      el('div', { class: 'empty' },
        icon('plan', 40), el('br'),
        `${floor} の図面が登録されていません。`, el('br'),
        '案件情報 →「図面登録」で登録できます。'));
  }

  function deletePhoto(v) {
    modal('写真を削除', el('p', {}, `「${v.place}」の写真を 1枚削除します。元に戻せません。`), [
      { label: 'やめる' },
      { label: '削除する', class: 'danger', onclick: async () => {
        const pl = p.survey[v.floor].places.find((x) => x.name === v.place);
        pl.photos.splice(pl.photos.indexOf(v.photo), 1);
        state.view = null;
        draw();
        // 登録した型番の写真として使っている小さい画像は残す（型番の候補に写真を出すため）
        const used = new Set(modelsOf(p).map((m) => m.img));
        await trySave(async () => { await saveProject(p); await deleteBlobs(...[v.photo.blob, v.photo.thumb].filter((id) => !used.has(id))); });
      } },
    ]);
  }

  // 書き込みの道具（図面・写真の左上に縦に並べる）。押しても作り直さない（拡大した位置のまま）
  const toolsBox = el('div', { class: 'tools' });
  // 色：選んでいる色 1つだけ出し、押すと横にパレット（4色）を出す。選ぶか、ほかを触ると閉じる
  let paletteOpen = false;
  // 書く先（何階か共通の図面のときだけ）：'all'＝共通（全部の階に反映）／'floor'＝この階だけ
  let scope = 'all';
  const sharedPlan = () => (state.view?.kind === 'plan' && plans[state.view.index]?.floors.length > 1 ? plans[state.view.index] : null);
  const floorOnlyNow = () => !!sharedPlan() && scope === 'floor';
  survey.addEventListener('pointerdown', (e) => {
    if (paletteOpen && !e.target.closest('.color-pick')) { paletteOpen = false; paintTools(); }
  }, true);
  function setTool(t) { Object.assign(tool, t); paintTools(); pv?.refreshMarks(); if (state.view?.kind === 'plan') drawMenu(); } // 凡例の「選んでいる」印も
  function paintTools() {
    const btn = (on, label, child, onclick, extra = {}) => el('button', { class: `icon-btn${on ? ' on' : ''}`, 'aria-label': label, title: label, onclick, ...extra }, child);
    const w = PEN_WIDTHS[tool.width];
    const finger = inputMode === 'finger';
    toolsBox.replaceChildren(...[
      // 入力の切り替え：Apple Pencil で書く ⇔ 指で書く（押すたびに変わる）
      btn(false, finger ? '入力：指で書く（2本指で動かす・拡大縮小）。押すと Apple Pencil に切り替え' : '入力：Apple Pencil で書く（指は動かす・拡大縮小）。押すと指で書くに切り替え',
        el('span', { class: 'input-label' }, finger ? '指' : 'Pencil'),
        () => {
          inputMode = finger ? 'pencil' : 'finger';
          localStorage.setItem(INPUT_KEY, inputMode);
          paintTools();
          toast(inputMode === 'finger' ? '指で書きます（2本指で動かす・拡大縮小）' : 'Apple Pencil で書きます（指は動かす・拡大縮小）');
        }),
      // 書く先：共通 ⇔ この階だけ（何階か共通の図面のときだけ出す）
      sharedPlan() && btn(scope === 'floor', scope === 'floor'
        ? `書く先：${floor}だけ（置く・書く・消すは ${floor} だけ）。押すと共通に切り替え`
        : `書く先：${sharedPlan().floors.join('・')} 共通（全部の階に反映）。押すと ${floor}だけ に切り替え`,
        el('span', { class: 'scope-label' }, el('small', {}, '書く先'), el('b', {}, scope === 'floor' ? `${floor}だけ` : '共通')),
        () => {
          scope = scope === 'floor' ? 'all' : 'floor';
          paintTools();
          toast(scope === 'floor'
            ? `${floor}だけに書きます（置いたマーク・線は ${floor} だけ。消しゴムは共通のものを ${floor} でだけ外す）`
            : `共通に書きます（${sharedPlan().floors.join('・')} 全部に反映）`);
        }),
      el('hr'),
      btn(tool.mode === 'pen', 'ペン', icon('pen'), () => setTool({ mode: 'pen', shape: null })),
      btn(false, `線の太さ：${w.label}（押すと変わる）`, el('span', { class: 'width-label' }, w.label), () => setTool({ width: (tool.width + 1) % PEN_WIDTHS.length })),
      el('div', { class: 'color-pick' },
        btn(paletteOpen, `色：${COLORS.find((c) => c.value === tool.color)?.label || ''}（押すと色を選べる）`, dropSvg(tool.color, 26),
          () => { paletteOpen = !paletteOpen; paintTools(); }),
        paletteOpen && el('div', { class: 'palette' }, COLORS.map((c) => btn(tool.color === c.value, `色：${c.label}`, dropSvg(c.value, 26),
          () => { paletteOpen = false; setTool({ color: c.value, mode: tool.mode === 'eraser' ? 'pen' : tool.mode }); })))),
      el('hr'),
      state.view?.kind === 'plan' && PICK_SHAPES.map((s) => btn(tool.mode === 'mark' && tool.shape === s, `マーク ${MARK_SHAPES[s]}`, markSvg(s, tool.color, 22),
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
    if (floorOnlyNow()) m.only = floor; // 書く先が「この階だけ」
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
      shapes.replaceChildren(...PICK_SHAPES.map((s) => el('button', { class: `icon-btn${pick.shape === s ? ' on' : ''}`, 'aria-label': MARK_SHAPES[s], onclick: () => repick({ shape: s }) }, markSvg(s, pick.color, 24))));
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
    // 書く先が「この階だけ」で共通のマークなら、消さずにこの階でだけ外す
    const hideOnly = !isNew && floorOnlyNow() && !m.only;
    if (!isNew) buttons.unshift({ label: hideOnly ? `${floor}でだけ外す` : 'このマークを削除', class: 'danger push-left', onclick: () => {
      pv?.beforeChange();
      const i = note.marks.indexOf(m);
      if (hideOnly) note.marks.splice(i, 1, { ...m, hide: [...(m.hide || []), floor] });
      else note.marks.splice(i, 1);
      refreshPlan(); trySave(saveProject(p));
    } });
    const known = [...new Set([...allMarks(p).map((x) => x.kind).filter(Boolean), ...KIND_SUGGEST])];
    modal(isNew ? 'マークを置く' : 'マークを変更',
      el('div', { class: 'mark-form' },
        el('label', { class: 'field' }, el('span', { class: 'label' }, '器具の種類'), kind),
        modelPicker(kind),
        el('div', { class: 'field' }, el('span', { class: 'label' }, '形'), shapes),
        el('div', { class: 'field' }, el('span', { class: 'label' }, '色'), colors),
        hint,
        el('datalist', { id: 'kind-list' }, known.map((k) => el('option', { value: k })))),
      buttons);
    if (isNew) setTimeout(() => kind.focus(), 50);
  }

  // この階でだけ外したマーク（薄いマーク）を押したとき：この階でも数えるように戻す
  function restoreMark(plan, m) {
    modal('外したマークを戻す', el('div', {},
      el('p', { class: 'legend-del' }, markSvg(m.shape, m.color, 22), el('b', {}, m.kind || '（種類未入力）')),
      el('p', {}, `このマークは ${floor} でだけ外してあります（${floor} では数えていません）。`)), [
      { label: 'やめる' },
      { label: `${floor}でも数える`, class: 'primary', onclick: () => {
        const note = planNote(plan);
        const i = note.marks.indexOf(m);
        if (i < 0) return;
        pv?.beforeChange();
        const hide = (m.hide || []).filter((f) => f !== floor);
        const back = { ...m, hide };
        if (!hide.length) delete back.hide;
        note.marks.splice(i, 1, back);
        refreshPlan(); trySave(saveProject(p));
      } },
    ]);
  }

  // ================= 右：メニュー =================
  function drawMenu() {
    const i = floors.indexOf(floor);
    const isPlan = state.view?.kind === 'plan';
    const floorSelect = el('select', { class: 'grow', 'aria-label': '階', onchange: (e) => setFloor(e.target.value) },
      floors.map((f) => { const n = floorSummary(p, f).photos; return el('option', { value: f, selected: f === floor }, n ? `${f}（写真 ${n}）` : f); }));

    menu.replaceChildren(
      el('div', { class: 'menu-top' },
        el('b', {}, isPlan ? '図面' : '撮影箇所'),
        el('span', { class: 'grow' }),
        el('button', { class: 'icon-btn', 'aria-label': 'メニューを閉じる', onclick: toggleMenu }, icon('close'))),

      // 階：ドロップダウン＋上下ボタン
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('building', 18), '階'),
        el('div', { class: 'row nowrap' },
          floorSelect,
          el('button', { class: 'icon-btn', 'aria-label': '上の階', disabled: i <= 0, onclick: () => setFloor(floors[i - 1]) }, '▲'),
          el('button', { class: 'icon-btn', 'aria-label': '下の階', disabled: i >= floors.length - 1, onclick: () => setFloor(floors[i + 1]) }, '▼'))),

      ...(isPlan ? planMenu(plans[state.view.index]) : photoMenu()),
    );
  }

  // 写真を見ているとき：（撮影箇所）場所・写真 ／ 型番
  function photoMenu() {
    paintModels();
    return [...shootMenu(), modelBox];
  }

  // ---------------- 型番（銘板の写真から読み取った候補 → 選んで登録） ----------------
  const modelBox = el('div', { class: 'menu-sec model-sec' });
  const drafts = new Map(); // 写真 → 入力中の型番（描き直しても消えないように）
  const asked = new Set();  // 「型番を読む」を押した写真（終わったら結果を知らせる）

  // 「型番を読む」ボタン（写真を大きく出したとき）。待機中・読み取り中は押せず、状態と % を出す
  function readBtn(ph) {
    const label = ocrLabel(ph);
    return el('button', { class: 'read-btn', 'data-ocr': label ? ph.id : null, disabled: !!label,
      title: 'この写真の銘板の型番を読み取る（右のメニューの「型番」に候補が出る）',
      onclick: () => {
        asked.add(ph); scanPhoto(p, ph);
        toast(ocrBusy() > 1 ? `型番読み取り待機中です（前に ${ocrBusy() - 1}枚）。終わると右のメニューの「型番」に候補が出ます` : '型番を読み取っています。終わると右のメニューの「型番」に候補が出ます');
      } }, label || [icon('fixture', 18), '型番を読む']);
  }
  const allPhotos = () => floors.flatMap((f) => (p.survey[f]?.places || []).flatMap((pl) => pl.photos.map((ph) => ({ ph, floor: f, place: pl.name }))));

  function paintModels() {
    const models = modelsOf(p);
    const busy = ocrBusy();
    const pending = allPhotos().filter((x) => hasPlate(x.ph) && !x.ph.ocr.handled)
      .sort((a, b) => (b.ph.addedAt || '').localeCompare(a.ph.addedAt || ''));
    // 待機中・読み取り中の写真（押した順）
    const reading = allPhotos().filter((x) => ocrLabel(x.ph)).sort((a, b) => (a.ph.ocr.state === 'run' ? -1 : 0) - (b.ph.ocr.state === 'run' ? -1 : 0));
    modelBox.replaceChildren(...[
      el('h4', {}, icon('fixture', 18), '器具',
        el('small', {}, busy ? `読み取り ${busy}枚` : `登録 ${models.length}件`)),
      reading.length > 0 && el('ul', { class: 'model-list reading' }, reading.map(({ ph, floor: f, place }) => el('li', {},
        imgFor(ph.thumb || ph.blob, { class: 'model-img', alt: '' }),
        el('span', { class: 'grow model-text' }, el('b', { 'data-ocr': ph.id }, ocrLabel(ph)), el('small', {}, `${f}・${place}`))))),
      pending.map(pendingCard),
      !pending.length && !busy && el('p', { class: 'sub' }, '銘板の写真を大きく出して「型番を読む」を押すと、ここに型番の候補が出ます'),
      models.length > 0 && el('ul', { class: 'model-list' }, models.map((m) => el('li', {},
        imgFor(m.img, { class: 'model-img', alt: '' }),
        el('span', { class: 'grow model-text' }, el('b', {}, m.value), el('small', {}, `${m.floor}・${m.place}`)),
        el('button', { class: 'icon-btn', 'aria-label': `${m.value} を消す`, title: 'この型番を消す', onclick: () => deleteModel(m) }, icon('trash', 18))))),
    ].flat().filter(Boolean));
  }

  // 候補の写真 1枚分：候補を押して選ぶ（直すこともできる）→「登録」
  function pendingCard({ ph, floor: f, place }) {
    const input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': '型番',
      oninput: () => { drafts.set(ph, input.value); paintChips(); } });
    input.value = drafts.get(ph) ?? ph.ocr.items[0].value;
    const chips = el('div', { class: 'chips' });
    const paintChips = () => chips.replaceChildren(...ph.ocr.items.slice(0, 6).map((it) => el('button', {
      class: `cand${it.value === input.value.trim() ? ' on' : ''}`, title: it.note || '',
      onclick: () => { input.value = it.value; drafts.set(ph, it.value); paintChips(); } }, it.value)));
    paintChips();
    const open = () => { state.view ={ kind: 'photo', photo: ph, place, floor: f }; draw(); };
    return el('div', { class: 'model-card' },
      el('div', { class: 'row nowrap' },
        el('button', { class: 'model-photo', 'aria-label': '写真を大きく見る', onclick: open }, imgFor(ph.thumb || ph.blob, { class: 'model-img', alt: '' })),
        el('div', { class: 'grow' }, el('small', { class: 'sub' }, `${f}・${place}`), chips)),
      el('div', { class: 'row nowrap' },
        input,
        el('button', { class: 'primary', onclick: () => addModel(ph, f, place, input.value) }, '登録'),
        el('button', { class: 'icon-btn', 'aria-label': '銘板ではない（候補を消す）', title: '銘板ではない（候補を消す）',
          onclick: () => { ph.ocr.handled = true; drafts.delete(ph); paintModels(); draw(); trySave(saveProject(p)); } }, icon('close', 18))));
  }

  function addModel(ph, f, place, value) {
    value = value.normalize('NFKC').trim().toUpperCase();
    if (!value) { toast('型番を入れてください'); return; }
    const models = modelsOf(p);
    if (!models.some((m) => m.value === value)) {
      models.push({ id: newId(), value, photo: ph.id, img: ph.thumb || ph.blob, floor: f, place, addedAt: new Date().toISOString() });
      toast(`型番「${value}」を登録しました。図面のマークの「器具の種類」の候補に出ます`);
    } else toast(`型番「${value}」はもう登録してあります`);
    ph.ocr.handled = true;
    drafts.delete(ph);
    draw();
    trySave(saveProject(p));
  }

  function deleteModel(m) {
    modal('型番を消す', el('p', {}, `登録した型番「${m.value}」を消します（写真とマークはそのまま）。`), [
      { label: 'やめる' },
      { label: '消す', class: 'danger', onclick: () => {
        const models = modelsOf(p);
        models.splice(models.indexOf(m), 1);
        draw();
        trySave(saveProject(p));
      } },
    ]);
  }

  // 読み取りが進んだら：型番の欄と一覧の印を描き直す（図面・写真を大きく見ているときは、拡大した位置を保つためメニューだけ）
  const stopOcr = onOcrChange(() => {
    if (!survey.isConnected) { stopOcr(); return; }
    for (const ph of asked) {
      const o = ph.ocr;
      if (o?.state !== 'done' && o?.state !== 'error') continue;
      asked.delete(ph);
      toast(o.state === 'error' ? `読み取れませんでした（${o.error}）` : o.items.length ? `型番の候補が ${o.items.length}件 見つかりました。右のメニューの「型番」で選んで登録してください` : '型番らしい文字は見つかりませんでした');
    }
    // 大きく出している写真の「型番を読む」ボタン（待機中 → 読み取り中 → 終わり）
    if (state.view?.kind === 'photo') stage.querySelector('.read-btn')?.replaceWith(readBtn(state.view.photo));
    if (menu.contains(document.activeElement)) { paintModels(); return; } // 入力中はメニューを作り直さない
    if (!state.view) draw(); else if (state.view.kind === 'photo') drawMenu();
  });
  // 読み取り中の % が進んだら：その写真の表示の文字だけ書き換える（画面は作り直さない）
  const stopProgress = onOcrProgress((ph) => {
    if (!survey.isConnected) { stopProgress(); return; }
    survey.querySelectorAll(`[data-ocr="${CSS.escape(ph.id)}"]`).forEach((x) => { x.textContent = ocrLabel(ph); });
  });

  // 撮影箇所：場所・写真
  function shootMenu() {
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
    const note = plan && planNote(plan);
    const memo = note && el('textarea', { rows: 4, placeholder: 'この図面についてのメモ（出力するとき、図面の画像と一緒に保存）', oninput: () => { note.memo = memo.value; saveProject(p, { soon: true }); } }, note.memo);
    const legend = legendOf(allMarks(p));
    // この階で数える台数（共通の図面は、この階だけのものを足し、この階で外したものを引く）
    const here = (g) => (note ? note.marks.filter((m) => m.shape === g.shape && m.color === g.color && countsOn(m, floor)).length : 0);
    const onTool = (g) => tool.mode === 'mark' && tool.shape === g.shape && tool.color === g.color;
    return [
      note && el('div', { class: 'menu-sec' },
        el('h4', {}, icon('memo', 18), '図面のメモ', el('small', {}, plan.floors.length > 1 ? `${plan.floors.join('・')} 共通` : floor)),
        memo),
      // マークの凡例：案件の全部の階で共通。同じ形・同じ色（＝同じ器具）は 1行。押すとそのマークを置ける
      el('div', { class: 'menu-sec' },
        el('h4', {}, icon('fixture', 18), '器具', el('small', {}, '全階共通')),
        el('label', { class: 'check-row' },
          el('input', { type: 'checkbox', checked: showLabels, onchange: (e) => setShowLabels(e.target.checked) }),
          '図面のマークの横に器具の種類を出す'),
        legend.length
          ? el('ul', { class: 'mark-list' }, legend.map((g) => el('li', { class: onTool(g) ? 'picked' : '' },
              el('button', { class: 'grow', title: 'このマークを置く', onclick: () => pickLegend(g) },
                markSvg(g.shape, g.color, 22),
                el('span', { class: 'mark-text grow' }, el('b', {}, g.kind || '（種類未入力）'),
                  el('small', { class: 'sub' }, note ? `${floor} ${here(g)}台／建物全体 ${g.count}台` : `建物全体 ${g.count}台`))),
              el('button', { class: 'icon-btn', 'aria-label': '器具の種類を変える', title: '器具の種類を変える', onclick: () => editKind(g) }, icon('edit', 18)),
              el('button', { class: 'icon-btn danger', 'aria-label': 'この凡例を消す', title: 'この凡例を消す（図面のマークも消える）', onclick: () => deleteLegend(g) }, icon('trash', 18)))))
          : el('p', { class: 'sub' }, '左の道具で ●▲■ を選んで図面をタップすると、器具のマークを置けます'),
        legend.length > 0 && el('p', { class: 'sub' }, '凡例を押すと、そのマークを図面に置けます（どの階の図面でも同じ器具として数えます）'),
        el('div', { class: 'look-rows' }, Object.keys(PLAN_LOOK).map(lookRow))),
    ].filter(Boolean);
  }

  // 図面の見え方のスライダー（マークの濃さ・線の濃さ・マークの大きさ。全部の図面で共通。この端末に覚える）
  function lookRow(k) {
    const d = PLAN_LOOK[k];
    const out = el('b', {}, `${look[k]}${d.unit}`);
    return el('label', { class: 'opacity-row' },
      el('span', {}, d.label),
      el('input', { type: 'range', min: d.min, max: d.max, step: d.step, value: look[k],
        oninput: (e) => {
          look[k] = Number(e.target.value);
          out.textContent = `${look[k]}${d.unit}`;
          localStorage.setItem(d.key, String(look[k]));
          if (state.view?.kind !== 'plan') return;
          if (k === 'markSize') pv?.refreshMarks();
          else pv?.setOpacity({ marks: look.markOpacity / 100, ink: look.inkOpacity / 100 });
        } }),
      out);
  }

  // 凡例のごみ箱：その形・色のマークを、全部の階の図面から消す
  function deleteLegend(g) {
    const name = g.kind || `${MARK_SHAPES[g.shape]}（種類未入力）`;
    modal('凡例を消す', [
      el('p', { class: 'legend-del' }, markSvg(g.shape, g.color, 22), el('b', {}, name)),
      el('p', {}, `この凡例を消すと、図面に置いたこのマーク ${g.marks}個 も、全部の階の図面から消えます。`),
      el('p', { class: 'warn' }, '元に戻せません。'),
    ], [
      { label: 'やめる' },
      { label: '消す', class: 'danger', onclick: () => {
        for (const pl of p.plans) {
          if (!pl.marks) continue;
          const keep = pl.marks.filter((m) => !(m.shape === g.shape && m.color === g.color));
          pl.marks.splice(0, pl.marks.length, ...keep);
        }
        forgetHistory();
        if (tool.mode === 'mark' && tool.shape === g.shape && tool.color === g.color) setTool({ mode: 'pen', shape: null });
        refreshPlan();
        drawMenu();
        trySave(saveProject(p));
        toast(`「${name}」の凡例とマークを消しました`);
      } },
    ]);
  }

  // 凡例を押したとき：そのマーク（形・色）を置く道具にする
  function pickLegend(g) {
    if (!PICK_SHAPES.includes(g.shape)) { toast('× のマークはなくしたので、新しく置けません。いらなければごみ箱で消せます'); return; }
    if (!plans[state.view?.index]) { toast(`${floor} の図面が登録されていないので、マークは置けません`); return; }
    setTool({ mode: 'mark', shape: g.shape, color: g.color });
    drawMenu();
    toast(`図面をタップすると「${g.kind || MARK_SHAPES[g.shape]}」のマークを置けます`);
  }

  // 凡例：形・色ごとにまとめる（置いた順）
  function legendOf(marks) {
    const map = new Map();
    for (const m of marks) {
      const k = `${m.shape}|${m.color}`;
      if (!map.has(k)) map.set(k, { shape: m.shape, color: m.color, kind: kindOf(p, m.shape, m.color), count: 0, marks: 0 });
      map.get(k).marks++;
    }
    // 台数は建物全体（階ごとに数えて足す）。marks は置いたマークの数（凡例を消すときの確認に使う）
    for (const g of map.values()) g.count = countInBuilding(p, g.shape, g.color);
    return [...map.values()];
  }

  // 登録した型番を、写真付きの候補として並べる（押すと器具の種類の欄に入る）
  function modelPicker(input) {
    const models = modelsOf(p);
    if (!models.length) return null;
    const box = el('div', { class: 'model-pick' });
    const paint = () => box.replaceChildren(...models.map((m) => el('button', {
      class: `model-opt${input.value.trim() === m.value ? ' on' : ''}`, title: `${m.floor}・${m.place}`,
      onclick: () => { input.value = m.value; paint(); } },
      imgFor(m.img, { class: 'model-img', alt: '' }), el('b', {}, m.value))));
    input.addEventListener('input', paint);
    paint();
    return el('div', { class: 'field' }, el('span', { class: 'label' }, '登録した型番から選ぶ'), box);
  }

  // 凡例の鉛筆を押したとき：その器具の種類を変える（案件の中の同じ形・同じ色のマーク全部）
  function editKind(g) {
    const kind = el('input', { type: 'text', list: 'kind-list', placeholder: '例：ダウンライト', autocomplete: 'off' });
    kind.value = g.kind;
    const total = allMarks(p).filter((m) => m.shape === g.shape && m.color === g.color).length;
    const known = [...new Set([...allMarks(p).map((x) => x.kind).filter(Boolean), ...KIND_SUGGEST])];
    modal('器具の種類を変更',
      el('div', { class: 'mark-form' },
        el('div', { class: 'row' }, markSvg(g.shape, g.color, 28), el('span', { class: 'sub' }, `この案件の ${total}個のマークがまとめて変わります`)),
        el('label', { class: 'field' }, el('span', { class: 'label' }, '器具の種類'), kind),
        modelPicker(kind),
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
      for (const f of files) {
        const ph = await savePhoto(p.id, f);
        place.photos.push(ph); n++; await saveProject(p);
      }
    });
    state.view = null;
    draw();
    if (n) toast(`「${place.name}」に ${n}枚 保存しました`);
  }

  resumeOcr(p); // 読み取りの途中で閉じた写真があれば、続きを読む
  draw();
  setTimeout(() => { if (survey.isConnected) warmOcr(); }, 1500); // 型番の読み取りの先読み（写真・図面を出すのを先にする）
}

