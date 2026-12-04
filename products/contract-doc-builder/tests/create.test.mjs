// まとめて作って保存する（createDocuments / makeZip）。保存先は makeMemorySaver で差し替える
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';
import { ONE, TWO, CHANGE } from './helpers/fixtures.mjs';
import { need } from './helpers/core.mjs';
import { prepare, MAIN_TEMPLATES, NAMES_20261210, byCode, problemText } from './helpers/scenario.mjs';
import { makeMemorySaver } from './helpers/memory-saver.mjs';
import { readXlsx, docxParagraphs, bytesEqual, unzipAll, allCellTexts } from './helpers/inspect.mjs';

async function run({ values = ONE, templates = MAIN_TEMPLATES, options = {}, saver = makeMemorySaver() } = {}) {
  const { createDocuments } = need('createDocuments');
  const p = await prepare({ values, templates, options });
  const result = await createDocuments({ validation: p.validation, templates: p.templates, saver });
  return { ...p, result, saver };
}
const written = (saver, name) => saver.written.find((w) => w.name === name)?.bytes;

test('作成(1人): 3枚が「<書類名> 山田 太郎様 20261210 v1.<拡張子>」で保存され、目印がすべて置き換わる', async () => {
  const { result, saver } = await run();
  assert.equal(result.ok, true, JSON.stringify(result.problems));
  assert.equal(result.saverKind, 'folder');
  assert.deepEqual([...result.saved].sort(), [...NAMES_20261210].sort());
  assert.deepEqual(saver.written.map((w) => w.name).sort(), [...NAMES_20261210].sort());
  assert.equal(saver.calls.writeAll, 1, '全部を作り終えてから1回で書く');
  assert.deepEqual(result.collisions, []);
  assert.deepEqual(result.leftovers, []);
  const x = await readXlsx(written(saver, NAMES_20261210[0]));
  assert.ok(!allCellTexts(x).some((t) => t.includes('{{')));
  assert.equal(x.cell('B3').text, '山田 太郎');
  const memo = await docxParagraphs(written(saver, NAMES_20261210[2]));
  assert.ok(!memo.some((p) => p.includes('{{')));
});

test('作成(2人): 2人目の名前とふりがなも入る', async () => {
  const { result, saver } = await run({ values: TWO });
  assert.equal(result.ok, true);
  const x = await readXlsx(written(saver, NAMES_20261210[0]));
  assert.equal(x.cell('C3').text, '山田 花子');
  assert.equal(x.cell('C4').text, 'やまだ はなこ');
  assert.ok((await docxParagraphs(written(saver, NAMES_20261210[2]))).includes('2人目: 山田 花子（やまだ はなこ）'));
});

test('作成(1人): 2人目の欄が空でもエラーにならない', async () => {
  const { result } = await run({ values: ONE });
  assert.equal(result.ok, true);
  assert.deepEqual(result.problems, []);
});

test('作成(変更契約): チェックを1枚外すと、チェックした書類だけ。日付は変更契約日、変更前・変更後の金額が入る', async () => {
  const checked = new Set(['工事代金支払確認書 兼 変更契約書.xlsx', '契約前メモ.docx']);
  const { result, saver } = await run({ values: CHANGE, options: { checked } });
  assert.equal(result.ok, true, JSON.stringify(result.problems));
  const names = ['工事代金支払確認書 兼 変更契約書 山田 太郎様 20270315 v1.xlsx', '契約前メモ 山田 太郎様 20270315 v1.docx'];
  assert.deepEqual([...result.saved].sort(), [...names].sort());
  assert.deepEqual(saver.written.map((w) => w.name).sort(), [...names].sort());
  const x = await readXlsx(written(saver, '工事代金支払確認書 兼 変更契約書 山田 太郎様 20270315 v1.xlsx'));
  assert.equal(Number(x.cell('B13').v), 33000000);
  assert.equal(Number(x.cell('B14').v), 34100000);
});

test('作成: 保存先に同じ名前が1つでもあれば1枚も書かない（ぶつかった名前と次にすること）', async () => {
  const saver = makeMemorySaver({ existing: [NAMES_20261210[1], '関係ない.xlsx'] });
  // ②では調べられなかった場面（existingNames を渡さない）→ createDocuments の中で必ず調べ直す
  const { result } = await run({ saver });
  assert.equal(result.ok, false);
  assert.equal(saver.calls.writeAll, 0, 'writeAll が呼ばれた');
  assert.equal(saver.written.length, 0);
  assert.ok(saver.calls.existingNames >= 1, '保存先の名前を調べていない');
  assert.deepEqual(result.collisions, [NAMES_20261210[1]]);
  assert.deepEqual(result.saved, []);
  const p = byCode(result.problems, 'same-name');
  assert.equal(p.length, 1);
  assert.ok(problemText(p[0]).includes(NAMES_20261210[1]));
  assert.ok(p[0].next.includes('変更契約日'));
});

test('作成: 同名でもう一度作る（1回目のあと同じ保存先で2回目）と、2回目は何も書かない', async () => {
  const saver = makeMemorySaver();
  const first = await run({ saver });
  assert.equal(first.result.ok, true);
  const snapshot = saver.written.map((w) => [w.name, w.bytes]);
  const second = await run({ saver });
  assert.equal(second.result.ok, false);
  assert.equal(saver.calls.writeAll, 1, '2回目は writeAll を呼ばない');
  assert.deepEqual([...second.result.collisions].sort(), [...NAMES_20261210].sort());
  assert.equal(saver.written.length, 3);
  saver.written.forEach((w, i) => assert.ok(bytesEqual(w.bytes, snapshot[i][1])));
});

test('作成: 作成後もひな形と入力シートの bytes は変わらない（読むだけ）', async () => {
  const { createDocuments, readInputSheet, scanTemplate, validate } = need('createDocuments', 'readInputSheet', 'scanTemplate', 'validate');
  const inputBytes = await F.inputSheet(ONE);
  const inputCopy = new Uint8Array(inputBytes);
  const tplBytes = await Promise.all(MAIN_TEMPLATES.map(([, b]) => b()));
  const tplCopies = tplBytes.map((b) => new Uint8Array(b));
  const input = await readInputSheet(inputBytes, '1人.xlsx');
  const templates = await Promise.all(tplBytes.map((b, i) => scanTemplate(b, MAIN_TEMPLATES[i][0])));
  const result = await createDocuments({ validation: validate(input, templates, {}), templates, saver: makeMemorySaver() });
  assert.equal(result.ok, true);
  assert.ok(bytesEqual(inputBytes, inputCopy), '入力シートの bytes が変わった');
  tplBytes.forEach((b, i) => assert.ok(bytesEqual(b, tplCopies[i]), `${MAIN_TEMPLATES[i][0]} の bytes が変わった`));
  templates.forEach((t, i) => assert.ok(bytesEqual(t.bytes, tplCopies[i]), `Template.bytes が変わった: ${t.fileName}`));
});

test('作成: 図形の中に目印が残る書類は、作成後に「どのファイルのどの目印か」を返す（作成は止めない）', async () => {
  const { result } = await run({ templates: [...MAIN_TEMPLATES, ['図形の中の目印.xlsx', F.tplShape]] });
  assert.equal(result.ok, true);
  assert.equal(result.saved.length, 4);
  assert.deepEqual(result.leftovers, [{ fileName: '図形の中の目印 山田 太郎様 20261210 v1.xlsx', markers: ['{{担当者名}}'] }]);
});

test('作成: 目印なしの書類（黄色）があっても作れる。対象外の形式は作らない', async () => {
  const { result, saver } = await run({
    templates: [...MAIN_TEMPLATES, ['目印なし.docx', F.tplNoMarkers]],
    options: { unsupported: ['重要事項説明書.xls', '契約解除合意書.doc'] },
  });
  assert.equal(result.ok, true);
  assert.equal(saver.written.length, 4);
  assert.ok(!saver.written.some((w) => /重要事項説明書|契約解除合意書/.test(w.name)));
});

test('作成: 赤い問題がある（canCreate が false）ときは何も書かない', async () => {
  const values = { ...ONE };
  delete values['契約日'];
  const { result, saver, validation } = await run({ values });
  assert.equal(validation.canCreate, false);
  assert.equal(result.ok, false);
  assert.equal(saver.calls.writeAll, 0);
});

test('作成: 保存の途中で失敗したら ok:false と赤（save-failed）', async () => {
  const { result } = await run({ saver: makeMemorySaver({ fail: true }) });
  assert.equal(result.ok, false);
  const p = byCode(result.problems, 'save-failed');
  assert.equal(p.length, 1);
  assert.ok(p[0].message && p[0].next);
});

test('作成(ZIP): フォルダ選択が使えないときは ZIP 用の Saver に3枚を渡し、ZIPの名前は「契約書類 山田 太郎様 20261210.zip」', async () => {
  const saver = makeMemorySaver({ kind: 'zip', label: '契約書類 山田 太郎様 20261210.zip', existing: NAMES_20261210 });
  const { result } = await run({ saver });
  assert.equal(result.ok, true, 'ZIP のときは同名で止めない');
  assert.equal(result.saverKind, 'zip');
  assert.equal(result.zipName, '契約書類 山田 太郎様 20261210.zip');
  assert.deepEqual([...result.saved].sort(), [...NAMES_20261210].sort());
  assert.equal(saver.calls.writeAll, 1);
});

test('makeZip: 3枚が入った ZIP 1つになり、展開すると同じ名前と中身', async () => {
  const { makeZip } = need('makeZip');
  const saver = makeMemorySaver();
  await run({ saver });
  const zip = await makeZip(saver.written);
  assert.ok(zip instanceof Uint8Array);
  const parts = await unzipAll(zip);
  assert.deepEqual([...parts.keys()].sort(), [...NAMES_20261210].sort());
  for (const w of saver.written) assert.ok(bytesEqual(parts.get(w.name), w.bytes), w.name);
});

test('書類を増やす: 目印を入れた新しいひな形と、入力シートに足した1行だけで、その書類も作られる', async () => {
  const { createDocuments, readInputSheet, scanTemplate, validate } = need('createDocuments', 'readInputSheet', 'scanTemplate', 'validate');
  const { buildDocx, wp, wr } = await import('./helpers/ooxml.mjs');
  const newTpl = await buildDocx({ body: wp([wr('{{お客様名1}} 様　引渡予定日 {{引渡予定日}}')]) });
  const input = await readInputSheet(
    await F.inputSheet(ONE, { extraRows: [{ name: '引渡予定日', value: '2027/06/30', required: false, kind: 'date' }] }),
    '1人.xlsx',
  );
  const templates = await Promise.all([
    ...MAIN_TEMPLATES.map(async ([n, b]) => scanTemplate(await b(), n)),
    scanTemplate(newTpl, '引渡確認書.docx'),
  ]);
  const validation = validate(input, templates, {});
  assert.equal(validation.canCreate, true, JSON.stringify(validation.problems));
  const saver = makeMemorySaver();
  const result = await createDocuments({ validation, templates, saver });
  assert.equal(result.ok, true);
  const bytes = written(saver, '引渡確認書 山田 太郎様 20261210 v1.docx');
  assert.ok(bytes, JSON.stringify(result.saved));
  assert.deepEqual(await docxParagraphs(bytes), ['山田 太郎 様　引渡予定日 2027年6月30日']);
});
