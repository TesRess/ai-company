// fillTemplate / findLeftovers（xlsx・docx を中身から見分ける）
import { loadZip, zipText, zipToBytes, xmlUnescape } from './xlsx-read.js';
import { leftoverTexts } from './markers.js';
import { fillXlsx } from './fill-xlsx.js';
import { fillDocx } from './fill-docx.js';

// 'xlsx' | 'docx' | null
export async function detectOfficeKind(zip) {
  const rels = await zipText(zip, '_rels/.rels');
  if (rels) {
    const m = /<Relationship\b[^>]*\/officeDocument["'][^>]*>/.exec(rels);
    if (m) {
      const t = /Target\s*=\s*["']([^"']+)["']/.exec(m[0]);
      const target = t ? t[1] : '';
      if (/workbook\.xml$/i.test(target) || /^\/?xl\//i.test(target)) return 'xlsx';
      if (/document\.xml$/i.test(target) || /^\/?word\//i.test(target)) return 'docx';
    }
  }
  if (zip.file('xl/workbook.xml')) return 'xlsx';
  if (zip.file('word/document.xml')) return 'docx';
  return null;
}

// 区切りにする要素（段落・セル・共有文字列など）。それ以外のタグは消してつなぐ。
const LEFTOVER_BREAK_TAGS = new Set(['p', 'si', 'is', 'c', 'v', 'f', 'tc', 'tr', 'row', 'comment', 'text',
  'oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter', 'definedName',
  'txbxContent', 'br', 'cr', 'body', 'sheetData']);

// XML のコメント（HTMLの中で壊れないよう、'<!' と '--' を分けて書く）
const LEFTOVER_COMMENT_RE = new RegExp('<!' + '--[\\s\\S]*?--' + '>', 'g');

function leftoverSegments(xml) {
  const stripped = xml
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(LEFTOVER_COMMENT_RE, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, inner) => inner.replace(/&/g, '&amp;').replace(/</g, '&lt;'))
    .replace(/<\/?(?:[\w.-]+:)?([\w.-]+)(?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/g,
      (m, local) => (LEFTOVER_BREAK_TAGS.has(local) ? '\n' : ''));
  return xmlUnescape(stripped).split('\n');
}

async function leftoversInZip(zip) {
  const out = [];
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir && /\.(xml|vml)$/i.test(n));
  for (const name of names) {
    const xml = await zip.file(name).async('string');
    if (xml.indexOf('{{') === -1 && xml.indexOf('}}') === -1 && xml.indexOf('｛｛') === -1 && xml.indexOf('｝｝') === -1) continue;
    for (const seg of leftoverSegments(xml)) {
      for (const t of leftoverTexts(seg)) {
        if (!out.includes(t)) out.push(t);
      }
    }
  }
  return out;
}

// 作った書類に残った目印の文字（ヘッダー・図形を含むすべての XML を調べる）
// 例: ['{{担当者名}}', '{{お客様名1', '｛｛住所｝｝']
export async function findLeftovers(bytes) {
  return leftoversInZip(await loadZip(bytes));
}

// 目印を values の値に置き換えた新しい bytes を返す。渡された bytes は変えない。
export async function fillTemplate(bytes, values) {
  const zip = await loadZip(bytes);
  const kind = await detectOfficeKind(zip);
  if (kind === 'xlsx') await fillXlsx(zip, values);
  else if (kind === 'docx') await fillDocx(zip, values);
  else throw new Error('xlsx / docx ではありません');
  const out = await zipToBytes(zip);
  const leftovers = await leftoversInZip(zip);
  return { bytes: out, leftovers };
}
