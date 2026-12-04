// 目印を探す。1つの「ひとまとまりの文字」（Excelのセル1つ／Wordの段落1つ）ごとに呼ぶ。
// 正しい目印: {{ と }} のあいだ。{{ のあと、次の {{ かまとまりの終わりまでに }} がなければ「閉じていない」。
// ｛｛ ｝｝（全角）があれば「全角」。
import { normalizeItemName } from './values.js';

const MARKER_EXCERPT_MAX = 30;

function markerExcerpt(s) {
  const t = s.replace(/[\r\n\t]+/g, ' ').trim();
  return t.length > MARKER_EXCERPT_MAX ? t.slice(0, MARKER_EXCERPT_MAX) + '…' : t;
}

// 戻り値:
//   found: [{ name, raw, start, end }]   正しい目印（name はそろえた項目名、raw は元の '{{…}}'、end は }} の次の位置）
//   bad:   [{ text, reason: 'unclosed'|'fullwidth' }]
export function findMarkers(text) {
  const s = String(text == null ? '' : text);
  const found = [];
  const bad = [];

  let i = s.indexOf('{{');
  while (i !== -1) {
    const nextOpen = s.indexOf('{{', i + 2);
    const close = s.indexOf('}}', i + 2);
    if (close !== -1 && (nextOpen === -1 || close < nextOpen)) {
      const end = close + 2;
      found.push({ name: normalizeItemName(s.slice(i + 2, close)), raw: s.slice(i, end), start: i, end });
      i = s.indexOf('{{', end);
    } else {
      bad.push({ text: markerExcerpt(s.slice(i, nextOpen === -1 ? s.length : nextOpen)), reason: 'unclosed' });
      i = nextOpen;
    }
  }

  // 全角の ｛｛ … ｝｝
  const covered = [];
  let j = s.indexOf('｛｛');
  while (j !== -1) {
    const fwClose = s.indexOf('｝｝', j + 2);
    const hwClose = s.indexOf('}}', j + 2);
    const nextFw = s.indexOf('｛｛', j + 2);
    const nextHw = s.indexOf('{{', j + 2);
    let limit = s.length;
    if (nextFw !== -1) limit = Math.min(limit, nextFw);
    if (nextHw !== -1) limit = Math.min(limit, nextHw);
    let end;
    const closes = [fwClose, hwClose].filter((c) => c !== -1 && c < limit);
    if (closes.length) end = Math.min(...closes) + 2;
    else end = Math.min(limit, j + MARKER_EXCERPT_MAX);
    bad.push({ text: markerExcerpt(s.slice(j, end)), reason: 'fullwidth' });
    covered.push([j, end]);
    j = s.indexOf('｛｛', j + 2);
  }
  // ｛｛ のない ｝｝（例: {{住所｝｝）
  let k = s.indexOf('｝｝');
  while (k !== -1) {
    const inCovered = covered.some(([a, b]) => k >= a && k < b);
    if (!inCovered) {
      const before = s.slice(0, k);
      const open = Math.max(before.lastIndexOf('{{'), before.lastIndexOf('｛｛'));
      const startAt = open !== -1 && k - open <= MARKER_EXCERPT_MAX ? open : Math.max(0, k - 10);
      bad.push({ text: markerExcerpt(s.slice(startAt, k + 2)), reason: 'fullwidth' });
    }
    k = s.indexOf('｝｝', k + 2);
  }

  return { found, bad };
}

// 残っている目印の文字（作成後の確認用）: '{{担当者名}}' / '{{お客様名1' / '｛｛住所｝｝'
export function leftoverTexts(text) {
  const { found, bad } = findMarkers(text);
  return found.map((f) => f.raw).concat(bad.map((b) => b.text));
}

// 置き換え: 文字の中の、values にある目印を values[name].text に置き換えた文字を返す
export function replaceMarkersInText(text, values) {
  const { found } = findMarkers(text);
  let out = '';
  let pos = 0;
  for (const f of found) {
    if (!Object.prototype.hasOwnProperty.call(values, f.name)) continue;
    out += text.slice(pos, f.start) + values[f.name].text;
    pos = f.end;
  }
  return out + text.slice(pos);
}
