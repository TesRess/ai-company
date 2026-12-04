// 作成前の確認（validate）: 要点・保存ファイル名・目印の一覧・赤と黄色の問題・チェック欄
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';
import { ONE, TWO, CHANGE } from './helpers/fixtures.mjs';
import { prepare, MAIN_TEMPLATES, NAMES_20261210, byCode, problemText, allProblems } from './helpers/scenario.mjs';
import { need } from './helpers/core.mjs';

const plus = (...extra) => [...MAIN_TEMPLATES, ...extra];
const everyHasText = (list) => list.every((p) => typeof p.message === 'string' && p.message && typeof p.next === 'string' && p.next);

test('validate(1人): 作成できる。要点・保存ファイル名・書類ごとの目印・チェックは全部オン', async () => {
  const { validation: v } = await prepare({ values: ONE });
  assert.deepEqual(v.problems, []);
  assert.equal(v.canCreate, true);
  assert.equal(v.checkedCount, 3);
  assert.deepEqual(v.summary, { customers: ['山田 太郎'], contractDate: '2026-12-10', changeDate: null, totalWithTax: 33000000 });
  assert.equal(v.dateForName, '20261210');
  assert.deepEqual(v.docs.map((d) => d.outputName).sort(), [...NAMES_20261210].sort());
  assert.ok(v.docs.every((d) => d.checked));
  const memo = v.docs.find((d) => d.fileName === '契約前メモ.docx');
  assert.ok(memo.markers.includes('お客様名1') && memo.markers.includes('商品名'), '書類ごとの目印の一覧');
  assert.equal(memo.ext, 'docx');
  assert.equal(memo.title, '契約前メモ');
});

test('validate(2人): 要点にお客様2人', async () => {
  const { validation: v } = await prepare({ values: TWO });
  assert.equal(v.canCreate, true, JSON.stringify(v.problems));
  assert.deepEqual(v.summary.customers, ['山田 太郎', '山田 花子']);
  assert.equal(v.values['お客様名2'].text, '山田 花子');
  assert.equal(v.values['ふりがな2'].text, 'やまだ はなこ');
});

test('validate(1人): 2人目の欄が空でもエラーにならない', async () => {
  const { validation: v } = await prepare({ values: ONE });
  assert.equal(v.values['お客様名2'].kind, 'empty');
  assert.ok(!allProblems(v).some((p) => problemText(p).includes('お客様名2')));
});

test('validate(変更契約): ファイル名の日付は変更契約日、要点に変更契約日', async () => {
  const { validation: v } = await prepare({ values: CHANGE });
  assert.equal(v.canCreate, true);
  assert.equal(v.dateForName, '20270315');
  assert.equal(v.summary.changeDate, '2027-03-15');
  assert.equal(v.summary.contractDate, '2026-12-10');
  assert.ok(v.docs.some((d) => d.outputName === '工事代金支払確認書 兼 変更契約書 山田 太郎様 20270315 v1.xlsx'));
});

test('validate: 必須項目が空なら赤（required-empty、項目名つき）で作成できない', async () => {
  const values = { ...ONE };
  delete values['お客様名1'];
  const { validation: v } = await prepare({ values });
  const p = byCode(v.problems, 'required-empty');
  assert.equal(p.length, 1);
  assert.ok(problemText(p[0]).includes('お客様名1'));
  assert.equal(v.canCreate, false);
});

test('validate: 必須の契約日・契約金額 税込が空でも赤', async () => {
  const values = { ...ONE };
  delete values['契約日'];
  delete values['契約金額 税込'];
  const { validation: v } = await prepare({ values });
  const p = byCode(v.problems, 'required-empty').map(problemText).join('\n');
  assert.ok(p.includes('契約日') && p.includes('契約金額 税込'), p);
  assert.equal(v.canCreate, false);
});

test('validate: 入力シートにない目印（打ち間違い {{顧客命}}）は赤（marker-unknown、書類名と目印つき）', async () => {
  const { validation: v } = await prepare({ templates: plus(['打ち間違い.xlsx', F.tplTypo]) });
  const p = byCode(v.problems, 'marker-unknown');
  assert.equal(p.length, 1, JSON.stringify(v.problems));
  assert.ok(problemText(p[0]).includes('顧客命'));
  assert.ok(problemText(p[0]).includes('打ち間違い'));
  assert.equal(v.canCreate, false);
});

test('validate: 閉じていない目印・全角の目印は赤（marker-unclosed / marker-fullwidth）', async () => {
  const { validation: v } = await prepare({
    templates: plus(['閉じていない.docx', F.tplUnclosedDocx], ['全角.xlsx', F.tplFullwidthXlsx]),
  });
  const u = byCode(v.problems, 'marker-unclosed');
  const w = byCode(v.problems, 'marker-fullwidth');
  assert.ok(u.length >= 1 && problemText(u[0]).includes('{{お客様名1') && problemText(u[0]).includes('閉じていない'));
  assert.ok(w.length >= 1 && problemText(w[0]).includes('｛｛住所') && problemText(w[0]).includes('全角'));
  assert.equal(v.canCreate, false);
});

test('validate: お客様名にファイル名に使えない文字（/）があれば赤（filename-chars、項目名と文字つき）', async () => {
  const { validation: v } = await prepare({ values: { ...ONE, 'お客様名1': '山田/太郎' } });
  const p = byCode(v.problems, 'filename-chars');
  assert.ok(p.length >= 1);
  assert.ok(problemText(p[0]).includes('お客様名1'));
  assert.ok(problemText(p[0]).includes('/'));
  assert.equal(v.canCreate, false);
});

for (const ch of ['\\', ':', '*', '?', '"', '<', '>', '|']) {
  test(`validate: お客様名の「${ch}」も使えない文字`, async () => {
    const { validation: v } = await prepare({ values: { ...ONE, 'お客様名1': `山田${ch}太郎` } });
    assert.ok(byCode(v.problems, 'filename-chars').length >= 1);
    assert.equal(v.canCreate, false);
  });
}

test('validate: 書類名（ひな形のファイル名）に使えない文字があれば、その書類の問題（filename-chars）', async () => {
  const { validation: v } = await prepare({ templates: [['A:B.xlsx', F.tplShodakusho]] });
  const doc = v.docs[0];
  assert.ok(byCode(doc.problems, 'filename-chars').length >= 1, JSON.stringify(doc.problems));
  assert.equal(v.canCreate, false);
});

test('validate: チェックを外した書類の問題は止める理由に数えない（Doc.problems には残る）', async () => {
  const typo = ['打ち間違い.xlsx', F.tplTypo];
  const { validation: on } = await prepare({ templates: plus(typo) });
  assert.equal(on.canCreate, false);
  const checked = new Set(MAIN_TEMPLATES.map(([n]) => n));
  const { validation: off } = await prepare({ templates: plus(typo), options: { checked } });
  assert.equal(off.canCreate, true, JSON.stringify(off.problems));
  assert.deepEqual(byCode(off.problems, 'marker-unknown'), []);
  assert.equal(off.checkedCount, 3);
  const d = off.docs.find((x) => x.fileName === '打ち間違い.xlsx');
  assert.equal(d.checked, false);
  assert.ok(byCode(d.problems, 'marker-unknown').length === 1, '外した書類の問題も Doc.problems には残る');
});

test('validate: 入力シート全体の問題は、チェックを外しても数える', async () => {
  const values = { ...ONE };
  delete values['お客様名1'];
  const { validation: v } = await prepare({ values, options: { checked: new Set(['契約前メモ.docx']) } });
  assert.ok(byCode(v.problems, 'required-empty').length === 1);
  assert.equal(v.canCreate, false);
});

test('validate: 目印なしのひな形は黄色（no-markers）で、作成は止めない', async () => {
  const { validation: v } = await prepare({ templates: plus(['目印なし.docx', F.tplNoMarkers]) });
  const w = byCode(v.warnings, 'no-markers');
  assert.equal(w.length, 1);
  assert.ok(problemText(w[0]).includes('目印なし'));
  assert.equal(w[0].level, 'warning');
  assert.equal(v.canCreate, true);
  assert.equal(v.checkedCount, 4);
});

test('validate: 対象外の形式（.xls/.doc）は黄色（unsupported-format、ファイル名つき）で、ほかの書類は作れる', async () => {
  const { validation: v } = await prepare({ options: { unsupported: ['重要事項説明書.xls', '契約解除合意書.doc'] } });
  const w = byCode(v.warnings, 'unsupported-format');
  const all = w.map(problemText).join('\n');
  assert.ok(all.includes('重要事項説明書.xls') && all.includes('契約解除合意書.doc'), all);
  assert.ok(all.includes('この形式は使えません'), all);
  assert.equal(v.canCreate, true);
  assert.equal(v.docs.length, 3, '対象外のファイルは docs に入らない');
});

test('validate: 作れるひな形が1つもなければ赤（template-folder-empty）', async () => {
  const { validation: v } = await prepare({ templates: [], options: { templateFolderName: '契約書ひな形' } });
  const p = byCode(v.problems, 'template-folder-empty');
  assert.equal(p.length, 1);
  assert.ok(problemText(p[0]).includes('契約書ひな形'));
  assert.equal(v.canCreate, false);
});

test('validate: 開けないひな形は、その書類の赤（template-unreadable）', async () => {
  const { validation: v } = await prepare({ templates: plus(['壊れた.xlsx', async () => F.dummyBinary('broken')]) });
  const p = byCode(v.problems, 'template-unreadable');
  assert.equal(p.length, 1);
  assert.ok(problemText(p[0]).includes('壊れた'));
  assert.equal(v.canCreate, false);
});

test('validate: 保存先に同じ名前があれば赤（same-name、ファイル名と次にすること）。その書類を外せば作れる', async () => {
  const name = NAMES_20261210[0];
  const { validation: v } = await prepare({ options: { existingNames: new Set([name, '関係ないファイル.xlsx']) } });
  const p = byCode(v.problems, 'same-name');
  assert.equal(p.length, 1);
  assert.ok(problemText(p[0]).includes(name));
  assert.ok(p[0].next.includes('変更契約日'), p[0].next);
  assert.equal(v.canCreate, false);
  const { validation: off } = await prepare({
    options: { existingNames: new Set([name]), checked: new Set(['工事代金支払確認書 兼 変更契約書.xlsx', '契約前メモ.docx']) },
  });
  assert.equal(off.canCreate, true);
});

test('validate: existingNames が null なら同名は調べない', async () => {
  const { validation: v } = await prepare({ options: { existingNames: null } });
  assert.equal(v.canCreate, true);
});

test('validate: チェックを全部外すと作成できない（none-checked）', async () => {
  const { validation: v } = await prepare({ options: { checked: new Set() } });
  assert.equal(v.canCreate, false);
  assert.equal(v.checkedCount, 0);
  assert.ok(byCode(allProblems(v), 'none-checked').length === 1);
});

test('validate: 問題と注意には必ず message と next があり、level が色と合う', async () => {
  const values = { ...ONE, 'お客様名1': '山田/太郎', '契約金額 税込': '3300万円', '契約日': '12月10日' };
  const { validation: v } = await prepare({
    values,
    templates: plus(['打ち間違い.xlsx', F.tplTypo], ['閉じていない.docx', F.tplUnclosedDocx], ['目印なし.docx', F.tplNoMarkers]),
    options: { unsupported: ['重要事項説明書.xls'] },
  });
  assert.ok(v.problems.length >= 5);
  assert.ok(everyHasText(v.problems) && everyHasText(v.warnings));
  assert.ok(v.problems.every((p) => p.level === 'error'));
  assert.ok(v.warnings.every((p) => p.level === 'warning'));
});

test('validate: 同期で動き、同じ入力で何度呼んでも同じ結果（チェックの切り替えで呼び直す）', async () => {
  const { validate } = need('validate');
  const { input, templates } = await prepare();
  const a = validate(input, templates, {});
  assert.ok(!(a instanceof Promise));
  const b = validate(input, templates, { checked: new Set(['契約前メモ.docx']) });
  const c = validate(input, templates, {});
  assert.equal(b.checkedCount, 1);
  assert.equal(c.checkedCount, 3);
  assert.deepEqual(a.summary, c.summary);
});
