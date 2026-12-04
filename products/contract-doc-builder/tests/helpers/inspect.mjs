// 作った .xlsx / .docx の中を見るための部品（qa。テストの確かめ用）。
import JSZip from 'jszip';

export async function openZip(bytes) {
  return JSZip.loadAsync(bytes);
}

/** zip の中のファイル名 → 展開した bytes */
export async function unzipAll(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const out = new Map();
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir) continue;
    out.set(name, await zip.file(name).async('uint8array'));
  }
  return out;
}

export async function partText(bytes, path) {
  const zip = await JSZip.loadAsync(bytes);
  const f = zip.file(path);
  return f ? f.async('string') : null;
}

export function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

/** <t> / <w:t> の中の文字をつないだもの */
export function joinT(xml, tag = 't') {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>|<${tag}(?:\\s[^>]*)?/>`, 'g');
  let s = '';
  let m;
  while ((m = re.exec(xml))) s += decodeXml(m[1] ?? '');
  return s;
}

/** 共有文字列の一覧 */
export function sharedStrings(sstXml) {
  if (!sstXml) return [];
  return [...sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => joinT(m[1]));
}

/** ワークシートの1つのセル → { ref, s, t, v, f, text, xml } か null */
export function cellOf(sheetXml, ref, sst = []) {
  const re = new RegExp(`<c\\s+r="${ref}"(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</c>)`);
  const m = re.exec(sheetXml);
  if (!m) return null;
  const attrs = m[1] ?? '';
  const inner = m[2] ?? '';
  const attr = (n) => (new RegExp(`\\s${n}="([^"]*)"`).exec(attrs) ?? [])[1];
  const v = (/<v>([\s\S]*?)<\/v>/.exec(inner) ?? [])[1];
  const f = (/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(inner) ?? [])[1];
  const t = attr('t');
  let text = null;
  if (t === 's' && v !== undefined) text = sst[Number(v)];
  else if (t === 'inlineStr') text = joinT((/<is>([\s\S]*?)<\/is>/.exec(inner) ?? ['', ''])[1]);
  else if (t === 'str') text = v === undefined ? '' : decodeXml(v);
  return { ref, s: attr('s'), t, v: v === undefined ? undefined : decodeXml(v), f: f === undefined ? undefined : decodeXml(f), text, xml: m[0] };
}

/** xlsx の最初のシートを読みやすくしたもの */
export async function readXlsx(bytes, sheet = 'xl/worksheets/sheet1.xml') {
  const zip = await JSZip.loadAsync(bytes);
  const sheetXml = await zip.file(sheet).async('string');
  const sstFile = zip.file('xl/sharedStrings.xml');
  const sst = sharedStrings(sstFile ? await sstFile.async('string') : '');
  const workbook = await zip.file('xl/workbook.xml').async('string');
  return { zip, sheetXml, sst, workbook, cell: (ref) => cellOf(sheetXml, ref, sst) };
}

/** シートの中の全部の文字（共有文字列・インライン・t="str"） */
export function allCellTexts(x) {
  return [...x.sheetXml.matchAll(/<c\s+r="([A-Z]+\d+)"/g)].map((m) => x.cell(m[1])?.text).filter((t) => t != null);
}

/** docx の本文を段落ごとの文字にしたもの（表の中の段落も順に） */
export async function docxParagraphs(bytes, part = 'word/document.xml') {
  const xml = await partText(bytes, part);
  return [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map((m) => joinT(m[0], 'w:t'));
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const text = (u8) => new TextDecoder().decode(u8);

/** <sheetData> を除いたシートの XML（結合・列幅・印刷設定などが変わっていないかを見る） */
export function sheetOutsideData(sheetXml) {
  return sheetXml.replace(/<sheetData>[\s\S]*<\/sheetData>|<sheetData\/>/, '<sheetData/>');
}

/** 'YYYY-MM-DD' → Excel のシリアル値（1900年基準） */
export function serial(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}
