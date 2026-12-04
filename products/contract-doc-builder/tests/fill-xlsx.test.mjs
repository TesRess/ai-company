// Excel への差し込み（fillTemplate）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';
import { ONE, TWO, CHANGE } from './helpers/fixtures.mjs';
import { buildXlsx } from './helpers/ooxml.mjs';
import { need } from './helpers/core.mjs';
import { readInput } from './helpers/scenario.mjs';
import { readXlsx, unzipAll, bytesEqual, text, sheetOutsideData, serial } from './helpers/inspect.mjs';
import { checkXml } from './helpers/xml-check.mjs';

async function valuesOf(v = ONE) {
  const { buildValues } = need('buildValues');
  return buildValues(await readInput(v));
}
async function fill(tplBytes, v = ONE) {
  const { fillTemplate } = need('fillTemplate', 'buildValues', 'readInputSheet');
  return fillTemplate(tplBytes, await valuesOf(v));
}

test('xlsx: セル全体が金額の目印 → 数値（t を外す）、書式番号 s はひな形のまま', async () => {
  const tpl = await F.tplShodakusho();
  const before = await readXlsx(tpl);
  const out = await fill(tpl);
  const x = await readXlsx(out.bytes);
  for (const [ref, n] of [['B8', 30000000], ['B9', 3000000], ['B11', 33000000]]) {
    const c = x.cell(ref);
    assert.equal(c.t, undefined, `${ref} は数値（t なし）: ${c.xml}`);
    assert.equal(Number(c.v), n, ref);
    assert.equal(c.s, before.cell(ref).s, `${ref} の書式`);
  }
});

test('xlsx: セル全体が日付の目印 → 日付のシリアル値、書式番号 s はひな形のまま', async () => {
  const tpl = await F.tplShodakusho();
  const before = await readXlsx(tpl);
  const x = await readXlsx((await fill(tpl)).bytes);
  const c = x.cell('B7');
  assert.equal(c.t, undefined, c.xml);
  assert.equal(Number(c.v), serial('2026-12-10'));
  assert.equal(c.s, before.cell('B7').s);
});

test('xlsx: セル全体が文字の目印 → 文字。値が空の欄は値を消し、書式は残す（2人目が空）', async () => {
  const tpl = await F.tplShodakusho();
  const before = await readXlsx(tpl);
  const x = await readXlsx((await fill(tpl, ONE)).bytes);
  assert.equal(x.cell('B3').text, '山田 太郎');
  assert.equal(x.cell('B4').text, 'やまだ たろう');
  const c3 = x.cell('C3');
  assert.ok(c3, 'C3 のセル（書式）は残る');
  assert.ok(!c3.text, `C3 は空: ${c3.xml}`);
  assert.equal(c3.s, before.cell('C3').s);
  assert.ok(!(x.cell('C4').text), 'ふりがな2 も空');
});

test('xlsx: 2人の入力シートでは2人目の名前とふりがなも入る', async () => {
  const x = await readXlsx((await fill(await F.tplShodakusho(), TWO)).bytes);
  assert.equal(x.cell('C3').text, '山田 花子');
  assert.equal(x.cell('C4').text, 'やまだ はなこ');
  assert.equal(x.cell('B5').text, '東京都架空区見本町1-2-3');
});

test('xlsx: 文字と一緒のセルは、金額「33,000,000」・日付「2026年12月10日」の形の文字', async () => {
  const x = await readXlsx((await fill(await F.tplShodakusho())).bytes);
  assert.equal(x.cell('B6').text, '架空県試験市サンプル町4-5（地番 123番4）');
  assert.equal(
    x.cell('A13').text,
    '私は、2026年12月10日付けの工事請負契約（契約金額 33,000,000円）を、電子契約で締結することを承諾します。',
  );
});

test('xlsx: 開いたときに再計算されるよう calcPr に fullCalcOnLoad="1"（なければ足す）', async () => {
  const x = await readXlsx((await fill(await F.tplShodakusho())).bytes);
  assert.match(x.workbook, /<calcPr\b[^>]*\bfullCalcOnLoad="1"/);
  const noCalc = await buildXlsx({ calcPr: false, sheets: [{ name: 'S', cells: { A1: '{{お客様名1}}' } }] });
  const y = await readXlsx((await fill(noCalc)).bytes);
  assert.match(y.workbook, /<calcPr\b[^>]*\bfullCalcOnLoad="1"/);
  assert.deepEqual(checkXml(y.workbook), []);
});

test('xlsx: 書き換えてよいパート以外は1バイトも変わらない（スタイル・印刷範囲・関係ファイルなど）', async () => {
  for (const build of [F.tplShodakusho, F.tplShiharai, F.tplShape]) {
    const tpl = await build();
    const before = await unzipAll(tpl);
    const after = await unzipAll((await fill(tpl)).bytes);
    assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort(), 'パートの一覧が同じ');
    for (const [name, b] of before) {
      if (name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue;
      if (name === 'xl/workbook.xml') {
        // 違いは fullCalcOnLoad="1" だけ
        assert.equal(text(after.get(name)).replace(/\s+fullCalcOnLoad="1"/, ''), text(b), name);
        continue;
      }
      assert.ok(bytesEqual(after.get(name), b), `${name} が変わった`);
    }
  }
});

test('xlsx: シートの中も、セルの値以外（結合セル・列幅・印刷設定・数式）は変わらない', async () => {
  for (const build of [F.tplShodakusho, F.tplShiharai]) {
    const tpl = await build();
    const b = await readXlsx(tpl);
    const a = await readXlsx((await fill(tpl, CHANGE)).bytes);
    assert.equal(sheetOutsideData(a.sheetXml), sheetOutsideData(b.sheetXml));
    const formulas = (x) => [...x.sheetXml.matchAll(/<f>([^<]*)<\/f>/g)].map((m) => m[1]);
    assert.deepEqual(formulas(a), formulas(b));
    assert.deepEqual(checkXml(a.sheetXml), []);
    const sst = await a.zip.file('xl/sharedStrings.xml').async('string');
    assert.deepEqual(checkXml(sst), []);
  }
});

test('xlsx(工事代金支払確認書 兼 変更契約書・変更契約): 変更前・変更後の金額と変更契約日が入る', async () => {
  const x = await readXlsx((await fill(await F.tplShiharai(), CHANGE)).bytes);
  assert.equal(Number(x.cell('B13').v), 33000000);
  assert.equal(Number(x.cell('B14').v), 34100000);
  assert.equal(x.cell('B13').t, undefined);
  assert.equal(Number(x.cell('B4').v), serial('2027-03-15'));
  assert.equal(x.cell('A17').text, '変更前 33,000,000円 → 変更後 34,100,000円（2027年3月15日 変更）');
  assert.equal(x.cell('B3').text, '山田 太郎 様');
  for (const [ref, n] of [['B7', 100000], ['B8', 3200000], ['B9', 14850000], ['B10', 14850000]]) assert.equal(Number(x.cell(ref).v), n, ref);
  // 合計の数式はそのまま（開いたときに再計算される）
  assert.equal(x.cell('B11').f, 'SUM(B7:B10)');
});

test('xlsx(1人): 変更契約の欄が空なら、セル全体の目印は空、文中は空の文字', async () => {
  const x = await readXlsx((await fill(await F.tplShiharai(), ONE)).bytes);
  assert.ok(!x.cell('B13').v && !x.cell('B13').text);
  assert.ok(!x.cell('B4').v && !x.cell('B4').text);
  assert.equal(x.cell('A17').text, '変更前 円 → 変更後 円（ 変更）');
});

test('xlsx: リッチテキストの途中で分かれた目印、インライン文字列の目印も置き換える', async () => {
  const tpl = await buildXlsx({
    sheets: [
      {
        name: 'S',
        cells: {
          A1: { rich: [{ t: 'お客様: ' }, { t: '{{お客', b: true }, { t: '様名1}} 様' }] },
          A2: { inline: '契約日 {{契約日}}' },
          A3: { inline: '{{契約金額 税込}}', s: 'money' },
        },
      },
    ],
  });
  const x = await readXlsx((await fill(tpl)).bytes);
  assert.equal(x.cell('A1').text, 'お客様: 山田 太郎 様');
  assert.equal(x.cell('A2').text, '契約日 2026年12月10日');
  assert.equal(Number(x.cell('A3').v), 33000000);
  assert.equal(x.cell('A3').t, undefined);
});

test('xlsx: 同じ共有文字列を2つのセルが使っていても両方置き換わる', async () => {
  const tpl = await buildXlsx({ sheets: [{ name: 'S', cells: { A1: '{{お客様名1}} 様', B5: '{{お客様名1}} 様' } }] });
  const x = await readXlsx((await fill(tpl)).bytes);
  assert.equal(x.cell('A1').text, '山田 太郎 様');
  assert.equal(x.cell('B5').text, '山田 太郎 様');
});

test('xlsx: 目印でない文字・{{ を含まないセルはそのまま。< & を含む値も壊れない', async () => {
  const tpl = await F.tplShodakusho();
  const x = await readXlsx((await fill(tpl, { ...ONE, '商品名': 'A&B <テスト>', '住所': '架空区 1-2 "見本" & <町>' })).bytes);
  assert.equal(x.cell('A1').text, '電子契約承諾書');
  assert.equal(x.cell('B5').text, '架空区 1-2 "見本" & <町>');
  const sst = await x.zip.file('xl/sharedStrings.xml').async('string');
  assert.deepEqual(checkXml(sst), []);
});

test('xlsx: fillTemplate は渡された bytes を変えず、目印が残らなければ leftovers は空', async () => {
  const tpl = await F.tplShodakusho();
  const copy = new Uint8Array(tpl);
  const out = await fill(tpl);
  assert.ok(bytesEqual(tpl, copy), '渡した bytes が変わった');
  assert.ok(out.bytes instanceof Uint8Array);
  assert.deepEqual(out.leftovers, []);
});
