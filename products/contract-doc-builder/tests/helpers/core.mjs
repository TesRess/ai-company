// src/core の関数を集めて使う（qa）。
// どの関数がどのファイルにあっても見つかるように、決まったファイルを全部読んで1つにまとめる
// （build と同じで、いちばん外側の名前は重ならない約束）。
// まだ無いファイルは飛ばし、テストの中で need() を呼んだときに「まだ動かせない」で失敗させる。
import './setup.mjs';

const FILES = [
  'messages', 'values', 'markers', 'naming', 'xlsx-read', 'input-sheet', 'templates',
  'validate', 'fill-xlsx', 'fill-docx', 'fill', 'create',
];

export const core = {};
export const loadErrors = {};
for (const f of FILES) {
  try {
    Object.assign(core, await import(new URL(`../../src/core/${f}.js`, import.meta.url)));
  } catch (e) {
    loadErrors[f] = e;
  }
}

/** 使う関数がそろっているか。そろっていなければ理由つきで失敗する */
export function need(...names) {
  const missing = names.filter((n) => typeof core[n] !== 'function');
  if (missing.length) {
    const broken = Object.entries(loadErrors)
      .filter(([, e]) => e.code !== 'ERR_MODULE_NOT_FOUND')
      .map(([f, e]) => `${f}.js: ${e.message}`);
    throw new Error(
      `まだ動かせない: src/core に ${missing.join(', ')} がありません` + (broken.length ? `（読み込みで失敗: ${broken.join(' / ')}）` : ''),
    );
  }
  return core;
}
