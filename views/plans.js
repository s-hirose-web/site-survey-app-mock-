// 図面登録：案件の図面を登録し、それぞれ何階の図面かを選ぶ（2〜4F 共通のように複数階を選べる）
//   「図面を登録」→ iPad が「写真を撮る／写真ライブラリ／ファイル」を聞いてくる（複数枚可）
//   一覧の図面を押す → 階を選ぶ窓
// 図面の画像はこの端末の中（IndexedDB）に保存する
import { el, modal, pickImages, toast } from '../lib/dom.js?v=202612071813';
import { icon } from '../lib/icons.js?v=202612071813';
import { getProject, floorList, newId, putBlob, deleteBlobs, imgFor, saveProject, trySave } from '../lib/data.js?v=202612071813';

export async function render(main, { projectId }) {
  const p = getProject(projectId);
  if (!p) { main.append(el('div', { class: 'empty' }, 'この案件は見つかりません。', el('br'), el('a', { href: '#/' }, '案件一覧へ'))); return; }
  const floors = floorList(p.floors);
  const list = el('div');

  async function addPlans() {
    const files = await pickImages({ multiple: true });
    if (!files.length) return;
    toast('保存しています…');
    const ok = await trySave(async () => {
      for (const f of files) p.plans.push({ id: newId(), blob: await putBlob(p.id, f), floors: [], memo: '', marks: [] });
      await saveProject(p);
    });
    draw();
    if (ok) toast(`${files.length}枚 登録しました。図面を押して、何階の図面かを選んでください`);
  }

  function draw() {
    list.replaceChildren(p.plans.length
      ? el('div', { class: 'plan-grid' }, p.plans.map((plan, i) =>
          el('button', { class: `plan-card${plan.floors.length ? '' : ' unset'}`, onclick: () => chooseFloors(plan, i) },
            imgFor(plan.blob, { alt: `図面 ${i + 1}` }),
            el('span', { class: 'plan-card-foot' },
              el('b', {}, `図面 ${i + 1}`),
              plan.floors.length
                ? el('span', { class: 'chips' }, sortFloors(plan.floors).map((f) => el('span', { class: 'chip ghost' }, f)))
                : el('span', { class: 'warn' }, '階が未設定')))))
      : el('div', { class: 'empty' }, icon('plan', 40), el('br'), 'まだ図面がありません。', el('br'), '右上の「図面を登録」から追加してください。'));
  }
  const sortFloors = (fs) => floors.filter((f) => fs.includes(f));

  // 何階の図面かを選ぶ（複数可）
  function chooseFloors(plan, i) {
    const picked = new Set(plan.floors);
    const grid = el('div', { class: 'floor-pick' });
    const usedBy = (f) => p.plans.filter((x) => x !== plan && x.floors.includes(f)).length;
    const paint = () => grid.replaceChildren(...floors.map((f) =>
      el('button', { class: picked.has(f) ? 'on' : '', onclick: () => { picked.has(f) ? picked.delete(f) : picked.add(f); paint(); } },
        el('b', {}, f), usedBy(f) ? el('small', {}, `ほかに${usedBy(f)}枚`) : null)));
    paint();
    modal(`図面 ${i + 1} は何階の図面？`,
      el('div', {},
        imgFor(plan.blob, { class: 'modal-img', alt: '' }),
        el('p', { class: 'sub' }, '同じ図面を使う階をすべて選んでください（例：2F〜4F 共通）'),
        grid,
        el('div', { class: 'row' },
          el('button', { class: 'small', onclick: () => { floors.forEach((f) => picked.add(f)); paint(); } }, 'すべて選ぶ'),
          el('button', { class: 'small', onclick: () => { picked.clear(); paint(); } }, 'すべて外す'))),
      [
        { label: 'この図面を削除', class: 'danger push-left', onclick: () => confirmDelete(plan, i) },
        { label: 'やめる' },
        { label: '決定', class: 'primary', onclick: () => { plan.floors = sortFloors([...picked]); draw(); trySave(saveProject(p)); } },
      ]);
  }

  function confirmDelete(plan, i) {
    const n = plan.marks?.length || 0;
    modal('図面を削除', el('p', {}, `図面 ${i + 1} を削除します。${n ? `置いてあるマーク ${n}個とメモも消えます。` : ''}元に戻せません。`), [
      { label: 'やめる' },
      { label: '削除する', class: 'danger', onclick: async () => {
        p.plans.splice(p.plans.indexOf(plan), 1);
        draw();
        await trySave(async () => { await saveProject(p); await deleteBlobs(plan.blob); });
      } },
    ]);
  }

  main.append(
    el('div', { class: 'page-head' },
      el('a', { class: 'button switch-btn', href: `#/p/${encodeURIComponent(p.id)}` }, icon('back', 20), '戻る'),
      el('h2', {}, p.name),
      el('button', { class: 'primary', onclick: addPlans }, icon('plus'), '図面を登録')),
    list);
  draw();
}
