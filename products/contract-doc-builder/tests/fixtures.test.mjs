// ダミーデータそのものの確かめ（src/core が無くても動く）。
// 仕様「テスト用ダミーデータ」の一覧がそろっているか、壊れていないか、sample-data/ が最新か。
import './helpers/setup.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURES, ITEMS } from './helpers/fixtures.mjs';
import { checkXml } from './helpers/xml-check.mjs';
import { unzipAll, readXlsx, allCellTexts, bytesEqual, text, docxParagraphs } from './helpers/inspect.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const isZipFixture = (p) => /\.(xlsx|docx)$/.test(p) && !p.split('/').pop().startsWith('~$');
const built = new Map();
async function build(path) {
  if (!built.has(path)) built.set(path, await FIXTURES.find((f) => f.path === path).build());
  return built.get(path);
}

test('ダミー: すべての .xlsx / .docx の XML が閉じている', async () => {
  for (const f of FIXTURES.filter((f) => isZipFixture(f.path))) {
    const parts = await unzipAll(await build(f.path));
    for (const [name, bytes] of parts) {
      assert.deepEqual(checkXml(text(bytes)), [], `${f.path} の ${name}`);
    }
  }
});

test('ダミー: sample-data/ と 入力シート.xlsx が生成スクリプトの結果と同じ（npm run fixtures 済み）', async () => {
  for (const f of FIXTURES) {
    let onDisk;
    try {
      onDisk = new Uint8Array(await readFile(join(ROOT, f.path)));
    } catch {
      assert.fail(`${f.path} がありません。npm run fixtures を実行してください`);
    }
    assert.ok(bytesEqual(onDisk, await build(f.path)), `${f.path} が古いままです。npm run fixtures を実行してください`);
  }
});

test('ダミー: 仕様の一覧がそろっている', () => {
  const paths = FIXTURES.map((f) => f.path);
  const must = [
    '入力シート.xlsx',
    'sample-data/ひな形/電子契約承諾書.xlsx',
    'sample-data/ひな形/工事代金支払確認書 兼 変更契約書.xlsx',
    'sample-data/ひな形/契約前メモ.docx',
    'sample-data/入力シート/1人.xlsx',
    'sample-data/入力シート/2人.xlsx',
    'sample-data/入力シート/変更契約.xlsx',
  ];
  for (const p of must) assert.ok(paths.includes(p), p);
  const has = (re) => assert.ok(paths.some((p) => re.test(p)), String(re));
  // 受け付け方
  for (const re of [/金額_数値セル/, /金額_カンマの文字/, /金額_全角数字/, /金額_3000万円/, /金額_円記号/, /金額_マイナス/, /金額_小数/, /日付_日付セル/, /日付_ハイフン/, /日付_スラッシュ/, /日付_12月10日/]) has(re);
  // エラー確認用
  for (const re of [/必須が空/, /使えない文字/, /打ち間違い\.xlsx/, /閉じていない\.docx/, /全角\.xlsx/, /\.xls$/, /\.doc$/, /\/~\$/, /目印なし/, /図形の中の目印\.xlsx/]) has(re);
});

test('配布用の 入力シート.xlsx: 見出し「項目名｜値｜必須」、最初の項目がそろい、値は空、★は3つ', async () => {
  const x = await readXlsx(await build('入力シート.xlsx'));
  assert.deepEqual([x.cell('A4').text, x.cell('B4').text, x.cell('C4').text], ['項目名', '値', '必須']);
  ITEMS.forEach((it, i) => {
    const r = 5 + i;
    assert.equal(x.cell(`A${r}`).text, it.name);
    const b = x.cell(`B${r}`);
    assert.ok(b.v === undefined && b.text == null, `${it.name} の値が空でない`);
    assert.equal(x.cell(`C${r}`).text ?? '', it.required ? '★' : '');
  });
  assert.deepEqual(
    ITEMS.filter((i) => i.required).map((i) => i.name),
    ['お客様名1', '契約日', '契約金額 税込'],
  );
  // 「契約金額」と「税込」のあいだは半角の空白1つ
  assert.ok(ITEMS.some((i) => i.name === '契約金額 税込'));
});

test('ダミーのひな形(Excel): 罫線・結合セル・太字・数式・印刷範囲・数値と日付の表示形式、セル全体の目印と文中の目印を含む', async () => {
  for (const p of ['sample-data/ひな形/電子契約承諾書.xlsx', 'sample-data/ひな形/工事代金支払確認書 兼 変更契約書.xlsx']) {
    const bytes = await build(p);
    const x = await readXlsx(bytes);
    const styles = await x.zip.file('xl/styles.xml').async('string');
    assert.match(styles, /<left style="thin">/, `${p}: 罫線`);
    assert.match(styles, /<b\/>/, `${p}: 太字`);
    assert.match(styles, /numFmtId="3"/, `${p}: 数値の表示形式`);
    assert.match(styles, /formatCode="yyyy/, `${p}: 日付の表示形式`);
    assert.match(x.sheetXml, /<mergeCell ref=/, `${p}: 結合セル`);
    assert.match(x.sheetXml, /<f>/, `${p}: 数式`);
    assert.match(x.workbook, /_xlnm\.Print_Area/, `${p}: 印刷範囲`);
    const texts = allCellTexts(x);
    assert.ok(texts.some((t) => /^\{\{[^{}]+\}\}$/.test(t)), `${p}: セル全体の目印`);
    assert.ok(texts.some((t) => /\{\{[^{}]+\}\}/.test(t) && !/^\{\{[^{}]+\}\}$/.test(t)), `${p}: 文中の目印`);
  }
});

test('ダミーのひな形(Word): 表・太字・文中の目印・途中で分かれた目印を含む', async () => {
  const bytes = await build('sample-data/ひな形/契約前メモ.docx');
  const parts = await unzipAll(bytes);
  const doc = text(parts.get('word/document.xml'));
  assert.match(doc, /<w:tbl>/);
  assert.match(doc, /<w:b\/>/);
  // 1つの <w:t> の中には収まっていない目印がある（分かれた目印）
  assert.ok(doc.includes('<w:t>{{お客</w:t>'));
  const paras = await docxParagraphs(bytes);
  assert.ok(paras.some((p) => p.includes('{{お客様名1}}')));
});
