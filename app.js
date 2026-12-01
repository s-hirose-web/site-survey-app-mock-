// LED更新調査 画面の入口：ヘッダー・サイドバー・画面の切り替え
// 画面の切り替えは URL の # 部分で行う（サーバー不要。iPad の Web アプリでも同じ）
//   #/                       … 案件一覧（最初に開く画面）
//   #/new                    … 案件情報登録
//   #/p/<案件ID>             … 案件情報
//   #/p/<案件ID>/plans       … 図面登録
//   #/p/<案件ID>/survey/<階> … 現場調査
//   #/settings               … 設定
// title はヘッダーに出す画面の名前
import { el, setPageTitle, toast } from './lib/dom.js?v=202612011739';
import { icon } from './lib/icons.js?v=202612011739';
import { loadAll, onSaveError } from './lib/data.js?v=202612011739';
import { seedOnce, needsSeed } from './lib/sample.js?v=202612011739';
import * as projects from './views/projects.js?v=202612011739';
import * as projectNew from './views/project-new.js?v=202612011739';
import * as project from './views/project.js?v=202612011739';
import * as plans from './views/plans.js?v=202612011739';
import * as survey from './views/survey.js?v=202612011739';
import * as settings from './views/settings.js?v=202612011739';

const ROUTES = [
  { re: /^\/$/, view: projects, menu: 'projects', title: '案件一覧' },
  { re: /^\/new$/, view: projectNew, menu: 'projects', title: '案件情報登録' },
  { re: /^\/p\/([^/]+)$/, view: project, menu: 'projects', title: '案件情報', params: (m) => ({ projectId: m[1] }) },
  { re: /^\/p\/([^/]+)\/plans$/, view: plans, menu: 'projects', title: '図面登録', params: (m) => ({ projectId: m[1] }) },
  { re: /^\/p\/([^/]+)\/survey(?:\/([^/]+))?$/, view: survey, menu: 'projects', title: '現場調査', params: (m) => ({ projectId: m[1], floor: m[2] }) },
  { re: /^\/settings$/, view: settings, menu: 'settings', title: '設定' },
];
const APP_NAME = 'LED更新調査';

// サイドバーの項目
const MENU = [
  { id: 'projects', label: '案件一覧', icon: 'projects', href: '#/' },
  { id: 'settings', label: '設定', icon: 'settings', href: '#/settings' },
];

const main = document.getElementById('main');
const sidebar = document.getElementById('sidebar');
const sideBack = document.getElementById('side-back');

// ---- サイドバー ----
function openSide(open) { document.body.classList.toggle('side-open', open); }
document.getElementById('menu-btn').append(icon('menu', 24));
document.getElementById('menu-btn').addEventListener('click', () => openSide(true));
sideBack.addEventListener('click', () => openSide(false));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') openSide(false); });
sidebar.append(
  el('div', { class: 'side-head' },
    el('span', {}, 'メニュー'),
    el('button', { class: 'icon-btn', 'aria-label': 'メニューを閉じる', onclick: () => openSide(false) }, icon('close'))),
  el('ul', {}, MENU.map((m) => el('li', {}, el('a', { href: m.href, 'data-menu': m.id, onclick: () => openSide(false) }, icon(m.icon), m.label)))));

// ---- 画面の切り替え ----
async function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const hit = ROUTES.map((r) => ({ r, m: hash.match(r.re) })).find((x) => x.m);
  openSide(false);
  main.replaceChildren();
  main.className = '';
  window.scrollTo(0, 0);
  for (const a of sidebar.querySelectorAll('a')) a.classList.toggle('on', a.dataset.menu === hit?.r.menu);
  const title = hit?.r.title || APP_NAME;
  setPageTitle(title);
  document.title = title === APP_NAME ? APP_NAME : `${title} - ${APP_NAME}`;
  if (!hit) { main.append(el('div', { class: 'empty' }, 'この画面はありません。', el('br'), el('a', { href: '#/' }, '案件一覧へ'))); return; }
  try {
    const params = hit.r.params ? hit.r.params(hit.m.map((s) => (s == null ? s : decodeURIComponent(s)))) : {};
    await hit.r.view.render(main, params);
  } catch (e) {
    console.error(e);
    main.append(el('div', { class: 'err-box' }, `表示できませんでした：${e.message || e}`));
  }
}

// 取り込み欄の外にファイルを落としたとき、ブラウザがそのファイルを開いて画面が消えないようにする
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// 保存に失敗したとき（容量がいっぱい など）
function saveFailed(e) {
  console.error(e);
  if (e?.name === 'QuotaExceededError') return toast('★保存できません：iPad の空き容量が足りません');
  const why = e ? [e.name, e.message].filter(Boolean).join('：') || String(e) : '理由がわかりません';
  toast(`★保存できませんでした（${why}）。プライベートブラウズでは保存できません`);
}
onSaveError(saveFailed);

// 保存してあるデータを読んでから、最初の画面を出す
try {
  await loadAll();
  window.addEventListener('hashchange', route);
  route();
  // 見本の案件は画面を出してから裏で作る（iPad だと数十秒かかることがある）
  if (needsSeed()) {
    toast('見本の案件を作っています…（しばらくそのまま）');
    seedOnce().then((p) => {
      if (!p) return;
      toast('見本の案件を入れました');
      if ((location.hash.replace(/^#/, '') || '/') === '/') route(); // 案件一覧を開いていたら出し直す
    }, (e) => { console.error(e); toast('★見本の案件を作れませんでした（理由は「設定」に出ています）'); }); // 見本が入らなくても使える
  }
} catch (e) {
  console.error(e);
  main.append(el('div', { class: 'err-box' }, `保存してあるデータを読めませんでした：${e.message || e}`));
}
