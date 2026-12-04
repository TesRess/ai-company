// 入力シート（「項目名｜値｜必須」の3列、最初のワークシート）を読む。
import { loadZip, zipText, readXlsxLayout, parseSharedStringItems, parseDateStyles, parseSheetCells, cellValue } from './xlsx-read.js';
import { normalizeItemName } from './values.js';
import { MSG, ESSENTIAL_ITEMS } from './messages.js';

function inputCellText(cell) {
  if (!cell || cell.type === 'empty') return '';
  if (cell.type === 'text') return cell.text;
  if (cell.type === 'number') return String(cell.number);
  if (cell.type === 'date') return cell.date;
  return '';
}

function inputIsMarked(cell) {
  return inputCellText(cell).replace(/[\s　]/g, '') !== '';
}

// readInputSheet(bytes, fileName) → Promise<InputSheet>
// InputSheet = { ok, fileName, items: [{ name, raw: Cell, required, row }], problems: Problem[] }
// 読めないときも throw せず ok: false と problems を返す。
export async function readInputSheet(bytes, fileName) {
  const unreadable = () => ({ ok: false, fileName, items: [], problems: [MSG.inputUnreadable(fileName)] });
  let grid;
  try {
    const zip = await loadZip(bytes);
    const layout = await readXlsxLayout(zip);
    if (!layout.sheets.length) return unreadable();
    const sheetXml = await zipText(zip, layout.sheets[0].path);
    if (!sheetXml) return unreadable();
    const sstTexts = parseSharedStringItems(layout.sstPath ? await zipText(zip, layout.sstPath) : null).map((x) => x.text);
    const isDateStyle = parseDateStyles(layout.stylesPath ? await zipText(zip, layout.stylesPath) : null);
    grid = new Map(); // row → { 1: Cell, 2: Cell, 3: Cell }
    for (const c of parseSheetCells(sheetXml)) {
      if (c.col > 3) continue;
      if (!grid.has(c.row)) grid.set(c.row, {});
      grid.get(c.row)[c.col] = cellValue(sheetXml, c, sstTexts, isDateStyle, layout.date1904);
    }
  } catch (err) {
    return unreadable();
  }

  const rows = Array.from(grid.keys()).sort((a, b) => a - b);
  const norm = (cell) => normalizeItemName(inputCellText(cell));
  const headerRow = rows.find((r) => {
    const g = grid.get(r);
    return norm(g[1]) === '項目名' && norm(g[2]) === '値' && norm(g[3]) === '必須';
  });
  if (headerRow === undefined) return unreadable();

  const items = [];
  const problems = [];
  const seen = new Map();
  for (const r of rows) {
    if (r <= headerRow) continue;
    const g = grid.get(r);
    const name = norm(g[1]);
    if (!name) continue;
    if (seen.has(name)) {
      seen.get(name).push(r);
      continue;
    }
    seen.set(name, [r]);
    items.push({ name, raw: g[2] || { type: 'empty' }, required: inputIsMarked(g[3]), row: r });
  }
  for (const [name, rs] of seen) {
    if (rs.length > 1) problems.push(MSG.inputDuplicateItem(name, rs));
  }
  for (const name of ESSENTIAL_ITEMS) {
    if (!seen.has(name)) problems.push(MSG.inputMissingRow(name));
  }
  return { ok: true, fileName, items, problems };
}
