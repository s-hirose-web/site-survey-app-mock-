// ocr-lab の experiments\lib\blocks.mjs の写し（中身は同じ。直すときは ocr-lab で試してから写す）
// 共通の部品：近くにある行どうしを1つの「かたまり」（銘板・ラベル・看板など）にまとめる
//   groupBlocks(lines, img) → [{ lines: [元の行…], box, dist }]（写真の中央に近い順）
//     img  … 写真の大きさ { w, h }（ルールの extract の3つ目の引数をそのまま渡す）
//     dist … 写真の中央からかたまりの枠までの距離（0＝中央を含む、1＝写真の角）
//   ルールからは import { groupBlocks } from '../lib/blocks.mjs' で使う
// 行と行のすき間が、文字の高さの GAP 倍以内なら同じかたまりとみなす。
const GAP = 2;

export function groupBlocks(lines, img) {
  const bs = lines.map((l) => ({ l, ...l.box, h: Math.min(l.box.y1 - l.box.y0, l.box.x1 - l.box.x0) }));
  const parent = bs.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], b = bs[j], g = GAP * Math.min(a.h, b.h);
    if (a.x0 - g < b.x1 && b.x0 - g < a.x1 && a.y0 - g < b.y1 && b.y0 - g < a.y1) parent[find(i)] = find(j);
  }
  const groups = new Map();
  bs.forEach((b, i) => {
    const k = find(i), gr = groups.get(k) || { lines: [], box: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity } };
    gr.lines.push(b.l);
    gr.box = { x0: Math.min(gr.box.x0, b.x0), y0: Math.min(gr.box.y0, b.y0), x1: Math.max(gr.box.x1, b.x1), y1: Math.max(gr.box.y1, b.y1) };
    groups.set(k, gr);
  });
  const cx = img.w / 2, cy = img.h / 2, half = Math.hypot(cx, cy) || 1;
  return [...groups.values()]
    .map((g) => {
      const dx = Math.max(g.box.x0 - cx, 0, cx - g.box.x1), dy = Math.max(g.box.y0 - cy, 0, cy - g.box.y1);
      return { ...g, dist: Math.hypot(dx, dy) / half };
    })
    .sort((a, b) => a.dist - b.dist);
}
