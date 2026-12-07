// Excel（.xlsx）を作る部品。外の部品は使わない（xlsx は XML を zip にまとめたもの）。ブラウザの中だけで動く
// sheet = { name, cols: [幅], rows: [{ h, cells: [セル] }], merges: ['A1:C1'], freeze: { x, y }, filter: 'A3:F20',
//           titleRow: 3, landscape, images: [{ col, row, w, h, dx, dy, data: Uint8Array(JPEG) }] }
// セル = { v: 文字か数字, f: 数式（v は計算した値）, s: 見た目 } か null
// 見た目 = { font: { size, bold, color }, fill, border, h: 'left'|'center'|'right', va: 'top'|'center', wrap, fmt }
import { createZip } from './zip.js?v=202612071559';
// XML に入れられない制御文字は捨てる（入っていると Excel で開けなくなる）
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const EMU = 9525; // 1px

export const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

// ---------------- xlsx ----------------
export async function makeXlsx(sheets, fontName = '游ゴシック') {
  const strings = new Map();
  const str = (s) => { if (!strings.has(s)) strings.set(s, strings.size); return strings.get(s); };
  // 見た目は同じものをまとめて番号で指す
  const table = (first) => { const list = [...first]; return { list, add: (x) => { const i = list.indexOf(x); return i >= 0 ? i : list.push(x) - 1; } }; };
  const font = ({ size = 11, bold = false, color = '#222222' } = {}) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color.slice(1).toUpperCase()}"/><name val="${fontName}"/></font>`;
  const fonts = table([font()]);
  const fills = table(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']);
  const borders = table(['<border><left/><right/><top/><bottom/><diagonal/></border>']);
  const fmts = table([]);
  const xfs = table(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);
  const style = (s) => {
    if (!s) return 0;
    const fo = fonts.add(font(s.font));
    const fi = s.fill ? fills.add(`<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill.slice(1).toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (k) => `<${k} style="thin"><color rgb="FF${(s.border || '').slice(1).toUpperCase()}"/></${k}>`;
    const bo = s.border ? borders.add(`<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`) : 0;
    const nf = s.fmt ? 164 + fmts.add(s.fmt) : 0;
    const al = `<alignment${s.h ? ` horizontal="${s.h}"` : ''} vertical="${s.va || 'center'}"${s.wrap ? ' wrapText="1"' : ''}/>`;
    return xfs.add(`<xf numFmtId="${nf}" fontId="${fo}" fillId="${fi}" borderId="${bo}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`);
  };

  const files = [], types = [], names = [];
  let media = 0, drawings = 0;
  sheets.forEach((sh, si) => {
    const rows = sh.rows.map((r, ri) => {
      const cells = r.cells.map((c, ci) => {
        if (!c) return '';
        const at = `r="${colName(ci)}${ri + 1}" s="${style(c.s)}"`;
        if (c.f) return `<c ${at}><f>${esc(c.f)}</f><v>${c.v}</v></c>`;
        if (typeof c.v === 'number') return `<c ${at}><v>${c.v}</v></c>`;
        return c.v ? `<c ${at} t="s"><v>${str(c.v)}</v></c>` : `<c ${at}/>`;
      }).join('');
      return `<row r="${ri + 1}"${r.h ? ` ht="${r.h}" customHeight="1"` : ''}>${cells}</row>`;
    }).join('');
    let pane = '';
    if (sh.freeze) {
      const { x = 0, y = 0 } = sh.freeze, p = x && y ? 'bottomRight' : y ? 'bottomLeft' : 'topRight';
      pane = `<pane${x ? ` xSplit="${x}"` : ''}${y ? ` ySplit="${y}"` : ''} topLeftCell="${colName(x)}${y + 1}" activePane="${p}" state="frozen"/><selection pane="${p}"/>`;
    }
    const q = `'${sh.name.replace(/'/g, "''")}'`;
    if (sh.filter) names.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${si}" hidden="1">${esc(q)}!${sh.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>`);
    if (sh.titleRow) names.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${si}">${esc(q)}!$${sh.titleRow}:$${sh.titleRow}</definedName>`);
    const images = sh.images || [];
    files.push([`xl/worksheets/sheet${si + 1}.xml`, `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews><sheetView showGridLines="0"${si ? '' : ' tabSelected="1"'} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18.75"/>`
      + `<cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>`
      + (sh.filter ? `<autoFilter ref="${sh.filter}"/>` : '')
      + (sh.merges?.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
      + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
      + `<pageSetup paperSize="9" orientation="${sh.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
      + '<headerFooter><oddFooter>&amp;L&amp;A&amp;R&amp;P / &amp;N</oddFooter></headerFooter>'
      + (images.length ? '<drawing r:id="rId1"/>' : '') + '</worksheet>']);
    types.push([`/xl/worksheets/sheet${si + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']);
    if (images.length) {
      const n = ++drawings;
      const rels = [], anchors = images.map((im, i) => {
        const m = ++media;
        files.push([`xl/media/image${m}.jpeg`, im.data]);
        rels.push(`<Relationship Id="rId${i + 1}" Type="${REL}/image" Target="../media/image${m}.jpeg"/>`);
        return `<xdr:oneCellAnchor><xdr:from><xdr:col>${im.col}</xdr:col><xdr:colOff>${(im.dx || 0) * EMU}</xdr:colOff><xdr:row>${im.row}</xdr:row><xdr:rowOff>${(im.dy || 0) * EMU}</xdr:rowOff></xdr:from>`
          + `<xdr:ext cx="${Math.round(im.w * EMU)}" cy="${Math.round(im.h * EMU)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="写真${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
          + `<xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(im.w * EMU)}" cy="${Math.round(im.h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
      });
      files.push([`xl/drawings/drawing${n}.xml`, `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${anchors.join('')}</xdr:wsDr>`]);
      files.push([`xl/drawings/_rels/drawing${n}.xml.rels`, `${HEAD}<Relationships xmlns="${PKG}">${rels.join('')}</Relationships>`]);
      files.push([`xl/worksheets/_rels/sheet${si + 1}.xml.rels`, `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`]);
      types.push([`/xl/drawings/drawing${n}.xml`, 'application/vnd.openxmlformats-officedocument.drawing+xml']);
    }
  });

  const SS = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  types.push(['/xl/workbook.xml', `${SS}sheet.main+xml`], ['/xl/styles.xml', `${SS}styles+xml`], ['/xl/sharedStrings.xml', `${SS}sharedStrings+xml`]);
  const group = (tag, list) => `<${tag} count="${list.length}">${list.join('')}</${tag}>`;
  const k = sheets.length;
  files.unshift(
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>${types.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names.length ? `<definedNames>${names.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PKG}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${k + 1}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${k + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${NS}">${fmts.list.length ? group('numFmts', fmts.list.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`)) : ''}${group('fonts', fonts.list)}${group('fills', fills.list)}${group('borders', borders.list)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${group('cellXfs', xfs.list)}<cellStyles count="1"><cellStyle name="標準" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ['xl/sharedStrings.xml', `${HEAD}<sst xmlns="${NS}" uniqueCount="${strings.size}">${[...strings.keys()].map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`],
  );
  const zip = createZip();
  for (const [name, body] of files) await zip.add(name, body);
  return zip.finish(`${SS}sheet`);
}
