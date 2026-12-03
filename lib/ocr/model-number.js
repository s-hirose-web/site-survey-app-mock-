// ocr-lab の experiments\rules\20-model-number.mjs の写し（import 先だけ変えた。直すときは ocr-lab で試してから写す）
// 抽出ルール：型番（元の ocr-portable と同じ考え方＋見出しとの位置関係）
// - 「品番」「形名」などの見出しの直後（同じ行）・右・下にある文字列を型番として大きく優先する
// - 「製造番号」「ロット」などの直後にある文字列は型番らしくないので後ろに回す（除外はしない）
// - ランプの規格（FL40S など）は除外しない（ランプそのものを撮ることもあるため）。
//   ただし器具の銘板の「40W(1×FL40S)」のような、かっこの中・「×」の後ろの書き方だけは少し後ろに回す
// - 銘板が2つ以上写っているときは、写真の中央に近い銘板の型番を優先する
// - 型番は銘板のほかの文字より大きく印字されることが多いので、同じ銘板の中で文字が大きい行に少し加点する
//   （見出しの直後の加点ほど強くはしない。自信度が同じくらいのときに決め手になる強さ。比べるのは英数字だけの行どうし）
// - 型番はたいてい銘板の上のほうにあるので、上の行ほど少し加点する
// - 「品番」と書かれていない銘板では、品名の行（「LED照明器具」など）のすぐ下を見出しの下と同じに扱う
// - 「年製」「製造」の後ろは製造番号とみなして後ろに回す
// - 同じ形の文字列（LRS6-4-48・LRS6-4-37…）が 3 つ以上並んでいたら、対応部品などの一覧とみなして少し後ろに回す
import { groupBlocks } from './blocks.js?v=202612031426';

const LABELS = [
  { re: /(品番|形名|型番|形式|型式|MODEL|TYPE|CAT\.?\s*NO)/g, good: true },
  // 「2022年製 2210S5144」のように「年製」「製造」の後ろは製造番号（ロット）であることが多い
  { re: /(製造番号|製番|製造NO|製造年|年製|製造|ロット|LOT|SERIAL|S\/N|管理番号|登録番号|TEL|電話)/g, good: false },
];
// 品名の行（「東芝LED照明器具」「LED照明器具」など）。「品番」と書かれていない銘板では、型番はこの行のすぐ下にあることが多い
const CATEGORY = /(照明器具|灯具|安定器|LED電源|電源ユニット|誘導灯|非常灯|ダウンライト|ベースライト|シーリングライト)$/;
// 同じ形の文字列（頭の英字＋数字が同じ）が何行にも並んでいたら、対応部品などの一覧とみなして減点
const FAMILY_MIN = 3, FAMILY = -0.2;
const familyKey = (v) => (v.match(/^[A-Z]+\d*/) || [''])[0];
// 漢字・かなを含む行（枠が英数字だけの行より高く出るので、文字の大きさの比較には使わない）
const hasCJK = (s) => /[　-鿿＀-￯]/.test(s);
const BONUS = { direct: 0.5, near: 0.4, sameLine: 0.1, bad: -0.5, paren: -0.1 };
// 文字の大きさの加点：同じ銘板の文字の高さの中央値と比べて 2 倍なら +SIZE、半分なら −SIZE（あいだは対数で）
const SIZE = 0.15;

// 行の文字の高さ（斜めに切り出した行は本当の高さ、写真を回して読んだ行は元の写真での幅が高さ）
function charHeight(l) {
  if (l.quad) return Math.hypot(l.quad[3][0] - l.quad[0][0], l.quad[3][1] - l.quad[0][1]);
  const w = l.box.x1 - l.box.x0, h = l.box.y1 - l.box.y0;
  return l.turned ? w : h;
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// 銘板の上のほうの加点：同じ銘板の中で、いちばん上の行 +TOP、いちばん下の行 −TOP（あいだは比例）
// 型番はたいてい銘板の初めのほう（上のほう）に書いてあるため
const TOP = 0.15;
// 「文字を読む向き」での縦の位置。写真を回して読んだ行（↻）は回した向きで、全体の傾きもまっすぐにしてから測る
function readingPos(lines, img) {
  const W = img?.w || Math.max(...lines.map((l) => l.box.x1)), H = img?.h || Math.max(...lines.map((l) => l.box.y1));
  // 文字の向き＝行の角度。逆さまとして読んだ行（逆）は 180° 足す。行の長さで重みをつけた平均の向き（角度は円の上で平均する）
  let sx = 0, sy = 0;
  for (const l of lines) {
    if (l.conf < 0.5 || l.vertical) continue;
    const a = (((l.angle || 0) + (l.flipped ? 180 : 0)) * Math.PI) / 180, w = l.text.length;
    sx += Math.cos(a) * w; sy += Math.sin(a) * w;
  }
  const t = sx || sy ? Math.atan2(sy, sx) : 0, cos = Math.cos(t), sin = Math.sin(t);
  const pos = new Map();
  for (const l of lines) {
    let x = (l.box.x0 + l.box.x1) / 2, y = (l.box.y0 + l.box.y1) / 2;
    if (l.turned === 90) [x, y] = [y, W - x];
    else if (l.turned === 270) [x, y] = [H - y, x];
    pos.set(l, y * cos - x * sin);
  }
  return pos;
}
const CAND = /[A-Z0-9][A-Z0-9\-\/\.]{3,}[A-Z0-9]/g;
const norm = (s) => s.normalize('NFKC').toUpperCase().replace(/[‐‑‒–—―ーｰ−]/g, '-');

// 文字列の中の見出しの位置 [{ start, end, good, word }]
function labelsIn(t) {
  const out = [];
  for (const { re, good } of LABELS) for (const m of t.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length, good, word: m[0] });
  return out.sort((a, b) => a.start - b.start);
}
// 見出しだけの行（「品番」「形名：」など）か
function labelOnly(l) {
  const t = norm(l.text).replace(/\s/g, ''), ls = labelsIn(t);
  if (!ls.length || !ls[0].good) return null;
  const rest = t.slice(0, ls[0].start) + t.slice(ls[ls.length - 1].end);
  return rest.replace(/[:：.\-]/g, '').length <= 1 ? ls[0].word : null;
}
// 品名だけの行か（型番らしい英数字を含まない）
function categoryOnly(l) {
  const t = norm(l.text).replace(/\s/g, '');
  if (!CATEGORY.test(t)) return null;
  const hasModel = [...t.matchAll(CAND)].some((m) => /[A-Z]/.test(m[0]) && /\d/.test(m[0]));
  return hasModel ? null : t;
}

// 見出しだけの行の「右」「下」にある行に加点する（写真が横倒し・大きく傾いているときは使わない）
function neighborBonus(lines) {
  const bonus = new Map();
  const flat = (l) => !l.turned && !l.vertical && Math.abs(l.angle || 0) <= 45;
  for (const lab of lines) {
    if (!flat(lab)) continue;
    // 品名の行は「下」だけを見る（右には対応部品の一覧などが並ぶことがあるため）
    const label = labelOnly(lab), cat = !label && categoryOnly(lab), word = label || cat;
    if (!word) continue;
    const h = lab.box.y1 - lab.box.y0;
    let best = null, bestD = Infinity;
    for (const l of lines) {
      if (l === lab || !flat(l)) continue;
      const ov = Math.min(l.box.y1, lab.box.y1) - Math.max(l.box.y0, lab.box.y0);
      const right = ov > 0.5 * Math.min(h, l.box.y1 - l.box.y0) && l.box.x0 >= lab.box.x1 - h * 0.5 && l.box.x0 - lab.box.x1 < 6 * h;
      // 「下」は行の中心どうしで比べる（OCR の枠は文字より上下に広く、行間が詰まっていると枠が重なるため）
      const hc = charHeight(lab), dy = (l.box.y0 + l.box.y1) / 2 - (lab.box.y0 + lab.box.y1) / 2;
      const below = dy >= 0.6 * hc && dy < 2.5 * hc && l.box.x0 < lab.box.x1 + h && l.box.x1 > lab.box.x0;
      if (!(below || (right && !cat))) continue;
      const d = right && !cat ? l.box.x0 - lab.box.x1 : dy * 3;
      if (d < bestD) { bestD = d; best = { l, where: right && !cat ? '右' : '下' }; }
    }
    if (best) bonus.set(best.l, cat ? `品名「${word}」の${best.where}` : `「${word}」の${best.where}`);
  }
  return bonus;
}

export default {
  name: '型番・品番',
  description: '英字と数字を両方含む5文字以上の英数字を探します。「品番」「形名」などの見出しの直後・右・下にあるものを優先し、「製造番号」「年製」「ロット」などの後ろにあるものは後回しにします。「品番」がない銘板では「LED照明器具」などの品名の行のすぐ下を優先し、同じ形の文字列が3つ以上並ぶもの（対応部品の一覧など）は後回しにします。定格（100V・50Hz など）は除きます。ランプの規格は除外しません。銘板が2つ以上写っているときは、写真の中央に近い銘板の型番を優先します（「優先する位置」で切り替え）。同じ銘板の中で文字が大きい行・上のほうの行を少し優先します（「文字の大きさ」「銘板の中の上下」で切り替え）。',
  params: [
    { key: 'position', label: '優先する位置', type: 'select', options: ['中央の銘板', '位置は見ない'], default: '中央の銘板' },
    { key: 'size', label: '文字の大きさ', type: 'select', options: ['大きい文字を優先', '大きさは見ない'], default: '大きい文字を優先' },
    { key: 'top', label: '銘板の中の上下', type: 'select', options: ['上のほうを優先', '上下は見ない'], default: '上のほうを優先' },
  ],
  extract(lines, p = {}, img) {
    const center = p.position !== '位置は見ない' && img?.w && img?.h;
    // 行 → かたまり（銘板）の番号。中央に近いかたまりほど番号が小さい
    const blockOf = new Map();
    const blocks = center ? groupBlocks(lines, img) : [];
    blocks.forEach((b, i) => b.lines.forEach((l) => blockOf.set(l, i)));
    const near = neighborBonus(lines);
    // 文字の大きさ：同じ銘板（位置を見ないときは写真全体）の中で比べる。自信度の低い行（ゴミ）は基準に入れない
    const useSize = p.size !== '大きさは見ない';
    const groups = blocks.length ? blocks.map((b) => b.lines) : [lines];
    const baseOf = new Map();
    // 漢字・かなを含む行は枠が高く出るので、英数字だけの行どうしで比べる
    for (const g of groups) {
      const m = median(g.filter((l) => l.conf >= 0.5 && l.text.trim().length >= 2 && !hasCJK(l.text)).map(charHeight));
      for (const l of g) baseOf.set(l, m);
    }
    // 同じ形の文字列が並んでいるか：銘板ごとに、頭の英字＋数字が同じ候補の種類を数える
    // （ほかの候補の頭の部分にすぎないもの ― NNFK91005LE9 に対する NNFK91005 など ― は数えない）
    const famOf = new Map();
    for (const l of lines) {
      const b = blockOf.get(l) ?? 0;
      for (const m of norm(l.text).replace(/\s+/g, '').matchAll(CAND)) {
        const v = m[0], k = familyKey(v);
        if (k.length < 3 || !/[A-Z]/.test(v) || !/\d/.test(v) || v.length < 5) continue;
        const key = `${b}|${k}`;
        if (!famOf.has(key)) famOf.set(key, new Set());
        famOf.get(key).add(v);
      }
    }
    const famCount = (b, v) => {
      const s = famOf.get(`${b}|${familyKey(v)}`);
      return s ? [...s].filter((x) => ![...s].some((y) => y !== x && y.startsWith(x))).length : 0;
    };
    // 銘板の中の上下の位置（0＝いちばん上・1＝いちばん下）。基準は自信度 0.5 以上の行の上端と下端
    const useTop = p.top !== '上下は見ない';
    const rp = readingPos(lines, img), topOf = new Map();
    for (const g of groups) {
      const vs = g.filter((l) => l.conf >= 0.5).map((l) => rp.get(l));
      const lo = Math.min(...vs), hi = Math.max(...vs);
      for (const l of g) topOf.set(l, hi > lo ? Math.max(0, Math.min(1, (rp.get(l) - lo) / (hi - lo))) : null);
    }

    const map = new Map();
    for (const l of lines) {
      const n = norm(l.text);
      for (const t of [n, n.replace(/\s+/g, '')]) {
        const labs = labelsIn(t);
        let first = true; // その行で最初の候補か（見出しの右・下の加点は最初の候補だけ）
        for (const m of t.matchAll(CAND)) {
          const v = m[0];
          if (/^(AC|DC)?[\d.\-\/]+(V|W|A|HZ|MM|KG|K)$/.test(v)) continue;     // 定格の数値
          if (/\dV\d|HZ|\d(V|W)$/.test(v) && !/^[A-Z]{2}/.test(v)) continue;     // 100-242V50/60HZ など
          if (!/[A-Z]/.test(v) || !/\d/.test(v) || v.length < 5) continue;
          // 文字の前後関係で加点・減点
          let bonus = 0; const why = [];
          const before = labs.filter((x) => x.end <= m.index).pop();
          const gap = before ? t.slice(before.end, m.index).replace(/[\s:：.]/g, '') : null;
          if (before && gap === '') { bonus += before.good ? BONUS.direct : BONUS.bad; why.push(before.good ? `「${before.word}」の直後` : `「${before.word}」の後ろ`); }
          else if (labs.some((x) => x.good)) { bonus += BONUS.sameLine; why.push('見出しと同じ行'); }
          if (first && near.has(l)) { bonus += BONUS.near; why.push(near.get(l)); }
          const pre = t.slice(0, m.index);
          if (/[(（][^)）]*$/.test(pre) || /×\s*$/.test(pre)) { bonus += BONUS.paren; why.push('かっこ内'); }
          const base = baseOf.get(l);
          if (useSize && base > 0 && !hasCJK(l.text)) {
            const r = charHeight(l) / base;
            bonus += SIZE * Math.max(-1, Math.min(1, Math.log2(r)));
            if (r >= 1.15) why.push(`文字が大きい（${r.toFixed(1)} 倍）`);
            else if (r <= 0.87) why.push(`文字が小さい（${r.toFixed(1)} 倍）`);
          }
          const tp = topOf.get(l);
          if (useTop && tp != null) {
            bonus += TOP * (1 - 2 * tp);
            if (tp <= 0.34) why.push('銘板の上のほう');
            else if (tp >= 0.67) why.push('銘板の下のほう');
          }
          const block = blockOf.get(l) ?? 0;
          const fc = famCount(block, v);
          if (fc >= FAMILY_MIN) { bonus += FAMILY; why.push(`同じ形の文字列が ${fc} 個並ぶ（対応部品などの一覧）`); }
          first = false;
          const score = l.conf + bonus + v.length / 1000;
          const old = map.get(v);
          if (!old || old.block > block || (old.block === block && old.score < score)) map.set(v, { value: v, conf: l.conf, score, block, why });
        }
      }
    }
    // 並べ方：中央に近い銘板の候補が先。同じ銘板の中では点数（自信度＋前後関係の加点）の順
    const used = [...new Set([...map.values()].map((c) => c.block))].sort((a, b) => a - b);
    const items = [...map.values()]
      .sort((a, b) => a.block - b.block || b.score - a.score)
      .slice(0, 10)
      .map((c) => ({
        value: c.value, conf: c.conf,
        note: [...c.why, center && used.length > 1 ? (c.block === used[0] ? '中央の銘板' : `別の銘板（中央から ${Math.round(blocks[c.block].dist * 100)}%）`) : ''].filter(Boolean).join('・'),
      }));
    return { primary: items[0]?.value || '', items };
  },
};
