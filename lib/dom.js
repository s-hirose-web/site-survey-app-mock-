// 画面づくりの小さな部品（どの画面からも使う）

// 要素を作る（innerHTML を使わず、文字はそのまま文字として入れる）
export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}

// ヘッダーに画面の名前を出す。sub はその横に小さく出す（例：現場調査　グランドハイツ中央）
export function setPageTitle(title, sub = '') {
  const h = document.getElementById('page-title');
  h.replaceChildren(title, sub ? el('span', { class: 'page-sub' }, sub) : '');
}

// 画面の下に短いお知らせを出す
let toastTimer = 0;
// ★で始まる（うまくいかなかった）お知らせは、読めるように長めに出す
export function toast(text, ms = text.startsWith('★') ? 7000 : 2200) {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', { id: 'toast' }); document.body.append(t); }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// まだ動かないボタンに付ける
export const notYet = (what) => () => toast(`「${what}」はまだ作っていません`);

// 画像を選ぶ。camera: true ならすぐカメラを開く（iPad / iPhone）。multiple: true なら複数枚
// ※ Web からはアルバムを直接は開けない。camera なしだと iPad が「写真ライブラリ／写真を撮る／ファイル」を聞いてくる
export function pickImages({ camera = false, multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', accept: 'image/*', capture: camera ? 'environment' : null, multiple, hidden: true });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

// ファイルを選ぶ（画像に限らない）。accept は '.zip,.jpg' のような形
export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', accept: accept || null, multiple, hidden: true });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

// 画面の真ん中に出す確認の窓。buttons: [{ label, class, onclick }]
// b.onclick が false を返したら窓を閉じない（入力の確認に使う）
// locked: true なら窓の外を押しても閉じない（作りかけ・作ったものをうっかり消さないように）
export function modal(title, body, buttons, { locked = false } = {}) {
  const close = () => back.remove();
  const back = el('div', { class: 'modal-back', onclick: (e) => { if (e.target === back && !locked) close(); } },
    el('div', { class: 'modal', role: 'dialog', 'aria-label': title },
      el('h3', {}, title),
      el('div', { class: 'modal-body' }, body),
      el('div', { class: 'modal-actions' }, buttons.map((b) =>
        el('button', { class: b.class || '', onclick: () => { if (b.onclick?.() !== false) close(); } }, b.label)))));
  document.body.append(back);
  return close;
}
