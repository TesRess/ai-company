// 項目の種類の判定、値の受け付け、表示の形。
// 種類は項目名で決める: 日付 = 最後が「日」 / 金額 = 「金」を含む、または「消費税」 / それ以外は文字。

// 項目名・目印の名前をそろえる（前後の空白を取り、全角の空白は半角に直す）
export function normalizeItemName(s) {
  return String(s == null ? '' : s).replace(/　/g, ' ').trim();
}

export function itemKind(name) {
  const n = normalizeItemName(name);
  if (n.endsWith('日')) return 'date';
  if (n.includes('金') || n.includes('消費税')) return 'money';
  return 'text';
}

// 33000000 → '33,000,000'
export function formatMoney(n) {
  const s = String(Math.trunc(Number(n)));
  const neg = s.startsWith('-');
  const digits = neg ? s.slice(1) : s;
  const withCommas = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + withCommas;
}

// '2026-12-10' → '2026年12月10日'（月日は0で埋めない）
export function formatDateJa(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

// '2026-12-10' → '20261210'
export function isoToCompact(iso) {
  return String(iso || '').replace(/-/g, '');
}

function valuesPad2(n) {
  return (n < 10 ? '0' : '') + n;
}

// 年月日が実在すれば 'YYYY-MM-DD'、なければ null
export function makeIsoDate(y, m, d) {
  if (!(y >= 1900 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${valuesPad2(m)}-${valuesPad2(d)}`;
}

const VALUES_MS_PER_DAY = 86400000;
const VALUES_EPOCH_1900 = Date.UTC(1899, 11, 30); // 1900年3月1日以降はこの起点で合う（Excelの1900年2月29日の件）
const VALUES_EPOCH_1904 = Date.UTC(1904, 0, 1);

// Excelのシリアル値 → 'YYYY-MM-DD'（時刻は切り捨て）。範囲外は null
export function serialToIso(serial, date1904) {
  if (typeof serial !== 'number' || !isFinite(serial)) return null;
  const days = Math.floor(serial);
  if (date1904 ? days < 0 : days < 61) return null; // 1900年3月1日より前は扱わない
  const t = new Date((date1904 ? VALUES_EPOCH_1904 : VALUES_EPOCH_1900) + days * VALUES_MS_PER_DAY);
  return makeIsoDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// 'YYYY-MM-DD' → Excelのシリアル値
export function isoToSerial(iso, date1904) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((t - (date1904 ? VALUES_EPOCH_1904 : VALUES_EPOCH_1900)) / VALUES_MS_PER_DAY);
}

// 全角の数字・カンマ・スラッシュ・ハイフンを半角に
function valuesToHalfWidth(s) {
  return String(s)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，、]/g, ',')
    .replace(/／/g, '/')
    .replace(/[－ー−]/g, '-');
}

function valuesTrimAll(s) {
  return String(s).replace(/^[\s　]+|[\s　]+$/g, '');
}

function valuesNumberText(n) {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

// セルの元の値を画面に出すための文字
export function cellToRawText(cell) {
  if (!cell || cell.type === 'empty') return '';
  if (cell.type === 'text') return cell.text;
  if (cell.type === 'number') return valuesNumberText(cell.number);
  if (cell.type === 'date') return cell.date;
  return '';
}

function valuesIsEmptyCell(cell) {
  return !cell || cell.type === 'empty' || (cell.type === 'text' && valuesTrimAll(cell.text) === '');
}

// 値を受け付ける。
// 戻り値: { ok: true, value: Value } または { ok: false, code: 'money-format'|'date-format', rawText }
// Value = { kind: 'text'|'money'|'date'|'empty', text, number?, date? }
export function acceptValue(name, cell) {
  const kind = itemKind(name);
  if (valuesIsEmptyCell(cell)) return { ok: true, value: { kind: 'empty', text: '' } };
  const rawText = cellToRawText(cell);

  if (kind === 'money') {
    let n = null;
    if (cell.type === 'number') {
      if (Number.isInteger(cell.number) && cell.number >= 0 && cell.number <= Number.MAX_SAFE_INTEGER) n = cell.number;
    } else if (cell.type === 'text') {
      const s = valuesTrimAll(valuesToHalfWidth(cell.text));
      if (/^\d+$/.test(s) || /^\d{1,3}(,\d{3})+$/.test(s)) {
        const v = Number(s.replace(/,/g, ''));
        if (Number.isSafeInteger(v)) n = v;
      }
    }
    if (n === null) return { ok: false, code: 'money-format', rawText };
    return { ok: true, value: { kind: 'money', text: formatMoney(n), number: n } };
  }

  if (kind === 'date') {
    let iso = null;
    if (cell.type === 'date') {
      iso = cell.date;
    } else if (cell.type === 'text') {
      const s = valuesTrimAll(valuesToHalfWidth(cell.text));
      const m = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(s);
      if (m) iso = makeIsoDate(Number(m[1]), Number(m[3]), Number(m[4]));
    }
    if (!iso) return { ok: false, code: 'date-format', rawText };
    return { ok: true, value: { kind: 'date', text: formatDateJa(iso), date: iso } };
  }

  // 文字
  let text;
  if (cell.type === 'text') text = valuesTrimAll(cell.text);
  else if (cell.type === 'number') text = valuesNumberText(cell.number);
  else if (cell.type === 'date') text = formatDateJa(cell.date);
  else text = '';
  return { ok: true, value: { kind: 'text', text } };
}
