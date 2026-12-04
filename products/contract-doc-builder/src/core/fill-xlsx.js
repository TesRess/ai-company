// Excel（.xlsx）への差し込み。
// 置き換えるのは sharedStrings の文字、ワークシートのインライン文字列、セル全体が目印のセルの <c> だけ。
// workbook.xml には開いたときの再計算（fullCalcOnLoad="1"）を付ける。ほかの部品は1バイトも変えない。
import { zipText, zipPut, readXlsxLayout, parseSharedStringItems, parseSheetCells, inlineStringNodes, findElements, getAttr, setAttr, removeAttr, replaceAcrossTextNodes, applyEdits } from './xlsx-read.js';
import { findMarkers } from './markers.js';
import { isoToSerial } from './values.js';

// セル全体が1つの目印なら、その項目名（前後の空白は無視）。そうでなければ null
export function wholeCellMarker(text) {
  const t = String(text).replace(/^[\s　]+|[\s　]+$/g, '');
  const { found, bad } = findMarkers(t);
  if (found.length === 1 && bad.length === 0 && found[0].start === 0 && found[0].end === t.length) return found[0].name;
  return null;
}

// 目印を探すための、セルごとの文字（シートの順、セルの順）
export async function xlsxSegments(zip) {
  const layout = await readXlsxLayout(zip);
  const sst = parseSharedStringItems(layout.sstPath ? await zipText(zip, layout.sstPath) : null);
  const out = [];
  for (const sheet of layout.sheets) {
    const xml = await zipText(zip, sheet.path);
    if (xml === null) continue;
    for (const c of parseSheetCells(xml)) {
      if (c.t === 's' && c.v !== null) {
        const item = sst[Number(c.v)];
        if (item) out.push(item.text);
      } else if (c.t === 'inlineStr') {
        out.push(inlineStringNodes(xml, c).map((n) => n.text).join(''));
      }
    }
  }
  return out;
}

function xlsxPrefixOf(openTag) {
  const m = /^<([^\s/>]+)/.exec(openTag);
  const q = m ? m[1] : 'c';
  return q.includes(':') ? q.slice(0, q.indexOf(':') + 1) : '';
}

// セル全体が目印のセルを、数値・日付・空のセルに書き換えた文字（書式 s とほかの属性はそのまま）
function xlsxRewriteCell(cell, value, date1904) {
  const prefix = xlsxPrefixOf(cell.openTag);
  let tag = removeAttr(cell.openTag, 't');
  if (value.kind === 'empty') return tag.replace(/\s*\/?>$/, '/>');
  const num = value.kind === 'date' ? isoToSerial(value.date, date1904) : value.number;
  tag = tag.replace(/\s*\/?>$/, '>');
  return `${tag}<${prefix}v>${num}</${prefix}v></${prefix}c>`;
}

function xlsxSetFullCalcOnLoad(xml) {
  const el = findElements(xml, 'calcPr')[0];
  if (el) {
    if (getAttr(el.openTag, 'fullCalcOnLoad') === '1') return xml;
    return xml.slice(0, el.start) + setAttr(el.openTag, 'fullCalcOnLoad', '1') + xml.slice(el.openEnd);
  }
  const root = /<((?:[\w.-]+:)?)workbook[\s>]/.exec(xml);
  const prefix = root ? root[1] : '';
  const after = ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes',
    'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst'];
  let at = -1;
  for (const name of after) {
    const e = findElements(xml, name)[0];
    if (e && (at === -1 || e.start < at)) at = e.start;
  }
  if (at === -1) at = xml.lastIndexOf(`</${prefix}workbook>`);
  if (at === -1) return xml;
  return xml.slice(0, at) + `<${prefix}calcPr fullCalcOnLoad="1"/>` + xml.slice(at);
}

const XLSX_CELL_KINDS = new Set(['money', 'date', 'empty']);

function xlsxHas(values, name) {
  return name !== null && Object.prototype.hasOwnProperty.call(values, name);
}

// zip（JSZip）の中を書き換える。values = Values（{ 項目名: { kind, text, number?, date? } }）
export async function fillXlsx(zip, values) {
  const layout = await readXlsxLayout(zip);
  const sstXml = layout.sstPath ? await zipText(zip, layout.sstPath) : null;
  const sst = parseSharedStringItems(sstXml);
  let converted = 0;

  // ワークシート
  for (const sheet of layout.sheets) {
    const xml = await zipText(zip, sheet.path);
    if (xml === null) continue;
    const edits = [];
    for (const c of parseSheetCells(xml)) {
      if (c.hasFormula) continue;
      if (c.t === 's' && c.v !== null) {
        const item = sst[Number(c.v)];
        if (!item) continue;
        const name = wholeCellMarker(item.text);
        if (xlsxHas(values, name) && XLSX_CELL_KINDS.has(values[name].kind)) {
          edits.push({ start: c.start, end: c.end, text: xlsxRewriteCell(c, values[name], layout.date1904) });
          converted++;
        }
      } else if (c.t === 'inlineStr') {
        const nodes = inlineStringNodes(xml, c);
        const name = wholeCellMarker(nodes.map((n) => n.text).join(''));
        if (xlsxHas(values, name) && XLSX_CELL_KINDS.has(values[name].kind)) {
          edits.push({ start: c.start, end: c.end, text: xlsxRewriteCell(c, values[name], layout.date1904) });
        } else {
          for (const e of replaceAcrossTextNodes(nodes, values)) edits.push(e);
        }
      }
    }
    if (edits.length) zipPut(zip, sheet.path, applyEdits(xml, edits));
  }

  // 共有文字列（セル全体の目印で数値にしたものも、文字の形に置き換えておく。残り目印の確認に出ないように）
  if (sstXml !== null) {
    const edits = [];
    for (const item of sst) {
      const e = replaceAcrossTextNodes(item.nodes, values);
      if (!e.length) continue;
      for (const x of e) edits.push(x);
      // 書き換えた文字のふりがな（rPh）は位置が合わなくなるので外す
      for (const rph of findElements(sstXml, 'rPh', item.contentStart, item.contentEnd)) {
        edits.push({ start: rph.start, end: rph.end, text: '' });
      }
    }
    if (edits.length || converted) {
      let out = applyEdits(sstXml, edits);
      if (converted) {
        const root = findElements(out, 'sst')[0];
        const count = root ? getAttr(root.openTag, 'count') : null;
        if (root && count !== null && /^\d+$/.test(count)) {
          const tag = setAttr(root.openTag, 'count', String(Math.max(0, Number(count) - converted)));
          out = out.slice(0, root.start) + tag + out.slice(root.openEnd);
        }
      }
      zipPut(zip, layout.sstPath, out);
    }
  }

  // 開いたときに再計算
  const wb = xlsxSetFullCalcOnLoad(layout.workbookXml);
  if (wb !== layout.workbookXml) zipPut(zip, layout.workbookPath, wb);
}
