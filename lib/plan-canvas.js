// 図面・写真の表示と書き込み（pencil-test で確かめた作りを、現場調査画面の部品にしたもの）
//   写真も同じ部品で表示する（plan に写真を渡す。写真にはマークはない）
//   出力のときは flattenImage で、画像に線を重ねた 1枚の JPEG にする
//   iPad：Apple Pencil で書く／指1本で動かす／指2本で拡大縮小（指では書かない＝手のひらで線が出ない）
//   「指で書く」設定（getTool().finger。iPhone など Apple Pencil がないとき）：指1本で書く／指2本で動かす・拡大縮小
//   PC  ：マウスの左で書く／ホイールで拡大縮小／右・中ボタンのドラッグで動かす
//   道具：pen（書く）・eraser（触れた線をまるごと消す）・mark（タップした所にマークを置く）
//
// 線は「図面の画像の座標（画素）」の点の並びで持ち、図面（plan.strokes）に保存する。画像は塗りつぶさない
//   線 = { id, color, width, pts: [{ x, y, p }] }   … width は画像の画素での太さ、p は筆圧（0〜1）
// マークは画面の上に重ねたボタン（拡大しても大きさは変わらない）。位置は画像の幅・高さに対する割合
import { el } from './dom.js?v=202612031730';
import { blobUrl, getBlob, newId } from './data.js?v=202612031730';

export const PEN_WIDTHS = [{ label: '細', px: 2 }, { label: '中', px: 4 }, { label: '太', px: 8 }]; // 画面での太さ（px）

// iPad の Safari が指 2本の操作で画面ごと拡大しないようにする
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => { if (e.target.closest?.('.plan-view')) e.preventDefault(); });

// 図面ごとの「元に戻す」の記録と、見ていた位置（画面を作り直しても続きから）
//   元に戻すは線とマーク（置いた・消した）の両方。器具の種類の変更は戻さない
const history = new Map();   // plan.id → [{ strokes, marks }, ...]（変える前の状態）
const views = new Map();     // plan.id → { s, tx, ty }
// 全部の図面の「元に戻す」を忘れる（凡例を消したとき。戻すと消したマークが生き返るため）
export function forgetHistory() { for (const s of history.values()) s.length = 0; }

/**
 * @param plan       図面（blob, strokes, marks）
 * @param getTool    () => ({ mode, color, width })
 * @param markEl     (mark) => 要素（マークの見た目）
 * @param onPlaceMark(x, y) 割合で。mark の道具でタップしたとき
 * @param onEditMark (mark) マークを押したとき（mark の道具のときだけ）
 * @param onChange   ({ marks }) 線かマークが変わったとき（保存する）。marks：マークも変わったか
 * @param floor      いま見ている階（図面のとき）。何階か共通の図面で「この階だけ」のマーク・線を分けるのに使う
 * @param getScope   () => 'all' | 'floor'。'floor'＝書く先が「この階だけ」（共通の図面のときだけ意味がある）
 * @param onTapHidden(mark) この階でだけ外したマーク（薄いマーク）を押したとき
 */
export function createPlanCanvas({ plan, getTool, markEl, onPlaceMark, onEditMark, onChange, floor = null, getScope = () => 'all', onTapHidden = () => {} }) {
  plan.strokes ??= [];
  // 共通の図面で、書く先が「この階だけ」か
  const floorOnly = () => !!floor && (plan.floors?.length || 0) > 1 && getScope() === 'floor';
  const shown = (it) => !floor || !it.only || it.only === floor;         // この階に出すか
  const hiddenHere = (it) => !!floor && !!it.hide?.includes(floor);      // この階でだけ外したか
  // 消しゴムで触れたとき：「この階だけ」なら共通のものは消さずに、この階でだけ外す（null＝消す）
  const eraseResult = (it) => (floorOnly() && !it.only ? { ...it, hide: [...(it.hide || []), floor] } : null);
  const undoStack = history.get(plan.id) || [];
  history.set(plan.id, undoStack);
  const snapshot = () => ({ strokes: plan.strokes, marks: plan.marks ? [...plan.marks] : undefined });
  const marksDiffer = (a, b) => (a?.length || 0) !== (b?.length || 0) || (a || []).some((m, i) => m !== b[i]);

  // 下：図面の画像（bg）、上：書いた線（canvas。操作もここで受ける）、いちばん上：マーク
  //   線とマークを別の層にしているのは、濃さ（透明度）を変えられるようにするため（setOpacity）
  const bg = el('canvas', { class: 'plan-canvas' });
  const canvas = el('canvas', { class: 'plan-canvas' });
  const marksLayer = el('div', { class: 'marks-layer' });
  const root = el('div', { class: 'plan-view' }, bg, canvas, marksLayer);
  const bctx = bg.getContext('2d');
  const ctx = canvas.getContext('2d', { desynchronized: true });

  let img = null, W = 1, H = 1;            // 図面の画像と大きさ（画素）
  let dpr = 1, cssW = 0, cssH = 0;
  const saved = views.get(plan.id);
  const view = saved ? { ...saved } : { s: 1, tx: 0, ty: 0 };
  let userMoved = !!saved;                 // 自分で動かしたら、画面の大きさが変わっても位置を保つ
  let destroyed = false;

  // ---------------- 座標 ----------------
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const toPlan = (x, y) => ({ x: (x - view.tx) / view.s, y: (y - view.ty) / view.s });
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const LEFT = 64; // 左の道具の幅。全体表示のとき、図面が道具の下に隠れないようにあける
  const fitScale = () => Math.min(((cssW - LEFT) * 0.96) / W, (cssH * 0.96) / H) || 1;
  const limits = () => { const f = fitScale(); return [f * 0.5, Math.max(f * 12, 4)]; };
  const remember = () => views.set(plan.id, { ...view });

  function fit() {
    view.s = fitScale();
    view.tx = LEFT + (cssW - LEFT - W * view.s) / 2;
    view.ty = (cssH - H * view.s) / 2;
    userMoved = false;
    views.delete(plan.id);
    render();
  }

  // 表示する広さに合わせる（回転・メニューの開け閉めで変わる）
  function resize() {
    const r = root.getBoundingClientRect();
    const d = window.devicePixelRatio || 1;
    const w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h || (w === cssW && h === cssH && d === dpr)) return;
    const first = !cssW;
    // 位置を保つときは、真ん中にあった所が真ん中に来るようにずらす
    if (!first && userMoved) { view.tx += (w - cssW) / 2; view.ty += (h - cssH) / 2; }
    dpr = d; cssW = w; cssH = h;
    for (const c of [bg, canvas]) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      c.style.width = `${w}px`; c.style.height = `${h}px`;
    }
    if (!userMoved) fit(); else renderNow();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  // ---------------- 描画 ----------------
  let queued = false;
  function render() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (!destroyed) renderNow(); });
  }
  function applyView(c = ctx) { c.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.tx, dpr * view.ty); }
  function renderNow() {
    for (const c of [bctx, ctx]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height); }
    applyView(bctx);
    if (img) {
      bctx.save();
      bctx.shadowColor = 'rgba(0,0,0,0.18)'; bctx.shadowBlur = 10 * dpr;
      bctx.fillStyle = '#fff'; bctx.fillRect(0, 0, W, H);
      bctx.restore();
      bctx.drawImage(img, 0, 0, W, H);
    }
    applyView();
    for (const s of plan.strokes) if (shown(s) && !hiddenHere(s)) drawStroke(s);
    if (drawing?.stroke) drawStroke(drawing.stroke);
    placeMarks();
  }

  const drawStroke = (s) => paintStroke(ctx, s);
  const drawSegment = (s, a, b) => paintSegment(ctx, s, a, b);

  // マーク：画面の上に重ねる。mark の道具のときだけ押せる（ペンで書くときに邪魔しないように）
  let markBtns = [];
  function refreshMarks() {
    const clickable = getTool().mode === 'mark';
    marksLayer.classList.toggle('clickable', clickable);
    // ほかの階だけのマークは出さない。この階でだけ外したマークは薄く出し、押すと戻せる（どの道具のときでも）
    markBtns = (plan.marks || []).filter(shown).map((m) => {
      const off = hiddenHere(m);
      const b = el('button', { class: `mark${off ? ' off-here' : ''}`, tabindex: clickable || off ? null : '-1', 'aria-label': m.kind || '種類未入力',
        onclick: (e) => { e.stopPropagation(); if (off) onTapHidden(m); else if (getTool().mode === 'mark') onEditMark(m); } }, markEl(m));
      b.mark = m;
      return b;
    });
    marksLayer.replaceChildren(...markBtns);
    placeMarks();
  }
  function placeMarks() {
    for (const b of markBtns) {
      b.style.left = `${view.tx + b.mark.x * W * view.s}px`;
      b.style.top = `${view.ty + b.mark.y * H * view.s}px`;
    }
  }

  // ---------------- 入力 ----------------
  let drawing = null;               // 書いている／消している最中
  let tap = null;                   // マークを置くためのタップ
  const touches = new Map();        // 触れている指
  let gesture = null, mousePan = null;
  const capture = (e) => { try { canvas.setPointerCapture(e.pointerId); } catch { /* 取れなくても書ける */ } };
  const pressureOf = (e) => (e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5);

  // 指で書いている最中に 2本目の指が触れたら：書きかけの線は捨てて（消しゴムなら元に戻して）、動かす・拡大縮小に切り替える
  function cancelDrawing() {
    if (!drawing.stroke && drawing.erased) {
      plan.strokes = drawing.before.strokes;
      if (drawing.before.marks && plan.marks) plan.marks.splice(0, plan.marks.length, ...drawing.before.marks);
      refreshMarks();
    }
    drawing = null;
    render();
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = local(e);
    const tool = getTool();
    // 指で書く設定（iPhone など）：指 1本で書く・指 2本で動かす／拡大縮小
    const fingerDraw = tool.finger && e.pointerType === 'touch';
    if (drawing?.finger && fingerDraw) {
      cancelDrawing();
      capture(e); touches.set(e.pointerId, p); startGesture();
      return;
    }
    if (drawing) return; // 書いている最中のほかの触れ（手のひらなど）は無視
    if (fingerDraw && touches.size) { // 2本目の指（マークのタップの途中など）→ 動かす・拡大縮小
      capture(e); touches.set(e.pointerId, p); tap = null; startGesture();
      return;
    }
    const isPenLike = e.pointerType === 'pen' || (e.pointerType === 'mouse' && e.button === 0) || fingerDraw;
    if (isPenLike) {
      capture(e);
      gesture = null; touches.clear(); // ペンを置いたら、指の操作は止める
      if (fingerDraw) touches.set(e.pointerId, p); // 2本目の指が来たか分かるように覚えておく
      if (tool.mode === 'mark') { tap = { id: e.pointerId, x: p.x, y: p.y }; return; }
      const pt = { ...toPlan(p.x, p.y), p: pressureOf(e) };
      if (tool.mode === 'eraser') { drawing = { id: e.pointerId, finger: fingerDraw, erased: false, before: snapshot(), last: null }; eraseAt(pt); return; }
      drawing = { id: e.pointerId, finger: fingerDraw, stroke: { id: newId(), color: tool.color, width: tool.width / view.s, pts: [pt], ...(floorOnly() ? { only: floor } : {}) } };
      applyView(); drawStroke(drawing.stroke);
      return;
    }
    if (e.pointerType === 'mouse') { // 右・中ボタン：動かす
      capture(e);
      mousePan = { x: p.x, y: p.y, tx: view.tx, ty: view.ty };
      return;
    }
    if (e.pointerType === 'touch') {
      capture(e);
      touches.set(e.pointerId, p);
      // 指 1本で軽くタップ：mark の道具ならマークを置く
      tap = touches.size === 1 && tool.mode === 'mark' ? { id: e.pointerId, x: p.x, y: p.y } : null;
      startGesture();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (tap && e.pointerId === tap.id && Math.hypot(p.x - tap.x, p.y - tap.y) > 10) tap = null;
    if (drawing && e.pointerId === drawing.id) {
      const list = e.getCoalescedEvents?.() || [];
      for (const c of list.length ? list : [e]) addPoint(c);
      return;
    }
    if (mousePan && e.pointerType === 'mouse') {
      view.tx = mousePan.tx + p.x - mousePan.x; view.ty = mousePan.ty + p.y - mousePan.y;
      userMoved = true; remember(); render();
      return;
    }
    if (touches.has(e.pointerId)) { touches.set(e.pointerId, p); moveGesture(); }
  });

  function addPoint(e) {
    const p = local(e);
    const pt = { ...toPlan(p.x, p.y), p: pressureOf(e) };
    if (drawing.stroke) {
      const pts = drawing.stroke.pts, last = pts[pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) * view.s < 0.3) return; // ほぼ同じ位置は捨てる
      pts.push(pt);
      applyView(); drawSegment(drawing.stroke, last, pt); // 足した分だけすぐ描く（遅れを小さく）
    } else eraseAt(pt);
  }

  function endPointer(e) {
    if (tap && e.pointerId === tap.id) {
      const t = tap; tap = null;
      if (e.type === 'pointerup') {
        const q = toPlan(t.x, t.y);
        if (q.x >= 0 && q.x <= W && q.y >= 0 && q.y <= H) onPlaceMark(q.x / W, q.y / H);
      }
    }
    if (drawing && e.pointerId === drawing.id) {
      touches.delete(e.pointerId);
      if (drawing.stroke) {
        undoStack.push(snapshot());
        plan.strokes = [...plan.strokes, tidy(drawing.stroke)];
        onChange({ marks: false });
      } else if (drawing.erased) {
        undoStack.push(drawing.before);
        onChange({ marks: marksDiffer(drawing.before.marks, plan.marks) });
      }
      drawing = null;
      render();
      return;
    }
    if (mousePan && e.pointerType === 'mouse') { mousePan = null; return; }
    if (touches.delete(e.pointerId)) startGesture();
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  // 保存する前に数字を丸める（保存の量を減らす）
  const r1 = (v) => Math.round(v * 10) / 10;
  const tidy = (s) => ({ ...s, width: Math.round(s.width * 100) / 100, pts: s.pts.map((q) => ({ x: r1(q.x), y: r1(q.y), p: Math.round(q.p * 100) / 100 })) });

  // ---- 指：1本で動かす・2本で拡大縮小 ----
  function startGesture() {
    const pts = [...touches.values()];
    if (!pts.length) { gesture = null; return; }
    if (pts.length > 1) tap = null;
    gesture = { c: center(pts), d: pts.length > 1 ? dist(pts) : 0, s: view.s, tx: view.tx, ty: view.ty, n: pts.length };
  }
  function moveGesture() {
    const pts = [...touches.values()];
    if (!gesture || pts.length !== gesture.n) { startGesture(); return; }
    const c = center(pts);
    let s = gesture.s;
    if (pts.length > 1 && gesture.d > 0) s = clamp(gesture.s * dist(pts) / gesture.d, ...limits());
    // 触り始めの場所にあった図面の点が、いまの指の位置に来るようにする
    const px = (gesture.c.x - gesture.tx) / gesture.s, py = (gesture.c.y - gesture.ty) / gesture.s;
    view.s = s; view.tx = c.x - px * s; view.ty = c.y - py * s;
    userMoved = true; remember(); render();
  }
  const center = (pts) => ({ x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length });
  const dist = (pts) => Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);

  // ---- PC：ホイールで拡大縮小 ----
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    const s = clamp(view.s * Math.exp(-e.deltaY * 0.0015), ...limits());
    const q = toPlan(p.x, p.y);
    view.s = s; view.tx = p.x - q.x * s; view.ty = p.y - q.y * s;
    userMoved = true; remember(); render();
  }, { passive: false });

  // ---- 消しゴム：触れた線をまるごと消す・触れたマークも消す（前の位置から今の位置までの間も調べる） ----
  function eraseAt(pt) {
    const r = 12 / view.s; // 画面で半径 12px
    const from = drawing.last || pt;
    drawing.last = pt;
    // この階に出ていないもの（ほかの階だけ・この階で外したもの）は触れない
    // 触れたものは消す。ただし「この階だけ」のときの共通のものは、この階でだけ外す（eraseResult）
    const live = (it) => shown(it) && !hiddenHere(it);
    let changed = false;
    const strokes = [];
    for (const s of plan.strokes) {
      const hit = live(s) && s.pts.some((q, i) => segSegDist(from, pt, s.pts[i - 1] || q, q) < r + lineWidth(s, q.p) / 2);
      if (!hit) { strokes.push(s); continue; }
      changed = true;
      const after = eraseResult(s);
      if (after) strokes.push(after);
    }
    if (changed) { plan.strokes = strokes; drawing.erased = true; render(); }
    // マークは画面で半径 14px の大きさ（拡大しても変わらない）
    if (plan.marks?.length) {
      const mr = (12 + 14) / view.s;
      let changedM = false;
      const marks = [];
      for (const m of plan.marks) {
        const hit = live(m) && segDist({ x: m.x * W, y: m.y * H }, from, pt) < mr;
        if (!hit) { marks.push(m); continue; }
        changedM = true;
        const after = eraseResult(m);
        if (after) marks.push(after);
      }
      if (changedM) { plan.marks.splice(0, plan.marks.length, ...marks); drawing.erased = true; refreshMarks(); }
    }
  }

  // ---- Safari の標準の動き（スクロール・拡大・拡大鏡・メニュー）を止める ----
  for (const t of ['touchstart', 'touchmove']) canvas.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', (e) => e.preventDefault());

  // ---------------- 図面の画像 ----------------
  blobUrl(plan.blob).then((u) => {
    if (!u) return;
    const im = new Image();
    im.onload = () => {
      if (destroyed) return;
      img = im; W = im.naturalWidth; H = im.naturalHeight;
      if (!userMoved) fit(); else render();
    };
    im.src = u;
  });

  refreshMarks();
  return {
    el: root,
    fit,
    refreshMarks,
    canUndo: () => undoStack.length > 0,
    // マークを置く・消す前に呼ぶ（元に戻せるように、今の状態を覚える）
    beforeChange() { undoStack.push(snapshot()); },
    undo() {
      if (!undoStack.length) return;
      const prev = undoStack.pop();
      const marks = marksDiffer(prev.marks, plan.marks);
      plan.strokes = prev.strokes;
      if (prev.marks && plan.marks) plan.marks.splice(0, plan.marks.length, ...prev.marks);
      if (marks) refreshMarks();
      onChange({ marks });
      render();
    },
    // 線とマークの濃さ（0〜1）。図面の画像はそのまま
    // 濃さ（0〜1）：marks＝マーク、ink＝手書きの線。別々に変えられる
    setOpacity({ marks, ink } = {}) {
      if (marks != null) marksLayer.style.opacity = marks >= 1 ? '' : String(marks);
      if (ink != null) canvas.style.opacity = ink >= 1 ? '' : String(ink);
    },
    clear() { if (!plan.strokes.length) return; undoStack.push(snapshot()); plan.strokes = []; onChange({ marks: false }); render(); },
    destroy() { destroyed = true; ro.disconnect(); },
  };
}

// ---------------- 線を描く（画面と出力で同じ描き方） ----------------
const lineWidth = (s, p) => s.width * (0.4 + 1.2 * (p ?? 0.5));
function paintStroke(ctx, s) {
  const pts = s.pts;
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, lineWidth(s, pts[0].p) / 2, 0, Math.PI * 2); ctx.fill(); return; }
  for (let i = 1; i < pts.length; i++) paintSegment(ctx, s, pts[i - 1], pts[i]);
}
function paintSegment(ctx, s, a, b) {
  ctx.lineWidth = lineWidth(s, (a.p + b.p) / 2);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}

/**
 * 出力用：画像にペンの書き込みを重ねて、1枚の JPEG にする（元の大きさのまま）
 * @param item  写真か図面（blob, strokes）
 * @param floor 図面のとき：その階の線だけ重ねる（ほかの階だけの線・その階で外した線は入れない）
 * @returns Blob（書き込みがなければ元の画像をそのまま返す）
 */
export async function flattenImage(item, quality = 0.92, floor = null) {
  const original = await getBlob(item.blob);
  if (!original) throw new Error('画像が見つかりません');
  const strokes = (item.strokes || []).filter((s) => !floor || ((!s.only || s.only === floor) && !s.hide?.includes(floor)));
  if (!strokes.length) return original;
  const url = await blobUrl(item.blob);
  const im = await new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error('画像を読めませんでした')); i.src = url; });
  const c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, 0, 0);
  for (const s of strokes) paintStroke(g, s);
  const out = await new Promise((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error('画像を作れませんでした'))), 'image/jpeg', quality));
  c.width = 0; c.height = 0; // メモリをすぐ空ける（iPad）
  return out;
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
// 線分 ab と線分 cd の近さ（交わっていれば 0）
function segSegDist(a, b, c, d) {
  const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
}
