// 入力シートを読む（readInputSheet）と、値を作る（buildValues）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { need } from './helpers/core.mjs';
import { ONE, TWO, CHANGE, ITEMS, inputSheet } from './helpers/fixtures.mjs';
import { readInput, prepare, allProblems, byCode, problemText } from './helpers/scenario.mjs';

const itemOf = (input, name) => input.items.find((i) => i.name === name);

test('readInputSheet: 1人の入力シート（題の行のあとに見出し）を読める。セルの種類と必須の印', async () => {
  const input = await readInput(ONE, {}, '1人.xlsx');
  assert.equal(input.ok, true);
  assert.equal(input.fileName, '1人.xlsx');
  assert.deepEqual(input.items.map((i) => i.name), ITEMS.map((i) => i.name));
  assert.deepEqual(itemOf(input, 'お客様名1').raw, { type: 'text', text: '山田 太郎' });
  assert.deepEqual(itemOf(input, 'お客様名2').raw, { type: 'empty' });
  assert.deepEqual(itemOf(input, '契約日').raw, { type: 'date', date: '2026-12-10' }); // yyyy/m/d のユーザー定義形式
  assert.deepEqual(itemOf(input, '契約金額 税込').raw, { type: 'number', number: 33000000 });
  assert.deepEqual(itemOf(input, '電話').raw, { type: 'text', text: '000-0000-0000' });
  assert.deepEqual(
    input.items.filter((i) => i.required).map((i) => i.name),
    ['お客様名1', '契約日', '契約金額 税込'],
  );
  assert.equal(itemOf(input, 'お客様名1').row, 5);
});

test('readInputSheet: リッチテキストはつなぎ、数式は保存されている計算結果を読む、日付の文字は文字のまま', async () => {
  const input = await readInput(TWO);
  assert.equal(input.ok, true);
  assert.deepEqual(itemOf(input, '住所').raw, { type: 'text', text: '東京都架空区見本町1-2-3' });
  assert.deepEqual(itemOf(input, '契約金額 税込').raw, { type: 'number', number: 33000000 });
  assert.deepEqual(itemOf(input, '契約日').raw, { type: 'text', text: '2026-12-10' });
  assert.deepEqual(itemOf(input, 'お客様名2').raw, { type: 'text', text: '山田 花子' });
});

test('readInputSheet: 組み込みの日付形式（14）のセルを日付として読む', async () => {
  const input = await readInput(CHANGE);
  assert.deepEqual(itemOf(input, '変更契約日').raw, { type: 'date', date: '2027-03-15' });
});

test('readInputSheet: date1904 のブックでも日付を正しく読む', async () => {
  const input = await readInput(ONE, { date1904: true });
  assert.deepEqual(itemOf(input, '契約日').raw, { type: 'date', date: '2026-12-10' });
});

test('readInputSheet: 入力シートでないもの（壊れた bytes・見出しがない）は throw せず ok:false と input-unreadable', async () => {
  const { readInputSheet } = need('readInputSheet');
  const broken = await readInputSheet(new Uint8Array([1, 2, 3, 4]), '壊れた.xlsx');
  assert.equal(broken.ok, false);
  assert.ok(byCode(broken.problems, 'input-unreadable').length >= 1);
  assert.ok(broken.problems.every((p) => p.message && p.next));
  assert.ok(problemText(broken.problems[0]).includes('壊れた.xlsx'));

  const noHeader = await readInputSheet(await inputSheet(ONE, { noHeader: true }), '入力シートでない.xlsx');
  assert.equal(noHeader.ok, false);
  assert.ok(byCode(noHeader.problems, 'input-unreadable').length >= 1);
});

test('入力シート: 同じ項目名が2行あれば赤い問題（input-duplicate-item）', async () => {
  const { input, validation } = await prepare({
    inputOpts: { extraRows: [{ name: '住所', value: '架空県別の町9-9', required: false }] },
  });
  const dup = byCode(allProblems(input, validation), 'input-duplicate-item');
  assert.ok(dup.length >= 1);
  assert.ok(problemText(dup[0]).includes('住所'));
  assert.equal(validation.canCreate, false);
});

test('入力シート: 「契約日」の行がなければ赤い問題（input-missing-row）', async () => {
  const { input, validation } = await prepare({ inputOpts: { items: ITEMS.filter((i) => i.name !== '契約日') } });
  const miss = byCode(allProblems(input, validation), 'input-missing-row');
  assert.ok(miss.length >= 1);
  assert.ok(problemText(miss[0]).includes('契約日'));
  assert.equal(validation.canCreate, false);
});

test('入力シート: 項目を1行足すと、その項目が読める（書類を増やすときの手順）', async () => {
  const input = await readInput(ONE, { extraRows: [{ name: '引渡予定日', value: '2027/06/30', required: false }] });
  assert.equal(input.ok, true);
  assert.deepEqual(itemOf(input, '引渡予定日').raw, { type: 'text', text: '2027/06/30' });
});

test('buildValues: 文字・金額・日付・空の値の形', async () => {
  const { buildValues } = need('buildValues');
  const v = buildValues(await readInput(ONE));
  assert.deepEqual(v['お客様名1'], { kind: 'text', text: '山田 太郎' });
  assert.equal(v['お客様名2'].kind, 'empty');
  assert.equal(v['お客様名2'].text, '');
  assert.equal(v['契約金額 税抜'].kind, 'money');
  assert.equal(v['契約金額 税抜'].number, 30000000);
  assert.equal(v['契約金額 税抜'].text, '30,000,000');
  assert.equal(v['消費税'].kind, 'money');
  assert.equal(v['契約日'].kind, 'date');
  assert.equal(v['契約日'].date, '2026-12-10');
  assert.equal(v['契約日'].text, '2026年12月10日');
  // 電話・地番は文字のまま（項目名に「金」も「日」もない）
  assert.deepEqual(v['電話'], { kind: 'text', text: '000-0000-0000' });
  assert.deepEqual(v['地番'], { kind: 'text', text: '123番4' });
  // 変更契約用の空の欄は空
  assert.equal(v['変更契約日'].kind, 'empty');
  assert.equal(v['変更前の金額'].kind, 'empty');
});

test('buildValues: 変更契約の値', async () => {
  const { buildValues } = need('buildValues');
  const v = buildValues(await readInput(CHANGE));
  assert.equal(v['変更契約日'].date, '2027-03-15');
  assert.equal(v['変更契約日'].text, '2027年3月15日');
  assert.equal(v['変更前の金額'].number, 33000000);
  assert.equal(v['変更後の金額'].number, 34100000);
  assert.equal(v['変更後の金額'].text, '34,100,000');
});
