// 保存ファイル名、ZIPの名前、ファイル名に使えない文字。
import { isoToCompact } from './values.js';

export const BAD_FILENAME_CHARS = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];

// 文字の中の使えない文字（重なりなし、出てきた順）
export function findBadFilenameChars(s) {
  const out = [];
  for (const ch of String(s == null ? '' : s)) {
    if (BAD_FILENAME_CHARS.includes(ch) && !out.includes(ch)) out.push(ch);
  }
  return out;
}

// 「<書類名> <お客様名1>様 <YYYYMMDD> v1.<拡張子>」
export function makeOutputName(title, customer1, yyyymmdd, ext) {
  return `${title} ${customer1}様 ${yyyymmdd} v1.${ext}`;
}

// 「契約書類 <お客様名1>様 <YYYYMMDD>.zip」
export function makeZipName(customer1, yyyymmdd) {
  return `契約書類 ${customer1}様 ${yyyymmdd}.zip`;
}

// 'YYYY-MM-DD' → 'YYYYMMDD'（null はそのまま）
export function dateForFileName(iso) {
  return iso ? isoToCompact(iso) : null;
}

// Windows のファイル名は大文字小文字を区別しないので、比べるときはこれでそろえる
export function fileNameKey(name) {
  return String(name).normalize('NFC').toLowerCase();
}
