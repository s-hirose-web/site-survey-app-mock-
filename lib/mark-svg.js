// 図面のマーク ●▲■× の形（SVG）。現場調査・案件情報で使う
//   白いふちを付けて、図面の線の上でも見えるようにする
const NS = 'http://www.w3.org/2000/svg';

export function markSvg(shape, color, size) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.classList.add('mark-svg');
  if (shape === 'cross') {
    // ×：白いふちを下に敷く
    for (const [stroke, w] of [['#fff', 7], [color, 4]]) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', 'M5 5L19 19M19 5L5 19'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', stroke);
      path.setAttribute('stroke-width', w); path.setAttribute('stroke-linecap', 'round');
      svg.append(path);
    }
    return svg;
  }
  const s = document.createElementNS(NS, shape === 'circle' ? 'circle' : shape === 'square' ? 'rect' : 'path');
  if (shape === 'circle') { s.setAttribute('cx', 12); s.setAttribute('cy', 12); s.setAttribute('r', 9); }
  else if (shape === 'square') { s.setAttribute('x', 3.5); s.setAttribute('y', 3.5); s.setAttribute('width', 17); s.setAttribute('height', 17); s.setAttribute('rx', 1.5); }
  else s.setAttribute('d', 'M12 2.5L22 20.5H2z');
  s.setAttribute('fill', color); s.setAttribute('stroke', '#fff'); s.setAttribute('stroke-width', 2); s.setAttribute('stroke-linejoin', 'round');
  svg.append(s);
  return svg;
}

// 色を選ぶボタンのしずく（マークの ● と見分けがつくように）
export function dropSvg(color, size) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M12 2.5C9 7 5.5 10.6 5.5 14.6a6.5 6.5 0 0 0 13 0C18.5 10.6 15 7 12 2.5z');
  path.setAttribute('fill', color); path.setAttribute('stroke', 'rgba(0,0,0,0.25)'); path.setAttribute('stroke-width', 1);
  svg.append(path);
  return svg;
}
