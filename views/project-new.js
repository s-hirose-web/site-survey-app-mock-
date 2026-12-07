// 案件情報登録：案件名・階数（最低階〜最上階）・特殊階（R・PH など）を入れて登録 → 案件画面へ
import { el, toast } from '../lib/dom.js?v=202612071559';
import { icon } from '../lib/icons.js?v=202612071559';
import { addProject, floorLabel, floorList, trySave } from '../lib/data.js?v=202612071559';

const LOW_OPTIONS = [-5, -4, -3, -2, -1, 1];
const HIGH_MAX = 60;
const QUICK_EXTRA = ['R', 'PH', 'RF', 'M2F'];

export async function render(main) {
  const extra = [];
  const name = el('input', { type: 'text', placeholder: '例：〇〇マンション', maxlength: 100, autocomplete: 'off' });
  const low = el('select', {}, LOW_OPTIONS.map((n) => el('option', { value: n, selected: n === 1 }, floorLabel(n))));
  const high = el('select', {}, Array.from({ length: HIGH_MAX }, (_, i) => i + 1).map((n) => el('option', { value: n, selected: n === 5 }, floorLabel(n))));
  const extraInput = el('input', { type: 'text', placeholder: '例：R、PH', maxlength: 10, autocomplete: 'off' });
  const extraChips = el('div', { class: 'chips' });
  const preview = el('div', { class: 'chips' });
  const err = el('p', { class: 'err' });

  const floors = () => ({ low: Number(low.value), high: Number(high.value), extra: [...extra] });
  function refresh() {
    extraChips.replaceChildren(...(extra.length
      ? extra.map((x, i) => el('span', { class: 'chip' }, x,
          el('button', { class: 'chip-x', 'aria-label': `${x} を外す`, onclick: () => { extra.splice(i, 1); refresh(); } }, icon('close', 16))))
      : [el('span', { class: 'sub' }, 'なし')]));
    const f = floors();
    preview.replaceChildren(...(f.low > f.high ? [el('span', { class: 'err' }, '最低階が最上階より上になっています')] : floorList(f).map((x) => el('span', { class: 'chip ghost' }, x))));
  }
  function addExtra(v) {
    v = String(v).trim();
    if (!v) return;
    if (extra.includes(v)) return toast(`${v} はもう追加されています`);
    extra.push(v); extraInput.value = ''; refresh();
  }
  low.addEventListener('change', refresh);
  high.addEventListener('change', refresh);
  extraInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(extraInput.value); } });

  let busy = false;
  async function submit() {
    const f = floors();
    if (!name.value.trim()) { err.textContent = '案件名を入れてください'; name.focus(); return; }
    if (f.low > f.high) { err.textContent = '階数を見直してください'; return; }
    if (busy) return;
    busy = true;
    let p;
    if (await trySave(async () => { p = await addProject({ name: name.value.trim(), floors: f }); })) location.hash = `#/p/${encodeURIComponent(p.id)}`;
    busy = false;
  }

  main.append(
    el('div', { class: 'page-head' },
      el('a', { class: 'button switch-btn', href: '#/' }, icon('back', 20), '戻る')),
    el('section', { class: 'panel form' },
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
        el('div', { class: 'row' },
          QUICK_EXTRA.map((x) => el('button', { onclick: () => addExtra(x) }, icon('plus', 18), x)),
          el('span', { class: 'grow' }, extraInput),
          el('button', { onclick: () => addExtra(extraInput.value) }, icon('plus', 18), '特殊階を追加')),
        el('small', { class: 'sub' }, '最上階の上に、追加した順に積み上げます（例：R → PH）')),
      el('div', { class: 'field' }, el('span', { class: 'label' }, '登録される階（上から）'), preview),
      err,
      el('div', { class: 'actions' }, el('button', { class: 'primary big', onclick: submit }, '登録'))),
  );
  refresh();
  name.focus();
}
