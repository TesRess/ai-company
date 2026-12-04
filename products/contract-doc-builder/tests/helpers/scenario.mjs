// テストでよく使う準備（qa）。ダミーはメモリの中で作る（sample-data/ が無くても動く）。
import { need } from './core.mjs';
import * as F from './fixtures.mjs';

export const MAIN_TEMPLATES = [
  ['電子契約承諾書.xlsx', F.tplShodakusho],
  ['工事代金支払確認書 兼 変更契約書.xlsx', F.tplShiharai],
  ['契約前メモ.docx', F.tplMemo],
];

export const NAMES_20261210 = [
  '電子契約承諾書 山田 太郎様 20261210 v1.xlsx',
  '工事代金支払確認書 兼 変更契約書 山田 太郎様 20261210 v1.xlsx',
  '契約前メモ 山田 太郎様 20261210 v1.docx',
];

/** 入力シートを読む。values は fixtures の ONE/TWO/CHANGE など、opts は inputSheet の opts */
export async function readInput(values = F.ONE, opts = {}, fileName = '入力シート_テスト.xlsx') {
  const { readInputSheet } = need('readInputSheet');
  return readInputSheet(await F.inputSheet(values, opts), fileName);
}

/** [[ファイル名, build]] → Template[] */
export async function scanAll(list = MAIN_TEMPLATES) {
  const { scanTemplate } = need('scanTemplate');
  return Promise.all(list.map(async ([name, build]) => scanTemplate(await build(), name)));
}

/** 入力シートとひな形を読んで validate まで */
export async function prepare({ values = F.ONE, inputOpts = {}, templates = MAIN_TEMPLATES, options = {} } = {}) {
  const { validate } = need('validate');
  const input = await readInput(values, inputOpts);
  const tpls = await scanAll(templates);
  const validation = validate(input, tpls, options);
  return { input, templates: tpls, validation };
}

/** 赤と黄色をまとめた一覧（Validation か CreateResult か InputSheet） */
export function allProblems(...xs) {
  return xs.flatMap((x) => [...(x?.problems ?? []), ...(x?.warnings ?? [])]);
}

/** 問題の中身を1つの文字にする（項目名やファイル名が含まれるかを見るため） */
export function problemText(p) {
  return [p.message, p.next, p.file, p.item, p.marker].filter(Boolean).join(' ');
}

export function byCode(list, code) {
  return list.filter((p) => p.code === code);
}
