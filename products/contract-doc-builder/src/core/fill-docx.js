// Word（.docx）への差し込み。word/document.xml の段落ごとに <w:t> の文字をつないで目印を探す。
// 図形・テキストボックス（w:txbxContent）・ヘッダー・フッターは置き換えない（仕様のとおり）。
import { zipText, zipPut, getAttr, xmlUnescape, replaceAcrossTextNodes, applyEdits } from './xlsx-read.js';

const DOCX_TAG_RE = /<(\/?)([A-Za-z_][\w.-]*(?::[\w.-]+)?)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;

// 本文の段落（テキストボックスの中は除く）。戻り値: [{ nodes: [{ openStart, openEnd, contentStart, contentEnd, openTag, text }] }]
export function docxParagraphs(xml) {
  const paragraphs = [];
  const stack = [];
  let skipDepth = 0; // w:txbxContent と mc:Fallback の中
  const re = new RegExp(DOCX_TAG_RE.source, 'g');
  let m;
  while ((m = re.exec(xml)) !== null) {
    const closing = m[1] === '/';
    const name = m[2];
    const selfClosing = m[4] === '/';
    if (name === 'w:txbxContent' || name === 'mc:Fallback') {
      if (selfClosing) continue;
      skipDepth += closing ? -1 : 1;
      continue;
    }
    if (skipDepth > 0) continue;
    if (name === 'w:p') {
      if (selfClosing) continue;
      if (!closing) {
        stack.push({ nodes: [] });
      } else if (stack.length) {
        paragraphs.push(stack.pop());
      }
      continue;
    }
    if (name === 'w:t' && !closing && !selfClosing) {
      const contentStart = m.index + m[0].length;
      const closeAt = xml.indexOf('</w:t>', contentStart);
      if (closeAt === -1) break;
      if (stack.length) {
        stack[stack.length - 1].nodes.push({
          openStart: m.index, openEnd: contentStart, contentStart, contentEnd: closeAt,
          openTag: m[0], text: xmlUnescape(xml.slice(contentStart, closeAt)),
        });
      }
      re.lastIndex = closeAt + 6;
    }
  }
  return paragraphs;
}

export async function docxMainPath(zip) {
  const rels = await zipText(zip, '_rels/.rels');
  if (rels) {
    const re = /<Relationship\b[^>]*>/g;
    let m;
    while ((m = re.exec(rels)) !== null) {
      if (/\/officeDocument"/.test(m[0]) || /\/officeDocument'/.test(m[0])) {
        const target = getAttr(m[0], 'Target') || '';
        return target.replace(/^\//, '');
      }
    }
  }
  return 'word/document.xml';
}

// 目印を探すための、段落ごとの文字
export async function docxSegments(zip) {
  const path = await docxMainPath(zip);
  const xml = await zipText(zip, path);
  if (xml === null) throw new Error('docx ではありません');
  return docxParagraphs(xml).map((p) => p.nodes.map((n) => n.text).join(''));
}

// zip（JSZip）の document.xml を書き換える。ほかの部品は触らない。
export async function fillDocx(zip, values) {
  const path = await docxMainPath(zip);
  const xml = await zipText(zip, path);
  if (xml === null) throw new Error('docx ではありません');
  const edits = [];
  for (const p of docxParagraphs(xml)) {
    for (const e of replaceAcrossTextNodes(p.nodes, values)) edits.push(e);
  }
  if (edits.length) zipPut(zip, path, applyEdits(xml, edits));
}
