// ダミーの .xlsx / .docx を組み立てる部品（qa）。
// make-fixtures.mjs と自動テストの両方で使う。XML は文字列で書き、JSZip で固める。
// 生成物を毎回同じバイトにするため、zip の中の日時は固定する。
import JSZip from 'jszip';

export const FIXED_DATE = new Date(Date.UTC(2026, 0, 1, 0, 0, 0));

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** [[path, string|Uint8Array], ...] を zip の bytes にする */
export async function zipParts(parts) {
  const zip = new JSZip();
  for (const [p, c] of parts) zip.file(p, c, { date: FIXED_DATE, createFolders: false });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

// ---------------------------------------------------------------- 日付

/** 'YYYY-MM-DD' → Excel のシリアル値 */
export function dateToSerial(iso, date1904 = false) {
  const [y, m, d] = iso.split('-').map(Number);
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return Math.round((Date.UTC(y, m - 1, d) - base) / 86400000);
}

// ---------------------------------------------------------------- Excel

// 表示形式（ユーザー定義は 176 から）
const NUM_FMTS = [
  [176, 'yyyy"年"m"月"d"日"'],
  [177, '#,##0"円"'],
  [178, 'yyyy/m/d'],
];

// セルの書式（cellXfs の並び）。名前 → 番号
export const XF = {
  default: 0,
  border: 1, // 罫線
  bold: 2, // 罫線 + 太字
  money: 3, // 罫線 + #,##0（組み込み 3）
  dateJa: 4, // 罫線 + yyyy"年"m"月"d"日"（ユーザー定義 176）
  title: 5, // 太字 16pt、中央
  wrap: 6, // 罫線 + 折り返し
  moneyYen: 7, // 罫線 + 太字 + #,##0"円"（ユーザー定義 177）
  dateBuiltin: 8, // 罫線 + 組み込み 14（日付）
  dateSlash: 9, // 罫線 + yyyy/m/d（ユーザー定義 178）
  text: 10, // 罫線 + 文字列 @（組み込み 49）
  note: 11, // 罫線なし、折り返し
};

function stylesXml() {
  const xf = (numFmtId, fontId, borderId, extra = '') =>
    `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="0" borderId="${borderId}" xfId="0"` +
    `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${borderId ? ' applyBorder="1"' : ''}` +
    (extra ? ` applyAlignment="1">${extra}</xf>` : '/>');
  const xfs = [
    xf(0, 0, 0),
    xf(0, 0, 1),
    xf(0, 1, 1),
    xf(3, 0, 1),
    xf(176, 0, 1),
    xf(0, 2, 0, '<alignment horizontal="center" vertical="center"/>'),
    xf(0, 0, 1, '<alignment vertical="top" wrapText="1"/>'),
    xf(177, 1, 1),
    xf(14, 0, 1),
    xf(178, 0, 1),
    xf(49, 0, 1),
    xf(0, 0, 0, '<alignment vertical="top" wrapText="1"/>'),
  ];
  const font = (b, sz) =>
    `<font>${b ? '<b/>' : ''}<sz val="${sz}"/><color theme="1"/><name val="游ゴシック"/><family val="3"/><charset val="128"/><scheme val="minor"/></font>`;
  return (
    XML_HEAD +
    `<styleSheet xmlns="${NS_MAIN}">` +
    `<numFmts count="${NUM_FMTS.length}">${NUM_FMTS.map(([id, c]) => `<numFmt numFmtId="${id}" formatCode="${esc(c)}"/>`).join('')}</numFmts>` +
    `<fonts count="3">${font(false, 11)}${font(true, 11)}${font(true, 16)}</fonts>` +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color indexed="64"/></left><right style="thin"><color indexed="64"/></right>' +
    '<top style="thin"><color indexed="64"/></top><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="標準" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>' +
    '</styleSheet>'
  );
}

function colToNum(col) {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function splitRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  return { col: m[1], row: Number(m[2]) };
}

/**
 * セルの書き方:
 *   'ふつうの文字'                         → 共有文字列
 *   { v: '文字', s: 'border' }             → 共有文字列 + 書式
 *   { n: 123, s: 'money' }                 → 数値
 *   { date: '2026-12-10', s: 'dateSlash' } → 日付（シリアル値）
 *   { f: 'B8+B9', n: 0, s: 'money' }       → 数式（n は保存しておく計算結果）
 *   { rich: [{ t: '文字', b: true }], s }  → リッチテキストの共有文字列
 *   { inline: '文字', s }                  → インライン文字列（t="inlineStr"）
 *   { s: 'border' }                        → 値なし（書式だけ）
 */
export async function buildXlsx({ sheets, date1904 = false, calcPr = true }) {
  const sst = []; // [{ key, xml }]
  const sstIndex = new Map();
  let sstCount = 0;
  const addString = (text) => {
    sstCount++;
    const key = 'p:' + text;
    if (!sstIndex.has(key)) {
      sstIndex.set(key, sst.length);
      const sp = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : '';
      sst.push(`<si><t${sp}>${esc(text)}</t></si>`);
    }
    return sstIndex.get(key);
  };
  const addRich = (runs) => {
    sstCount++;
    sst.push(
      '<si>' +
        runs
          .map(
            (r) =>
              `<r><rPr>${r.b ? '<b/>' : ''}<sz val="11"/><color theme="1"/><rFont val="游ゴシック"/><family val="3"/><charset val="128"/><scheme val="minor"/></rPr>` +
              `<t xml:space="preserve">${esc(r.t)}</t></r>`,
          )
          .join('') +
        '</si>',
    );
    return sst.length - 1;
  };

  const parts = [];
  const sheetXmls = [];
  const drawings = [];
  sheets.forEach((sh, i) => {
    const rows = new Map();
    let maxCol = 1;
    let maxRow = 1;
    for (const [ref, raw] of Object.entries(sh.cells)) {
      const { col, row } = splitRef(ref);
      maxCol = Math.max(maxCol, colToNum(col));
      maxRow = Math.max(maxRow, row);
      const c = typeof raw === 'string' ? { v: raw } : raw;
      const s = c.s ? ` s="${XF[c.s]}"` : '';
      let xml;
      if (c.f !== undefined) xml = `<c r="${ref}"${s}><f>${esc(c.f)}</f><v>${c.n ?? 0}</v></c>`;
      else if (c.n !== undefined) xml = `<c r="${ref}"${s}><v>${c.n}</v></c>`;
      else if (c.date !== undefined) xml = `<c r="${ref}"${s}><v>${dateToSerial(c.date, date1904)}</v></c>`;
      else if (c.rich !== undefined) xml = `<c r="${ref}"${s} t="s"><v>${addRich(c.rich)}</v></c>`;
      else if (c.inline !== undefined)
        xml = `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.inline)}</t></is></c>`;
      else if (c.v !== undefined) xml = `<c r="${ref}"${s} t="s"><v>${addString(c.v)}</v></c>`;
      else xml = `<c r="${ref}"${s}/>`;
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push([colToNum(col), xml]);
    }
    const lastCol = String.fromCharCode(64 + maxCol);
    const rowXml = [...rows.keys()]
      .sort((a, b) => a - b)
      .map((r) => {
        const ht = sh.rowHeights?.[r] ? ` ht="${sh.rowHeights[r]}" customHeight="1"` : '';
        const cells = rows
          .get(r)
          .sort((a, b) => a[0] - b[0])
          .map((x) => x[1])
          .join('');
        return `<row r="${r}"${ht}>${cells}</row>`;
      })
      .join('');
    const cols = sh.cols?.length
      ? `<cols>${sh.cols.map(([min, max, w]) => `<col min="${min}" max="${max}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      : '';
    const merges = sh.merges?.length
      ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';
    const hasDrawing = !!sh.shapeText;
    const xml =
      XML_HEAD +
      `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      `<dimension ref="A1:${lastCol}${maxRow}"/>` +
      `<sheetViews><sheetView${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0"/></sheetViews>` +
      '<sheetFormatPr defaultRowHeight="18.75"/>' +
      cols +
      `<sheetData>${rowXml}</sheetData>` +
      merges +
      '<printOptions horizontalCentered="1"/>' +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="9" orientation="portrait" fitToHeight="1" fitToWidth="1"/>' +
      (hasDrawing ? '<drawing r:id="rId1"/>' : '') +
      '</worksheet>';
    sheetXmls.push(xml);
    if (hasDrawing) drawings.push({ sheet: i + 1, text: sh.shapeText });
  });

  const wbRels = [];
  sheets.forEach((_, i) =>
    wbRels.push(`<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`),
  );
  wbRels.push(`<Relationship Id="rId${sheets.length + 1}" Type="${NS_REL}/styles" Target="styles.xml"/>`);
  wbRels.push(`<Relationship Id="rId${sheets.length + 2}" Type="${NS_REL}/sharedStrings" Target="sharedStrings.xml"/>`);

  const defined = sheets
    .map((sh, i) => (sh.printArea ? `<definedName name="_xlnm.Print_Area" localSheetId="${i}">${sh.name}!${sh.printArea}</definedName>` : ''))
    .join('');
  const workbook =
    XML_HEAD +
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<workbookPr${date1904 ? ' date1904="1"' : ''} defaultThemeVersion="166925"/>` +
    '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="19200" windowHeight="10800"/></bookViews>' +
    `<sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
    (defined ? `<definedNames>${defined}</definedNames>` : '') +
    (calcPr ? '<calcPr calcId="191029"/>' : '') +
    '</workbook>';

  const ct =
    XML_HEAD +
    `<Types xmlns="${NS_CT}">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    sheets
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    drawings
      .map(
        (d) => `<Override PartName="/xl/drawings/drawing${d.sheet}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`,
      )
      .join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
    '</Types>';

  parts.push(['[Content_Types].xml', ct]);
  parts.push([
    '_rels/.rels',
    XML_HEAD +
      `<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  ]);
  parts.push(['xl/workbook.xml', workbook]);
  parts.push(['xl/_rels/workbook.xml.rels', XML_HEAD + `<Relationships xmlns="${NS_PKG_REL}">${wbRels.join('')}</Relationships>`]);
  sheetXmls.forEach((x, i) => parts.push([`xl/worksheets/sheet${i + 1}.xml`, x]));
  for (const d of drawings) {
    parts.push([
      `xl/worksheets/_rels/sheet${d.sheet}.xml.rels`,
      XML_HEAD +
        `<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/drawing" Target="../drawings/drawing${d.sheet}.xml"/></Relationships>`,
    ]);
    parts.push([`xl/drawings/drawing${d.sheet}.xml`, drawingXml(d.text)]);
  }
  parts.push(['xl/styles.xml', stylesXml()]);
  parts.push([
    'xl/sharedStrings.xml',
    XML_HEAD + `<sst xmlns="${NS_MAIN}" count="${sstCount}" uniqueCount="${sst.length}">${sst.join('')}</sst>`,
  ]);
  return zipParts(parts);
}

function drawingXml(text) {
  return (
    XML_HEAD +
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<xdr:twoCellAnchor>' +
    '<xdr:from><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>' +
    '<xdr:to><xdr:col>7</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>' +
    '<xdr:sp macro="" textlink="">' +
    '<xdr:nvSpPr><xdr:cNvPr id="2" name="テキスト ボックス 1"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr>' +
    '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2000000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></xdr:spPr>' +
    '<xdr:txBody><a:bodyPr vertOverflow="clip" wrap="square" rtlCol="0" anchor="t"/><a:lstStyle/>' +
    `<a:p><a:r><a:rPr lang="ja-JP" altLang="en-US" sz="1100"/><a:t>${esc(text)}</a:t></a:r></a:p></xdr:txBody>` +
    '</xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>'
  );
}

// ---------------------------------------------------------------- Word

/** 文字の連なり。b=太字。preserve を省くと前後に空白があるときだけ xml:space を付ける */
export function wr(t, { b = false } = {}) {
  const sp = /^\s|\s$/.test(t) ? ' xml:space="preserve"' : '';
  return `<w:r>${b ? '<w:rPr><w:b/><w:bCs/></w:rPr>' : ''}<w:t${sp}>${esc(t)}</w:t></w:r>`;
}
/** 段落。runs は wr() の結果か、そのまま入れる XML の配列 */
export function wp(runs, { center = false, bold = false } = {}) {
  const ppr = center || bold ? `<w:pPr>${center ? '<w:jc w:val="center"/>' : ''}${bold ? '<w:rPr><w:b/></w:rPr>' : ''}</w:pPr>` : '';
  return `<w:p>${ppr}${runs.join('')}</w:p>`;
}
/** 罫線つきの表。rows = [[cellParagraphXml, ...], ...] */
export function wtbl(rows, widths) {
  const b = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  return (
    '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>' +
    `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b).join('')}</w:tblBorders>` +
    '<w:tblLook w:val="04A0"/></w:tblPr>' +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
    rows
      .map(
        (cells) =>
          '<w:tr>' + cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${c}</w:tc>`).join('') + '</w:tr>',
      )
      .join('') +
    '</w:tbl>'
  );
}

export async function buildDocx({ body, header = null }) {
  const rels = [`<Relationship Id="rId1" Type="${NS_REL}/styles" Target="styles.xml"/>`];
  if (header) rels.push(`<Relationship Id="rId2" Type="${NS_REL}/header" Target="header1.xml"/>`);
  const sectPr =
    '<w:sectPr>' +
    (header ? '<w:headerReference w:type="default" r:id="rId2"/>' : '') +
    '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1985" w:right="1701" w:bottom="1701" w:left="1701" w:header="851" w:footer="992" w:gutter="0"/>' +
    '</w:sectPr>';
  const doc = XML_HEAD + `<w:document xmlns:w="${NS_W}" xmlns:r="${NS_REL}"><w:body>${body}${sectPr}</w:body></w:document>`;
  const styles =
    XML_HEAD +
    `<w:styles xmlns:w="${NS_W}"><w:docDefaults><w:rPrDefault><w:rPr>` +
    '<w:rFonts w:ascii="游明朝" w:eastAsia="游明朝" w:hAnsi="游明朝"/><w:kern w:val="2"/><w:sz w:val="21"/><w:szCs w:val="22"/>' +
    '<w:lang w:val="en-US" w:eastAsia="ja-JP" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '</w:styles>';
  const ct =
    XML_HEAD +
    `<Types xmlns="${NS_CT}">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    (header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : '') +
    '</Types>';
  const parts = [
    ['[Content_Types].xml', ct],
    [
      '_rels/.rels',
      XML_HEAD +
        `<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ],
    ['word/document.xml', doc],
    ['word/_rels/document.xml.rels', XML_HEAD + `<Relationships xmlns="${NS_PKG_REL}">${rels.join('')}</Relationships>`],
    ['word/styles.xml', styles],
  ];
  if (header) parts.push(['word/header1.xml', XML_HEAD + `<w:hdr xmlns:w="${NS_W}" xmlns:r="${NS_REL}">${header}</w:hdr>`]);
  return zipParts(parts);
}
