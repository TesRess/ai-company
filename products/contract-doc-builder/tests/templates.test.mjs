// ひな形フォルダの仕分け（classifyFiles）と、ひな形の目印探し（scanTemplate）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { need } from './helpers/core.mjs';
import * as F from './helpers/fixtures.mjs';
import { inputSheet } from './helpers/fixtures.mjs';
import { buildDocx, wp, wr } from './helpers/ooxml.mjs';

test('classifyFiles: .xlsx/.docx は作る書類、.xls/.doc/.xlsm は対象外、~$ とその他は無視', () => {
  const { classifyFiles } = need('classifyFiles');
  const r = classifyFiles([
    '電子契約承諾書.xlsx',
    '工事代金支払確認書 兼 変更契約書.xlsx',
    '契約前メモ.docx',
    '重要事項説明書.xls',
    '契約解除合意書.doc',
    'マクロ版.xlsm',
    '~$契約前メモ.docx',
    '~$電子契約承諾書.xlsx',
    'メモ.txt',
    'desktop.ini',
  ]);
  assert.deepEqual(
    r.targets.map((t) => [t.fileName, t.title, t.ext]).sort(),
    [
      ['契約前メモ.docx', '契約前メモ', 'docx'],
      ['工事代金支払確認書 兼 変更契約書.xlsx', '工事代金支払確認書 兼 変更契約書', 'xlsx'],
      ['電子契約承諾書.xlsx', '電子契約承諾書', 'xlsx'],
    ].sort(),
  );
  assert.deepEqual([...r.unsupported].sort(), ['マクロ版.xlsm', '契約解除合意書.doc', '重要事項説明書.xls'].sort());
  for (const n of ['~$契約前メモ.docx', '~$電子契約承諾書.xlsx', 'メモ.txt', 'desktop.ini']) assert.ok(r.ignored.includes(n), n);
  // ~$ は作る書類にも対象外にも出ない
  assert.ok(!r.targets.some((t) => t.fileName.startsWith('~$')));
  assert.ok(!r.unsupported.some((n) => n.startsWith('~$')));
});

test('classifyFiles: 拡張子の大文字（.XLSX）も作る書類として扱う', () => {
  const { classifyFiles } = need('classifyFiles');
  const r = classifyFiles(['大文字.XLSX', '大文字.DOCX', '古い.XLS']);
  assert.equal(r.targets.length, 2);
  assert.deepEqual(r.unsupported, ['古い.XLS']);
});

test('classifyFiles: 空のフォルダ', () => {
  const { classifyFiles } = need('classifyFiles');
  assert.deepEqual(classifyFiles([]), { targets: [], unsupported: [], ignored: [] });
});

test('scanTemplate(電子契約承諾書.xlsx): 見つかった目印（セル全体と文中、重なりなし）', async () => {
  const { scanTemplate } = need('scanTemplate');
  const t = await scanTemplate(await F.tplShodakusho(), '電子契約承諾書.xlsx');
  assert.equal(t.fileName, '電子契約承諾書.xlsx');
  assert.equal(t.title, '電子契約承諾書');
  assert.equal(t.ext, 'xlsx');
  assert.equal(t.readError, null);
  assert.ok(t.bytes instanceof Uint8Array);
  assert.deepEqual(
    [...t.markers].sort(),
    ['お客様名1', 'お客様名2', 'ふりがな1', 'ふりがな2', '住所', '建築地の住所', '地番', '契約日', '契約金額 税抜', '消費税', '契約金額 税込', '担当者名'].sort(),
  );
  assert.equal(new Set(t.markers).size, t.markers.length, '重なりなし');
  assert.deepEqual(t.badMarkers, []);
});

test('scanTemplate(契約前メモ.docx): 途中で分かれた目印、全角空白・前後の空白をそろえた項目名', async () => {
  const { scanTemplate } = need('scanTemplate');
  const t = await scanTemplate(await F.tplMemo(), '契約前メモ.docx');
  assert.equal(t.ext, 'docx');
  assert.deepEqual(
    [...t.markers].sort(),
    ['お客様名1', 'ふりがな1', 'お客様名2', 'ふりがな2', '商品名', '契約日', '契約金額 税込', '契約金額 税抜', '建築地の住所', '地番', '担当者名'].sort(),
  );
  assert.deepEqual(t.badMarkers, []);
});

test('scanTemplate(工事代金支払確認書 兼 変更契約書.xlsx): 変更前・変更後の金額と変更契約日', async () => {
  const { scanTemplate } = need('scanTemplate');
  const t = await scanTemplate(await F.tplShiharai(), '工事代金支払確認書 兼 変更契約書.xlsx');
  for (const m of ['変更前の金額', '変更後の金額', '変更契約日', '申込金', '契約金', '中間金', '残金', 'お客様名1', '契約日', '契約金額 税込']) {
    assert.ok(t.markers.includes(m), m);
  }
});

test('scanTemplate: 閉じていない目印と全角の目印は badMarkers', async () => {
  const { scanTemplate } = need('scanTemplate');
  const u = await scanTemplate(await F.tplUnclosedDocx(), '閉じていない.docx');
  assert.ok(u.badMarkers.some((b) => b.reason === 'unclosed' && b.text.startsWith('{{お客様名1')), JSON.stringify(u.badMarkers));
  assert.ok(u.markers.includes('契約日'));
  const w = await scanTemplate(await F.tplFullwidthXlsx(), '全角.xlsx');
  assert.ok(w.badMarkers.some((b) => b.reason === 'fullwidth' && b.text.includes('｛｛住所')), JSON.stringify(w.badMarkers));
  assert.ok(w.markers.includes('お客様名1'));
});

test('scanTemplate: 次の {{ までに }} がなければ閉じていない（{{契約日 {{住所}}）', async () => {
  const { scanTemplate } = need('scanTemplate');
  const t = await scanTemplate(await buildDocx({ body: wp([wr('{{契約日 {{住所}}')]) }), 'x.docx');
  assert.ok(t.badMarkers.some((b) => b.reason === 'unclosed' && b.text.startsWith('{{契約日')), JSON.stringify(t.badMarkers));
  assert.ok(t.markers.includes('住所'));
});

test('scanTemplate: 目印なしのひな形は markers が空', async () => {
  const { scanTemplate } = need('scanTemplate');
  const t = await scanTemplate(await F.tplNoMarkers(), '目印なし.docx');
  assert.deepEqual(t.markers, []);
  assert.equal(t.readError, null);
});

test('scanTemplate: 壊れていて開けないファイルは throw せず readError', async () => {
  const { scanTemplate } = need('scanTemplate');
  const t = await scanTemplate(F.dummyBinary('broken'), '壊れた.xlsx');
  assert.equal(typeof t.readError, 'string');
  assert.ok(t.readError.length > 0);
  // 入力シートを渡しても xlsx として開ける（中身はひな形扱い）
  const ok = await scanTemplate(await inputSheet({}), '入力シート.xlsx');
  assert.equal(ok.readError, null);
});
