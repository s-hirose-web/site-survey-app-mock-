// 設定：保存の状態（使っている容量・消されにくい設定になっているか）と、動作確認用の見本の案件
import { el, toast } from '../lib/dom.js?v=202612011649';
import { icon } from '../lib/icons.js?v=202612011649';
import { storageInfo, listProjects, trySave } from '../lib/data.js?v=202612011649';
import { addSample, SAMPLE_NAME } from '../lib/sample.js?v=202612011649';

const mb = (n) => `${(n / 1024 / 1024).toFixed(n < 100 * 1024 * 1024 ? 1 : 0)} MB`;

export async function render(main) {
  const info = await storageInfo();
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  main.append(
    el('section', { class: 'panel' },
      el('h3', {}, '保存の状態'),
      el('dl', { class: 'kv' },
        el('dt', {}, '案件'), el('dd', {}, `${listProjects().length}件`),
        el('dt', {}, '使っている容量'), el('dd', {}, info ? `${mb(info.usage)}（目安の上限 ${mb(info.quota)}）` : '調べられませんでした'),
        el('dt', {}, '消されにくい設定'), el('dd', {}, info?.persisted ? 'なっている' : 'なっていない'),
        el('dt', {}, 'ホーム画面から開いている'), el('dd', {}, standalone ? 'はい' : 'いいえ')),
      el('p', { class: 'sub' },
        'データはこの端末のブラウザの中だけに保存しています。外へは送りません。', el('br'),
        'iPad では、ホーム画面に追加したアイコンから開いて使ってください。Safari のまま使うと、しばらく開かなかったときに iPad がデータを消すことがあります。')),
    el('section', { class: 'panel' },
      el('h3', {}, '見本の案件'),
      el('p', { class: 'sub' }, `動作確認用の架空の案件「${SAMPLE_NAME}」（図面 2枚・写真つき）を追加します。いらなくなったら、案件情報の「編集」から削除できます。`),
      el('button', { onclick: async (e) => {
        e.currentTarget.disabled = true;
        toast('見本を作っています…');
        let p;
        if (await trySave(async () => { p = await addSample(); })) location.hash = `#/p/${encodeURIComponent(p.id)}`;
      } }, icon('plus'), '見本の案件を追加')),
  );
}
