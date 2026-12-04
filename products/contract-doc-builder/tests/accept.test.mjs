// 金額と日付の受け付け方（仕様5、完成の条件「金額が数値セル・…は受け付けられ、…は止まる」）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ONE, inputSheet } from './helpers/fixtures.mjs';
import { prepare, byCode, problemText } from './helpers/scenario.mjs';
import { need } from './helpers/core.mjs';

const MONEY = '契約金額 税込';
const DATE = '契約日';

const moneyCases = [
  // [説明, 入力シートの値, 受け付けるか, 受け付けたときの数]
  ['数値セル', { n: 33000000 }, true, 33000000],
  ['「33,000,000」の文字', '33,000,000', true, 33000000],
  ['カンマなしの文字', '33000000', true, 33000000],
  ['全角数字', '３３，０００，０００', true, 33000000],
  ['「3000万円」', '3000万円', false],
  ['「¥30,000,000」', '¥30,000,000', false],
  ['「30,000,000円」', '30,000,000円', false],
  ['「-100」の文字', '-100', false],
  ['「100.5」の文字', '100.5', false],
  ['マイナスの数値セル', { n: -100 }, false],
  ['小数の数値セル', { n: 100.5 }, false],
];

for (const [label, value, ok, number] of moneyCases) {
  test(`金額: ${label} は${ok ? '受け付ける' : '作成前に項目名つきで止まる'}`, async () => {
    const { validation } = await prepare({ values: { ...ONE, [MONEY]: value } });
    const bad = byCode(validation.problems, 'money-format');
    if (ok) {
      assert.deepEqual(bad, [], JSON.stringify(bad));
      assert.equal(validation.canCreate, true);
      assert.equal(validation.values[MONEY].kind, 'money');
      assert.equal(validation.values[MONEY].number, number);
      assert.equal(validation.values[MONEY].text, '33,000,000');
      assert.equal(validation.summary.totalWithTax, number);
    } else {
      assert.equal(bad.length, 1, JSON.stringify(validation.problems));
      assert.ok(problemText(bad[0]).includes(MONEY), '項目名が出る');
      if (typeof value === 'string') assert.ok(problemText(bad[0]).includes(value), '入っていた値が出る');
      assert.ok(bad[0].next, '次にすることが出る');
      assert.equal(validation.canCreate, false);
    }
  });
}

const dateCases = [
  ['Excelの日付セル（yyyy/m/d）', { date: '2026-12-10' }, true],
  ['Excelの日付セル（組み込み 14）', { date: '2026-12-10', s: 'dateBuiltin' }, true],
  ['「2026-12-10」の文字', '2026-12-10', true],
  ['「2026/12/10」の文字', '2026/12/10', true],
  ['「12月10日」', '12月10日', false],
  ['「2026年12月10日」の文字', '2026年12月10日', false],
  ['ない日付「2026-02-30」', '2026-02-30', false],
  ['日付の表示形式でない数値セル', { n: 46366, s: 'money' }, false],
];

for (const [label, value, ok] of dateCases) {
  test(`日付: ${label} は${ok ? '受け付ける' : '作成前に項目名つきで止まる'}`, async () => {
    const { validation } = await prepare({ values: { ...ONE, [DATE]: value } });
    const bad = byCode(validation.problems, 'date-format');
    if (ok) {
      assert.deepEqual(bad, [], JSON.stringify(bad));
      assert.equal(validation.canCreate, true);
      assert.equal(validation.values[DATE].date, '2026-12-10');
      assert.equal(validation.summary.contractDate, '2026-12-10');
      assert.equal(validation.dateForName, '20261210');
    } else {
      assert.equal(bad.length, 1, JSON.stringify(validation.problems));
      assert.ok(problemText(bad[0]).includes(DATE), '項目名が出る');
      if (typeof value === 'string') assert.ok(problemText(bad[0]).includes(value), '入っていた値が出る');
      assert.equal(validation.canCreate, false);
    }
  });
}

test('必須でない金額・日付が空なら止めない（空として受け付ける）', async () => {
  const { validation } = await prepare({ values: { ...ONE, '申込金': undefined } });
  assert.deepEqual(byCode(validation.problems, 'money-format'), []);
  assert.equal(validation.values['申込金'].kind, 'empty');
  assert.equal(validation.values['変更契約日'].kind, 'empty');
  assert.equal(validation.canCreate, true);
});

test('受け付け方: sample-data と同じ入力シートを readInputSheet で読んでも同じ結果（ファイル名つき）', async () => {
  const { readInputSheet, validate } = need('readInputSheet', 'validate', 'scanTemplate');
  const input = await readInputSheet(await inputSheet({ ...ONE, [MONEY]: '¥30,000,000' }), '止まる_金額_円記号.xlsx');
  const v = validate(input, [], {});
  assert.ok(byCode(v.problems, 'money-format').length === 1);
});
