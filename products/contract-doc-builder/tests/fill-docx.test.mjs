// Word への差し込み（fillTemplate）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';
import { ONE, TWO } from './helpers/fixtures.mjs';
import { need } from './helpers/core.mjs';
import { readInput } from './helpers/scenario.mjs';
import { unzipAll, bytesEqual, docxParagraphs, partText } from './helpers/inspect.mjs';
import { checkXml } from './helpers/xml-check.mjs';

async function fill(tplBytes, v = ONE) {
  const { fillTemplate, buildValues } = need('fillTemplate', 'buildValues', 'readInputSheet');
  return fillTemplate(tplBytes, buildValues(await readInput(v)));
}

test('docx: 途中で分かれた目印も置き換わり、文中の金額は「33,000,000」、日付は「2026年12月10日」', async () => {
  const out = await fill(await F.tplMemo(), TWO);
  const paras = await docxParagraphs(out.bytes);
  const expected = [
    '契約前メモ',
    'お客様: 山田 太郎 様（やまだ たろう）',
    '2人目: 山田 花子（やまだ はなこ）',
    '項目', '内容',
    '商品名', 'ダミープランA',
    '契約日', '2026年12月10日',
    '契約金額（税込）', '33,000,000円',
    '契約金額（税抜）', '30,000,000円',
    '建築地', '架空県試験市サンプル町4-5 123番4',
    '担当者', '試験 一郎',
    '消費税込みの金額は 33,000,000円 です。',
    '上記の内容を確認しました。',
  ];
  assert.deepEqual(paras, expected);
});

test('docx(1人): 2人目の欄は空欄になり、エラーにならない', async () => {
  const out = await fill(await F.tplMemo(), ONE);
  const paras = await docxParagraphs(out.bytes);
  assert.ok(paras.includes('2人目: （）'), paras.join('\n'));
  assert.deepEqual(out.leftovers, []);
});

test('docx: 置き換えた文字は目印の始まりの <w:t> に入り（その書式＝太字）、xml:space="preserve" が付く', async () => {
  const out = await fill(await F.tplMemo());
  const doc = await partText(out.bytes, 'word/document.xml');
  const run = /<w:r>(?:(?!<\/w:r>)[\s\S])*山田 太郎(?:(?!<\/w:r>)[\s\S])*<\/w:r>/.exec(doc)?.[0];
  assert.ok(run, '山田 太郎 の run');
  assert.match(run, /<w:b\/>/, '最初の文字の書式（太字）');
  assert.match(run, /<w:t xml:space="preserve">/);
  assert.deepEqual(checkXml(doc), []);
});

test('docx: word/document.xml 以外のパートは1バイトも変わらない（ヘッダーは置き換えない）', async () => {
  for (const build of [F.tplMemo, F.tplHeaderDocx]) {
    const tpl = await build();
    const before = await unzipAll(tpl);
    const after = await unzipAll((await fill(tpl)).bytes);
    assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
    for (const [name, b] of before) {
      if (name === 'word/document.xml') continue;
      assert.ok(bytesEqual(after.get(name), b), `${name} が変わった`);
    }
  }
});

test('docx: 表の罫線・太字の書式は残る', async () => {
  const tpl = await F.tplMemo();
  const before = await partText(tpl, 'word/document.xml');
  const after = await partText((await fill(tpl)).bytes, 'word/document.xml');
  const count = (s, re) => (s.match(re) ?? []).length;
  assert.equal(count(after, /<w:tblBorders>/g), count(before, /<w:tblBorders>/g));
  assert.equal(count(after, /<w:tr>/g), count(before, /<w:tr>/g));
  assert.equal(count(after, /<w:b\/>/g), count(before, /<w:b\/>/g));
  assert.equal(count(after, /<w:p>|<w:p /g), count(before, /<w:p>|<w:p /g));
});

test('docx: < & " を含む値も壊れない', async () => {
  const out = await fill(await F.tplMemo(), { ...ONE, '商品名': 'A&B <"プラン">' });
  const doc = await partText(out.bytes, 'word/document.xml');
  assert.deepEqual(checkXml(doc), []);
  assert.ok((await docxParagraphs(out.bytes)).includes('A&B <"プラン">'));
});

test('docx: fillTemplate は渡された bytes を変えない', async () => {
  const tpl = await F.tplMemo();
  const copy = new Uint8Array(tpl);
  await fill(tpl);
  assert.ok(bytesEqual(tpl, copy));
});
