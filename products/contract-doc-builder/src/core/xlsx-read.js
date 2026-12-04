// xlsx を読む共通の部品と、XML を文字列のまま扱う小さな道具（DOMParser は使わない）。
// fill-xlsx.js / fill-docx.js もここの道具を使う。
import { findMarkers } from './markers.js';
import { serialToIso } from './values.js';

// ---------- ZIP ----------

export function getJSZip() {
  const Z = globalThis.JSZip;
  if (!Z) throw new Error('JSZip が読み込まれていません');
  return Z;
}

export async function loadZip(bytes) {
  return getJSZip().loadAsync(bytes);
}

export async function zipText(zip, path) {
  const f = zip.file(path);
  return f ? f.async('string') : null;
}

// 部品を書き換える（フォルダの項目を足さない。順番はそのまま）
export function zipPut(zip, path, text) {
  zip.file(path, text, { createFolders: false });
}

export async function zipToBytes(zip) {
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

// ---------- XML の文字 ----------

export function xmlUnescape(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (m, e) => {
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'amp') return '&';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try { return String.fromCodePoint(code); } catch (err) { return m; }
  });
}

// 要素の中身として書く文字（XMLで使えない制御文字は取る）
export function xmlEscapeText(s) {
  return String(s)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function xmlEscapeAttr(s) {
  return xmlEscapeText(s).replace(/"/g, '&quot;');
}

// ---------- タグと要素 ----------

const XML_ATTRS_RE = '(?:\\s+[^\\s=/>]+\\s*=\\s*(?:"[^"]*"|\'[^\']*\'))*\\s*';

// 開始タグの文字（'<c r="A1" s="2">' など）から属性を読む
export function getAttr(startTag, name) {
  const re = new RegExp('\\s' + name.replace(/[.:]/g, '\\$&') + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')');
  const m = re.exec(startTag);
  if (!m) return null;
  return xmlUnescape(m[1] !== undefined ? m[1] : m[2]);
}

export function setAttr(startTag, name, value) {
  const re = new RegExp('(\\s' + name.replace(/[.:]/g, '\\$&') + '\\s*=\\s*)(?:"[^"]*"|\'[^\']*\')');
  const v = '"' + xmlEscapeAttr(value) + '"';
  if (re.test(startTag)) return startTag.replace(re, (m, p1) => p1 + v);
  return startTag.replace(/\s*(\/?)>$/, (m, slash) => ` ${name}=${v}${slash}>`);
}

export function removeAttr(startTag, name) {
  const re = new RegExp('\\s+' + name.replace(/[.:]/g, '\\$&') + '\\s*=\\s*(?:"[^"]*"|\'[^\']*\')');
  return startTag.replace(re, '');
}

// 入れ子にならない要素を探す（c, si, row, t, is, rPh など）。名前の前の接頭辞（x: など）も受け付ける。
// 戻り値: [{ start, openEnd, contentStart, contentEnd, end, openTag, qname, selfClosing }]
export function findElements(xml, localName, from, to) {
  const start = from || 0;
  const stop = to === undefined ? xml.length : to;
  const re = new RegExp('<((?:[A-Za-z_][\\w.-]*:)?' + localName + ')(?=[\\s/>])' + XML_ATTRS_RE + '(/?)>', 'g');
  re.lastIndex = start;
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    if (m.index >= stop) break;
    const qname = m[1];
    const openTag = m[0];
    const openEnd = m.index + openTag.length;
    if (m[2] === '/') {
      out.push({ start: m.index, openEnd, contentStart: openEnd, contentEnd: openEnd, end: openEnd, openTag, qname, selfClosing: true });
      continue;
    }
    const closeTag = '</' + qname + '>';
    const closeAt = xml.indexOf(closeTag, openEnd);
    if (closeAt === -1 || closeAt >= stop) break;
    const end = closeAt + closeTag.length;
    out.push({ start: m.index, openEnd, contentStart: openEnd, contentEnd: closeAt, end, openTag, qname, selfClosing: false });
    re.lastIndex = end;
  }
  return out;
}

// 文字の部品（<t> / <w:t>）の一覧。excludeLocal の要素（ふりがなの rPh など）の中は除く。
// 戻り値: [{ openStart, openEnd, contentStart, contentEnd, openTag, text }]
export function findTextNodes(xml, from, to, textLocal, excludeLocal) {
  const excluded = excludeLocal ? findElements(xml, excludeLocal, from, to) : [];
  return findElements(xml, textLocal, from, to)
    .filter((e) => !e.selfClosing && !excluded.some((x) => e.start >= x.start && e.start < x.end))
    .map((e) => ({
      openStart: e.start, openEnd: e.openEnd, contentStart: e.contentStart, contentEnd: e.contentEnd,
      openTag: e.openTag, text: xmlUnescape(xml.slice(e.contentStart, e.contentEnd)),
    }));
}

// 文字の部品にまたがる目印を置き換える（Word の段落・Excel のリッチテキストで共通）。
// 置き換えた文字は目印の始まりがある部品に入れ、残りの部品から目印の部分を消す。
// 戻り値: 書き換え [{ start, end, text }]（xml の start〜end を text にする）。変える必要がなければ []
export function replaceAcrossTextNodes(nodes, values) {
  if (!nodes.length) return [];
  const full = nodes.map((n) => n.text).join('');
  if (full.indexOf('{{') === -1) return [];
  const targets = findMarkers(full).found.filter((f) => Object.prototype.hasOwnProperty.call(values, f.name));
  if (!targets.length) return [];

  const edits = [];
  let offset = 0;
  let ti = 0;
  for (const node of nodes) {
    const nodeStart = offset;
    const nodeEnd = offset + node.text.length;
    let out = '';
    for (let p = nodeStart; p < nodeEnd; p++) {
      while (ti < targets.length && targets[ti].end <= p) ti++;
      const t = targets[ti];
      if (t && p >= t.start && p < t.end) {
        if (p === t.start) out += values[t.name].text;
      } else {
        out += full[p];
      }
    }
    offset = nodeEnd;
    if (out !== node.text) {
      let openTag = node.openTag;
      if (getAttr(openTag, 'xml:space') !== 'preserve') openTag = setAttr(openTag, 'xml:space', 'preserve');
      edits.push({ start: node.openStart, end: node.contentEnd, text: openTag + xmlEscapeText(out) });
    }
  }
  return edits;
}

// 書き換えをまとめて当てる（重ならないこと）
export function applyEdits(xml, edits) {
  if (!edits.length) return xml;
  const sorted = edits.slice().sort((a, b) => a.start - b.start);
  let out = '';
  let pos = 0;
  for (const e of sorted) {
    out += xml.slice(pos, e.start) + e.text;
    pos = e.end;
  }
  return out + xml.slice(pos);
}

// ---------- xlsx の部品の場所 ----------

function xlsxResolvePath(baseDir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir ? baseDir.split('/') : []).concat(target.split('/'));
  const out = [];
  for (const p of parts) {
    if (p === '' || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}

function xlsxParseRels(xml) {
  if (!xml) return [];
  return findElements(xml, 'Relationship').map((e) => ({
    id: getAttr(e.openTag, 'Id'),
    type: getAttr(e.openTag, 'Type') || '',
    target: getAttr(e.openTag, 'Target') || '',
    external: getAttr(e.openTag, 'TargetMode') === 'External',
  }));
}

// 戻り値: { workbookPath, workbookXml, date1904, sheets: [{ name, path }], sstPath, stylesPath }
// xlsx でなければ throw
export async function readXlsxLayout(zip) {
  const rootRels = xlsxParseRels(await zipText(zip, '_rels/.rels'));
  const office = rootRels.find((r) => /\/officeDocument$/.test(r.type));
  const workbookPath = office ? xlsxResolvePath('', office.target) : 'xl/workbook.xml';
  const workbookXml = await zipText(zip, workbookPath);
  if (!workbookXml || !/<(?:\w+:)?workbook[\s>]/.test(workbookXml)) throw new Error('xlsx ではありません');
  const dir = workbookPath.includes('/') ? workbookPath.slice(0, workbookPath.lastIndexOf('/')) : '';
  const relsPath = (dir ? dir + '/' : '') + '_rels/' + workbookPath.slice(workbookPath.lastIndexOf('/') + 1) + '.rels';
  const rels = xlsxParseRels(await zipText(zip, relsPath)).filter((r) => !r.external);

  const wbPr = findElements(workbookXml, 'workbookPr')[0];
  const d1904 = wbPr ? getAttr(wbPr.openTag, 'date1904') : null;
  const date1904 = d1904 === '1' || d1904 === 'true';

  const sheets = [];
  for (const e of findElements(workbookXml, 'sheet')) {
    const rid = getAttr(e.openTag, 'r:id');
    const rel = rels.find((r) => r.id === rid);
    if (rel && /\/worksheet$/.test(rel.type)) {
      sheets.push({ name: getAttr(e.openTag, 'name') || '', path: xlsxResolvePath(dir, rel.target) });
    }
  }
  const sst = rels.find((r) => /\/sharedStrings$/.test(r.type));
  const sty = rels.find((r) => /\/styles$/.test(r.type));
  return {
    workbookPath, workbookXml, date1904, sheets,
    sstPath: sst ? xlsxResolvePath(dir, sst.target) : null,
    stylesPath: sty ? xlsxResolvePath(dir, sty.target) : null,
  };
}

// ---------- 共有文字列 ----------

// 戻り値: [{ start, end, contentStart, contentEnd, nodes, text }]（ふりがな rPh は除く）
export function parseSharedStringItems(xml) {
  if (!xml) return [];
  return findElements(xml, 'si').map((si) => {
    const nodes = si.selfClosing ? [] : findTextNodes(xml, si.contentStart, si.contentEnd, 't', 'rPh');
    return { start: si.start, end: si.end, contentStart: si.contentStart, contentEnd: si.contentEnd, nodes, text: nodes.map((n) => n.text).join('') };
  });
}

// ---------- 表示形式 ----------

const XLSX_BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47,
  27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]); // 27〜36・50〜58 は日本語の日付の形

export function isDateFormatCode(code) {
  const s = String(code || '')
    .replace(/"[^"]*"/g, '')
    .replace(/E[+-]/gi, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/_.|\*./g, '');
  if (/general/i.test(s)) return false;
  return /[yde]/i.test(s) || (/m/i.test(s) && !/[hs]/i.test(s)) || /g/i.test(s);
}

// 戻り値: s（スタイル番号）→ 日付の表示形式か を返す関数
export function parseDateStyles(stylesXml) {
  if (!stylesXml) return () => false;
  const custom = {};
  for (const e of findElements(stylesXml, 'numFmt')) {
    custom[getAttr(e.openTag, 'numFmtId')] = getAttr(e.openTag, 'formatCode');
  }
  const cellXfs = findElements(stylesXml, 'cellXfs')[0];
  const flags = [];
  if (cellXfs && !cellXfs.selfClosing) {
    for (const xf of findElements(stylesXml, 'xf', cellXfs.contentStart, cellXfs.contentEnd)) {
      const id = Number(getAttr(xf.openTag, 'numFmtId') || 0);
      const code = custom[String(id)];
      flags.push(code !== undefined ? isDateFormatCode(code) : XLSX_BUILTIN_DATE_FORMATS.has(id));
    }
  }
  return (s) => !!flags[Number(s) || 0];
}

// ---------- セル ----------

export function columnToIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n; // A = 1
}

// ワークシートのセルを読む。
// 戻り値: [{ row, col, ref, start, end, openTag, contentStart, contentEnd, selfClosing, t, s, v, hasFormula, isEl }]
export function parseSheetCells(xml) {
  const cells = [];
  const sd = findElements(xml, 'sheetData')[0];
  if (!sd || sd.selfClosing) return cells;
  let lastRow = 0;
  for (const row of findElements(xml, 'row', sd.contentStart, sd.contentEnd)) {
    const rAttr = getAttr(row.openTag, 'r');
    const rowNum = rAttr ? Number(rAttr) : lastRow + 1;
    lastRow = rowNum;
    if (row.selfClosing) continue;
    let lastCol = 0;
    for (const c of findElements(xml, 'c', row.contentStart, row.contentEnd)) {
      const ref = getAttr(c.openTag, 'r');
      const m = ref ? /^([A-Za-z]+)(\d+)$/.exec(ref) : null;
      const col = m ? columnToIndex(m[1]) : lastCol + 1;
      lastCol = col;
      let v = null;
      let hasFormula = false;
      let isEl = null;
      if (!c.selfClosing) {
        const vEl = findElements(xml, 'v', c.contentStart, c.contentEnd)[0];
        if (vEl) v = xmlUnescape(xml.slice(vEl.contentStart, vEl.contentEnd));
        hasFormula = findElements(xml, 'f', c.contentStart, c.contentEnd).length > 0;
        isEl = findElements(xml, 'is', c.contentStart, c.contentEnd)[0] || null;
      }
      cells.push({
        row: m ? Number(m[2]) : rowNum, col, ref, start: c.start, end: c.end, openTag: c.openTag,
        contentStart: c.contentStart, contentEnd: c.contentEnd, selfClosing: c.selfClosing,
        t: getAttr(c.openTag, 't') || 'n', s: getAttr(c.openTag, 's'), v, hasFormula, isEl,
      });
    }
  }
  return cells;
}

// インライン文字列 <is> の文字の部品
export function inlineStringNodes(xml, cell) {
  if (!cell.isEl || cell.isEl.selfClosing) return [];
  return findTextNodes(xml, cell.isEl.contentStart, cell.isEl.contentEnd, 't', 'rPh');
}

// セルの中身を Cell の形にする（入力シート用）
// Cell = { type: 'empty' } | { type: 'text', text } | { type: 'number', number } | { type: 'date', date }
export function cellValue(xml, cell, sstTexts, isDateStyle, date1904) {
  if (cell.t === 's') {
    const text = cell.v === null ? '' : (sstTexts[Number(cell.v)] || '');
    return text === '' ? { type: 'empty' } : { type: 'text', text };
  }
  if (cell.t === 'inlineStr') {
    const text = inlineStringNodes(xml, cell).map((n) => n.text).join('');
    return text === '' ? { type: 'empty' } : { type: 'text', text };
  }
  if (cell.v === null || cell.v === '') return { type: 'empty' };
  if (cell.t === 'str' || cell.t === 'e') return { type: 'text', text: cell.v };
  if (cell.t === 'b') return { type: 'text', text: cell.v === '1' ? 'TRUE' : 'FALSE' };
  if (cell.t === 'd') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(cell.v);
    return m ? { type: 'date', date: m[1] } : { type: 'text', text: cell.v };
  }
  const n = Number(cell.v);
  if (!isFinite(n)) return { type: 'text', text: cell.v };
  if (isDateStyle(cell.s)) {
    const iso = serialToIso(n, date1904);
    if (iso) return { type: 'date', date: iso };
  }
  return { type: 'number', number: n };
}
