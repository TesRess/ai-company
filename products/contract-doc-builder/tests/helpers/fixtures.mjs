// ダミーデータの中身（qa）。氏名・住所・電話はすべて架空。
// make-fixtures.mjs はこれを sample-data/ と 入力シート.xlsx に書き出す。
// 自動テストもこれを使ってメモリの中で同じものを作る（sample-data/ が無くてもテストできる）。
import { buildXlsx, buildDocx, wr, wp, wtbl } from './ooxml.mjs';

// ---------------------------------------------------------------- 入力シート

/** 入力シートの項目（仕様「担当どうしの約束」の字のまま） */
export const ITEMS = [
  { name: 'お客様名1', required: true, kind: 'text' },
  { name: 'ふりがな1', required: false, kind: 'text' },
  { name: 'お客様名2', required: false, kind: 'text' },
  { name: 'ふりがな2', required: false, kind: 'text' },
  { name: '住所', required: false, kind: 'text' },
  { name: '電話', required: false, kind: 'text' },
  { name: '建築地の住所', required: false, kind: 'text' },
  { name: '地番', required: false, kind: 'text' },
  { name: '商品名', required: false, kind: 'text' },
  { name: '担当者名', required: false, kind: 'text' },
  { name: '契約日', required: true, kind: 'date' },
  { name: '契約金額 税抜', required: false, kind: 'money' },
  { name: '消費税', required: false, kind: 'money' },
  { name: '契約金額 税込', required: true, kind: 'money' },
  { name: '申込金', required: false, kind: 'money' },
  { name: '契約金', required: false, kind: 'money' },
  { name: '中間金', required: false, kind: 'money' },
  { name: '残金', required: false, kind: 'money' },
  { name: '変更契約日', required: false, kind: 'date' },
  { name: '変更前の金額', required: false, kind: 'money' },
  { name: '変更後の金額', required: false, kind: 'money' },
];

/** お客様1人の契約の値（数値セル・日付セルで入れる、いちばんふつうの形） */
export const ONE = {
  'お客様名1': '山田 太郎',
  'ふりがな1': 'やまだ たろう',
  '住所': '東京都架空区見本町1-2-3',
  '電話': '000-0000-0000',
  '建築地の住所': '架空県試験市サンプル町4-5',
  '地番': '123番4',
  '商品名': 'ダミープランA',
  '担当者名': '試験 一郎',
  '契約日': { date: '2026-12-10' },
  '契約金額 税抜': { n: 30000000 },
  '消費税': { n: 3000000 },
  '契約金額 税込': { n: 33000000 },
  '申込金': { n: 100000 },
  '契約金': { n: 3200000 },
  '中間金': { n: 14850000 },
  '残金': { n: 14850000 },
};

export const TWO = {
  ...ONE,
  'お客様名2': '山田 花子',
  'ふりがな2': 'やまだ はなこ',
  // リッチテキスト（途中で太字）の住所
  '住所': { rich: [{ t: '東京都架空区' }, { t: '見本町1-2-3', b: true }] },
  // 日付を文字で入れる形
  '契約日': '2026-12-10',
  // 入力シートの中の数式（保存されている計算結果を読む）
  '契約金額 税込': { f: 'B16+B17', n: 33000000 },
};

export const CHANGE = {
  ...ONE,
  '変更契約日': { date: '2027-03-15', s: 'dateBuiltin' },
  '変更前の金額': { n: 33000000 },
  '変更後の金額': { n: 34100000 },
};

const HEADER_ROW = 4; // 1行目: 題、2行目: 書き方、3行目: 空、4行目: 見出し

function defaultStyle(kind) {
  return kind === 'money' ? 'money' : kind === 'date' ? 'dateSlash' : 'text';
}

/**
 * 入力シートを作る。
 * values: { 項目名: 値 }。値は ooxml.mjs のセルの書き方（文字はそのまま文字セル）。
 * opts.items: 項目の並びを変えるとき。opts.extraRows: 末尾に足す行 [{ name, value, required }]
 */
export function inputSheet(values = {}, opts = {}) {
  const items = opts.items ?? ITEMS;
  const cells = {
    A1: { v: '入力シート（お客様ごとにコピーして使います）', s: 'title' },
    A2: {
      v: '★の項目は必ず入れてください。金額は数字とカンマだけ（例: 33,000,000）、日付は 2026/12/10 の形で入れてください。項目を足すときは行を1つ足します。',
      s: 'note',
    },
  };
  if (!opts.noHeader) {
    cells[`A${HEADER_ROW}`] = { v: '項目名', s: 'bold' };
    cells[`B${HEADER_ROW}`] = { v: '値', s: 'bold' };
    cells[`C${HEADER_ROW}`] = { v: '必須', s: 'bold' };
  }
  const rows = [...items.map((it) => ({ ...it, value: values[it.name] })), ...(opts.extraRows ?? [])];
  rows.forEach((it, i) => {
    const r = HEADER_ROW + 1 + i;
    cells[`A${r}`] = { v: it.name, s: 'border' };
    const style = defaultStyle(it.kind ?? 'text');
    const v = it.value;
    if (v === undefined || v === null) cells[`B${r}`] = { s: style };
    else if (typeof v === 'string') cells[`B${r}`] = { v, s: 'text' };
    else cells[`B${r}`] = { s: style, ...v };
    cells[`C${r}`] = it.required ? { v: '★', s: 'border' } : { s: 'border' };
  });
  return buildXlsx({
    date1904: !!opts.date1904,
    sheets: [
      {
        name: '入力シート',
        cols: [
          [1, 1, 20],
          [2, 2, 36],
          [3, 3, 7],
        ],
        merges: ['A1:C1', 'A2:C2'],
        rowHeights: { 2: 48 },
        cells,
      },
    ],
  });
}

/** 入力シートで、行番号を項目名から求める（数式の参照に使う） */
export function rowOf(name, items = ITEMS) {
  return HEADER_ROW + 1 + items.findIndex((it) => it.name === name);
}

// TWO の数式 B16+B17 が「契約金額 税抜」+「消費税」を指すことを念のため確かめる
if (rowOf('契約金額 税抜') !== 16 || rowOf('消費税') !== 17) throw new Error('fixtures: 入力シートの行の位置がずれています');

// ---------------------------------------------------------------- ひな形（Excel）

/** 電子契約承諾書.xlsx（小さいExcel）。セル全体の目印と文中の目印、罫線・結合・太字・数式・印刷範囲・表示形式 */
export function tplShodakusho() {
  return buildXlsx({
    sheets: [
      {
        name: '承諾書',
        cols: [
          [1, 1, 16],
          [2, 4, 20],
        ],
        merges: ['A1:D1', 'B5:D5', 'B6:D6', 'A13:D13'],
        rowHeights: { 13: 60 },
        printArea: '$A$1:$D$15',
        cells: {
          A1: { v: '電子契約承諾書', s: 'title' },
          A3: { v: 'お客様名', s: 'bold' },
          B3: { v: '{{お客様名1}}', s: 'border' },
          C3: { v: '{{お客様名2}}', s: 'border' },
          D3: { s: 'border' },
          A4: { v: 'ふりがな', s: 'bold' },
          B4: { v: '{{ふりがな1}}', s: 'border' },
          C4: { v: '{{ふりがな2}}', s: 'border' },
          D4: { s: 'border' },
          A5: { v: '住所', s: 'bold' },
          B5: { v: '{{住所}}', s: 'border' },
          C5: { s: 'border' },
          D5: { s: 'border' },
          A6: { v: '建築地', s: 'bold' },
          B6: { v: '{{建築地の住所}}（地番 {{地番}}）', s: 'border' },
          C6: { s: 'border' },
          D6: { s: 'border' },
          A7: { v: '契約日', s: 'bold' },
          B7: { v: '{{契約日}}', s: 'dateJa' },
          A8: { v: '契約金額 税抜', s: 'bold' },
          B8: { v: '{{契約金額 税抜}}', s: 'money' },
          A9: { v: '消費税', s: 'bold' },
          B9: { v: '{{消費税}}', s: 'money' },
          A10: { v: '合計（数式）', s: 'bold' },
          B10: { f: 'B8+B9', n: 0, s: 'moneyYen' },
          A11: { v: '契約金額 税込', s: 'bold' },
          B11: { v: '{{契約金額 税込}}', s: 'money' },
          A13: {
            v: '私は、{{契約日}}付けの工事請負契約（契約金額 {{契約金額 税込}}円）を、電子契約で締結することを承諾します。',
            s: 'wrap',
          },
          B13: { s: 'wrap' },
          C13: { s: 'wrap' },
          D13: { s: 'wrap' },
          A15: { v: '担当', s: 'bold' },
          B15: { v: '{{担当者名}}', s: 'border' },
        },
      },
    ],
  });
}

/** 工事代金支払確認書 兼 変更契約書.xlsx（小さいExcel。変更前・変更後の金額を使う） */
export function tplShiharai() {
  return buildXlsx({
    sheets: [
      {
        name: '確認書',
        cols: [
          [1, 1, 16],
          [2, 2, 18],
          [3, 5, 14],
        ],
        merges: ['A1:E1', 'B3:C3', 'A17:E17', 'A18:E18'],
        printArea: '$A$1:$E$18',
        cells: {
          A1: { v: '工事代金支払確認書 兼 変更契約書', s: 'title' },
          A3: { v: 'お客様名', s: 'bold' },
          B3: { v: '{{お客様名1}} 様', s: 'border' },
          C3: { s: 'border' },
          D3: { v: '契約日', s: 'bold' },
          E3: { v: '{{契約日}}', s: 'dateSlash' },
          A4: { v: '変更契約日', s: 'bold' },
          B4: { v: '{{変更契約日}}', s: 'dateJa' },
          A6: { v: '支払区分', s: 'bold' },
          B6: { v: '金額', s: 'bold' },
          C6: { v: '備考', s: 'bold' },
          A7: { v: '申込金', s: 'border' },
          B7: { v: '{{申込金}}', s: 'money' },
          C7: { s: 'border' },
          A8: { v: '契約金', s: 'border' },
          B8: { v: '{{契約金}}', s: 'money' },
          C8: { s: 'border' },
          A9: { v: '中間金', s: 'border' },
          B9: { v: '{{中間金}}', s: 'money' },
          C9: { s: 'border' },
          A10: { v: '残金', s: 'border' },
          B10: { v: '{{残金}}', s: 'money' },
          C10: { s: 'border' },
          A11: { v: '合計', s: 'bold' },
          B11: { f: 'SUM(B7:B10)', n: 0, s: 'moneyYen' },
          C11: { s: 'border' },
          A13: { v: '変更前の金額', s: 'bold' },
          B13: { v: '{{変更前の金額}}', s: 'money' },
          A14: { v: '変更後の金額', s: 'bold' },
          B14: { v: '{{変更後の金額}}', s: 'money' },
          A15: { v: '増減', s: 'bold' },
          B15: { f: 'B14-B13', n: 0, s: 'moneyYen' },
          A17: { v: '変更前 {{変更前の金額}}円 → 変更後 {{変更後の金額}}円（{{変更契約日}} 変更）', s: 'border' },
          A18: { v: '契約金額（税込） {{契約金額 税込}}円', s: 'border' },
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- ひな形（Word）

/** 契約前メモ.docx。表と太字。目印が途中で分かれているもの・全角空白・前後の空白・proofErr を含む */
export function tplMemo() {
  const cell = (...runs) => wp(runs);
  const body = [
    wp([wr('契約前メモ', { b: true })], { center: true }),
    // 「{{お客」（太字）と「様名1}}」に分かれた目印
    wp([wr('お客様: '), wr('{{お客', { b: true }), wr('様名1}}'), wr(' 様（'), wr('{{ふりがな1}}'), wr('）')]),
    wp([wr('2人目: {{お客様名2}}（{{ふりがな2}}）')]),
    wtbl(
      [
        [cell(wr('項目', { b: true })), cell(wr('内容', { b: true }))],
        // 「{{」「商品名」「}}」の3つに分かれた目印
        [cell(wr('商品名')), cell(wr('{{'), wr('商品名'), wr('}}'))],
        [cell(wr('契約日')), cell(wr('{{契約日}}'))],
        [cell(wr('契約金額（税込）')), cell(wr('{{契約金額 税込}}'), wr('円'))],
        // 目印の間に proofErr（Word が実際によく入れる）
        [cell(wr('契約金額（税抜）')), cell(wr('{{契約'), '<w:proofErr w:type="spellStart"/>', wr('金額 税抜}}円'), '<w:proofErr w:type="spellEnd"/>')],
        [cell(wr('建築地')), cell(wr('{{建築地の住所}} {{地番}}'))],
        [cell(wr('担当者')), cell(wr('{{ 担当者名 }}'))],
      ],
      [2400, 6000],
    ),
    // 全角の空白が入った目印（{{契約金額 税込}} と同じとみなす）
    wp([wr('消費税込みの金額は {{契約金額　税込}}円 です。')]),
    wp([wr('上記の内容を確認しました。', { b: true })]),
  ].join('');
  return buildDocx({ body });
}

// ---------------------------------------------------------------- エラー確認用のひな形

export function tplTypo() {
  return buildXlsx({
    sheets: [
      {
        name: 'Sheet1',
        cols: [[1, 2, 20]],
        printArea: '$A$1:$B$3',
        cells: {
          A1: { v: '打ち間違いの確認', s: 'title' },
          A2: { v: 'お客様名', s: 'bold' },
          B2: { v: '{{顧客命}}', s: 'border' },
          A3: { v: '契約日', s: 'bold' },
          B3: { v: '{{契約日}}', s: 'dateJa' },
        },
      },
    ],
  });
}

export function tplUnclosedDocx() {
  const body = [
    wp([wr('閉じていない目印の確認', { b: true })]),
    wp([wr('お客様: {{お客様名1 様')]),
    wp([wr('契約日: {{契約日}}')]),
  ].join('');
  return buildDocx({ body });
}

export function tplFullwidthXlsx() {
  return buildXlsx({
    sheets: [
      {
        name: 'Sheet1',
        cols: [[1, 2, 20]],
        cells: {
          A1: { v: '全角の目印の確認', s: 'title' },
          A2: { v: '住所', s: 'bold' },
          B2: { v: '｛｛住所｝｝', s: 'border' },
          A3: { v: 'お客様名', s: 'bold' },
          B3: { v: '{{お客様名1}}', s: 'border' },
        },
      },
    ],
  });
}

export function tplNoMarkers() {
  return buildDocx({ body: [wp([wr('目印のない書類', { b: true })]), wp([wr('この書類には目印がありません。')])].join('') });
}

/** 図形（テキストボックス）の中だけに {{担当者名}} があるExcel。セルには {{お客様名1}} */
export function tplShape() {
  return buildXlsx({
    sheets: [
      {
        name: 'Sheet1',
        cols: [[1, 2, 20]],
        shapeText: '担当: {{担当者名}}',
        cells: {
          A1: { v: '図形の中の目印の確認', s: 'title' },
          A2: { v: 'お客様名', s: 'bold' },
          B2: { v: '{{お客様名1}}', s: 'border' },
        },
      },
    ],
  });
}

/** ヘッダーの中だけに {{担当者名}} があるWord。本文には {{お客様名1}} */
export function tplHeaderDocx() {
  return buildDocx({
    body: wp([wr('お客様: {{お客様名1}} 様')]),
    header: wp([wr('担当: {{担当者名}}')]),
  });
}

/** 中身のないダミー（.xls / .doc / ~$ の一時ファイル）。開けない bytes */
export function dummyBinary(label) {
  const head = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // 古いOffice形式の先頭の印
  return new Uint8Array([...head, ...new TextEncoder().encode(`dummy ${label}`)]);
}

// ---------------------------------------------------------------- 一覧

const TPL = 'sample-data/ひな形';
const ERR = 'sample-data/ひな形_エラー確認';
const IN = 'sample-data/入力シート';

const without = (obj, key) => {
  const o = { ...obj };
  delete o[key];
  return o;
};
const withTotal = (v) => ({ ...ONE, '契約金額 税込': v });
const withDate = (v) => ({ ...ONE, '契約日': v });

/** すべてのダミー。path はプロダクトのフォルダからの位置 */
export const FIXTURES = [
  // 配布用の空の入力シート
  { path: '入力シート.xlsx', build: () => inputSheet({}) },

  // ひな形（仮の3枚）
  { path: `${TPL}/電子契約承諾書.xlsx`, build: tplShodakusho },
  { path: `${TPL}/工事代金支払確認書 兼 変更契約書.xlsx`, build: tplShiharai },
  { path: `${TPL}/契約前メモ.docx`, build: tplMemo },

  // 入力シート（ふつう）
  { path: `${IN}/1人.xlsx`, build: () => inputSheet(ONE) },
  { path: `${IN}/2人.xlsx`, build: () => inputSheet(TWO) },
  { path: `${IN}/変更契約.xlsx`, build: () => inputSheet(CHANGE) },

  // 受け付け方（金額は「契約金額 税込」、日付は「契約日」を変える）
  { path: `${IN}/受け付け方/受け付ける_金額_数値セル.xlsx`, build: () => inputSheet(withTotal({ n: 33000000 })) },
  { path: `${IN}/受け付け方/受け付ける_金額_カンマの文字.xlsx`, build: () => inputSheet(withTotal('33,000,000')) },
  { path: `${IN}/受け付け方/受け付ける_金額_全角数字.xlsx`, build: () => inputSheet(withTotal('３３，０００，０００')) },
  { path: `${IN}/受け付け方/止まる_金額_3000万円.xlsx`, build: () => inputSheet(withTotal('3000万円')) },
  { path: `${IN}/受け付け方/止まる_金額_円記号.xlsx`, build: () => inputSheet(withTotal('¥30,000,000')) },
  { path: `${IN}/受け付け方/止まる_金額_マイナス.xlsx`, build: () => inputSheet(withTotal('-100')) },
  { path: `${IN}/受け付け方/止まる_金額_小数.xlsx`, build: () => inputSheet(withTotal('100.5')) },
  { path: `${IN}/受け付け方/受け付ける_日付_日付セル.xlsx`, build: () => inputSheet(withDate({ date: '2026-12-10' })) },
  { path: `${IN}/受け付け方/受け付ける_日付_ハイフン.xlsx`, build: () => inputSheet(withDate('2026-12-10')) },
  { path: `${IN}/受け付け方/受け付ける_日付_スラッシュ.xlsx`, build: () => inputSheet(withDate('2026/12/10')) },
  { path: `${IN}/受け付け方/止まる_日付_12月10日.xlsx`, build: () => inputSheet(withDate('12月10日')) },

  // 入力シートのエラー確認用
  { path: `${IN}/エラー確認/必須が空.xlsx`, build: () => inputSheet(without(ONE, 'お客様名1')) },
  { path: `${IN}/エラー確認/使えない文字.xlsx`, build: () => inputSheet({ ...ONE, 'お客様名1': '山田/太郎' }) },
  { path: `${IN}/エラー確認/入力シートでない.xlsx`, build: () => inputSheet(ONE, { noHeader: true }) },
  {
    path: `${IN}/エラー確認/同じ項目が2行.xlsx`,
    build: () => inputSheet(ONE, { extraRows: [{ name: '住所', value: '架空県別の町9-9', required: false }] }),
  },
  {
    path: `${IN}/エラー確認/契約日の行がない.xlsx`,
    build: () => inputSheet(ONE, { items: ITEMS.filter((it) => it.name !== '契約日') }),
  },

  // ひな形のエラー確認用（フォルダごとに1つの場面。ひな形フォルダとして選んで使う）
  { path: `${ERR}/1_打ち間違い/打ち間違い.xlsx`, build: tplTypo },
  { path: `${ERR}/2_閉じていない・全角/閉じていない.docx`, build: tplUnclosedDocx },
  { path: `${ERR}/2_閉じていない・全角/全角.xlsx`, build: tplFullwidthXlsx },
  { path: `${ERR}/3_対象外の形式/電子契約承諾書.xlsx`, build: tplShodakusho },
  { path: `${ERR}/3_対象外の形式/工事代金支払確認書 兼 変更契約書.xlsx`, build: tplShiharai },
  { path: `${ERR}/3_対象外の形式/契約前メモ.docx`, build: tplMemo },
  { path: `${ERR}/3_対象外の形式/重要事項説明書.xls`, build: async () => dummyBinary('xls') },
  { path: `${ERR}/3_対象外の形式/契約解除合意書.doc`, build: async () => dummyBinary('doc') },
  { path: `${ERR}/3_対象外の形式/~$契約前メモ.docx`, build: async () => dummyBinary('lock') },
  { path: `${ERR}/4_目印なし/目印なし.docx`, build: tplNoMarkers },
  { path: `${ERR}/5_図形の中の目印/図形の中の目印.xlsx`, build: tplShape },
  { path: `${ERR}/5_図形の中の目印/ヘッダーの中の目印.docx`, build: tplHeaderDocx },
];
