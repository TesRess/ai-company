// 作成後の確認（findLeftovers）: 図形・ヘッダーの中の目印、閉じ忘れ、全角が残っていれば見つける
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';
import { ONE } from './helpers/fixtures.mjs';
import { need } from './helpers/core.mjs';
import { readInput } from './helpers/scenario.mjs';

async function fill(tplBytes) {
  const { fillTemplate, buildValues } = need('fillTemplate', 'buildValues', 'readInputSheet');
  return fillTemplate(tplBytes, buildValues(await readInput(ONE)));
}

test('findLeftovers: 図形（テキストボックス）の中だけにある目印は置き換わらず、残りとして見つかる', async () => {
  const { findLeftovers } = need('findLeftovers');
  const out = await fill(await F.tplShape());
  assert.deepEqual(out.leftovers, ['{{担当者名}}']);
  assert.deepEqual(await findLeftovers(out.bytes), ['{{担当者名}}']);
});

test('findLeftovers: Wordのヘッダーの中だけにある目印も残りとして見つかる', async () => {
  const out = await fill(await F.tplHeaderDocx());
  assert.ok(out.leftovers.includes('{{担当者名}}'), JSON.stringify(out.leftovers));
  assert.ok(!out.leftovers.some((l) => l.includes('お客様名1')), '本文の目印は置き換わっている');
});

test('findLeftovers: 閉じ忘れ・全角の目印が残っていれば見つける', async () => {
  const { findLeftovers } = need('findLeftovers');
  const u = await findLeftovers(await F.tplUnclosedDocx());
  assert.ok(u.some((l) => l.startsWith('{{お客様名1')), JSON.stringify(u));
  const w = await findLeftovers(await F.tplFullwidthXlsx());
  assert.ok(w.some((l) => l.includes('｛｛住所')), JSON.stringify(w));
});

test('findLeftovers: 置き換え済みの3枚には何も残らない', async () => {
  const { findLeftovers } = need('findLeftovers');
  for (const build of [F.tplShodakusho, F.tplShiharai, F.tplMemo]) {
    const out = await fill(await build());
    assert.deepEqual(await findLeftovers(out.bytes), []);
  }
});
