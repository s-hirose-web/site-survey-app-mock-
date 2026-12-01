// 設定（中身はこれから）
import { el } from '../lib/dom.js?v=202612011627';

export async function render(main) {
  main.append(
    el('section', { class: 'panel' }, el('div', { class: 'empty' }, '設定の項目はこれから決めます。')),
  );
}
