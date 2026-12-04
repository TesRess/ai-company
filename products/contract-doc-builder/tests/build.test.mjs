// まとめたHTML（npm run build の結果）: 外部から読み込まない・通信しない・ライセンス表記
// 先に npm run build を実行しておくこと。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTMLS = ['contract-doc-builder.html', 'day1/day1-check.html'];
const FORBIDDEN = ['src="http', "src='http", 'href="http', "href='http", 'fetch(', 'import(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', '@import'];

async function load(rel) {
  try {
    return await readFile(join(ROOT, rel), 'utf8');
  } catch {
    assert.fail(`${rel} がありません（まだ動かせない: npm run build を先に実行してください）`);
  }
}

for (const rel of HTMLS) {
  test(`${rel}: 外部の読み込み・通信がない`, async () => {
    const html = await load(rel);
    for (const s of FORBIDDEN) assert.ok(!html.includes(s), `${rel} に「${s}」がある`);
    assert.ok(!/<script[^>]+\bsrc=/i.test(html), '<script src> で読み込んでいる');
    assert.ok(!/<link[^>]+\bhref=/i.test(html), '<link href> で読み込んでいる');
  });

  test(`${rel}: JSZip が中に入っていて、ライセンスの注記が残っている`, async () => {
    const html = await load(rel);
    assert.ok(html.includes('<!-- JSZip v3.10.1 (MIT License) https://stuk.github.io/jszip/ -->'), 'HTML 先頭近くの注記');
    assert.ok(html.includes('JSZip v3.10.1 - A JavaScript class for generating and reading zip files'), 'jszip.min.js 先頭の注記');
    assert.ok(!/^\s*(import|export)\s/m.test(html.replace(/<script[^>]*>[\s\S]*?jszip[\s\S]*?<\/script>/i, '')), 'import / export の行が残っている');
  });
}

test('contract-doc-builder.html: 画面の最下部に「使用している部品: JSZip（MIT License）」', async () => {
  const html = await load('contract-doc-builder.html');
  assert.ok(html.includes('使用している部品: JSZip（MIT License）'));
});

test('contract-doc-builder.html: 作成後の決まった文がある', async () => {
  const html = await load('contract-doc-builder.html');
  assert.ok(html.includes('出力した書類は、開いて内容を確かめてから使ってください'));
  assert.ok(html.includes('ダウンロードフォルダで展開してください'));
});
