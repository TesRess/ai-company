// classifyFiles / scanTemplate
import { loadZip } from './xlsx-read.js';
import { findMarkers } from './markers.js';
import { detectOfficeKind } from './fill.js';
import { xlsxSegments } from './fill-xlsx.js';
import { docxSegments } from './fill-docx.js';

const TEMPLATE_UNSUPPORTED_EXTS = ['xls', 'doc', 'xlsm'];

function templateSplitName(fileName) {
  const i = fileName.lastIndexOf('.');
  if (i <= 0) return { title: fileName, ext: '' };
  return { title: fileName.slice(0, i), ext: fileName.slice(i + 1).toLowerCase() };
}

// フォルダ直下の名前の配列 → { targets: [{ fileName, title, ext }], unsupported: [fileName], ignored: [fileName] }
// ~$ で始まる名前とその他の形式は ignored、.xls / .doc / .xlsm は unsupported
export function classifyFiles(fileNames) {
  const targets = [];
  const unsupported = [];
  const ignored = [];
  for (const fileName of fileNames) {
    const { title, ext } = templateSplitName(fileName);
    if (fileName.startsWith('~$')) ignored.push(fileName);
    else if (ext === 'xlsx' || ext === 'docx') targets.push({ fileName, title, ext });
    else if (TEMPLATE_UNSUPPORTED_EXTS.includes(ext)) unsupported.push(fileName);
    else ignored.push(fileName);
  }
  const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  targets.sort((a, b) => byName(a.fileName, b.fileName));
  unsupported.sort(byName);
  return { targets, unsupported, ignored };
}

// ひな形を読んで、見つかった目印を返す。壊れていて開けないときも throw せず readError に入れる。
// Template = { fileName, title, ext, bytes, markers: string[], badMarkers: [{ text, reason }], readError: string|null }
export async function scanTemplate(bytes, fileName) {
  const { title, ext } = templateSplitName(fileName);
  const template = { fileName, title, ext, bytes, markers: [], badMarkers: [], readError: null };
  try {
    const zip = await loadZip(bytes);
    const kind = await detectOfficeKind(zip);
    if (kind !== ext) throw new Error(`中身が .${ext} ではありません`);
    const segments = kind === 'xlsx' ? await xlsxSegments(zip) : await docxSegments(zip);
    const badKeys = new Set();
    for (const seg of segments) {
      const { found, bad } = findMarkers(seg);
      for (const f of found) {
        if (!template.markers.includes(f.name)) template.markers.push(f.name);
      }
      for (const b of bad) {
        const key = b.reason + '\u0000' + b.text;
        if (!badKeys.has(key)) {
          badKeys.add(key);
          template.badMarkers.push(b);
        }
      }
    }
  } catch (err) {
    template.markers = [];
    template.badMarkers = [];
    template.readError = (err && err.message) || '開けませんでした';
  }
  return template;
}
