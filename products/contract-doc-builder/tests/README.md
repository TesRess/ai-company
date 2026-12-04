# テスト（qa）

```
npm run fixtures   # sample-data/ と 入力シート.xlsx を作り直す（tests/make-fixtures.mjs）
npm test           # 自動テスト（node --test "tests/*.test.mjs"）
npm run build      # build.test.mjs は、まとめたHTMLを見るので先に build しておく
```

- ダミーの中身は `helpers/fixtures.mjs`、.xlsx/.docx の組み立ては `helpers/ooxml.mjs`。テストはダミーを**メモリの中で**作るので、`sample-data/` が無くても動く（`fixtures.test.mjs` だけは `sample-data/` が最新かを見る）。
- `src/core` の関数は `helpers/core.mjs` が集める。まだ無い関数を使うテストは「まだ動かせない: …がありません」で失敗する。
- 保存先の差し替えは `helpers/memory-saver.mjs` の `makeMemorySaver({ existing, kind, label, fail })`。
- 氏名・住所・電話はすべて架空。実データ・会社のひな形は使わない。

## sample-data の並び

| 場所 | 中身 |
|---|---|
| `ひな形/` | 仮の3枚（電子契約承諾書.xlsx、工事代金支払確認書 兼 変更契約書.xlsx、契約前メモ.docx） |
| `入力シート/` | 1人.xlsx、2人.xlsx、変更契約.xlsx |
| `入力シート/受け付け方/` | `受け付ける_…` と `止まる_…`（金額は「契約金額 税込」、日付は「契約日」だけを変えたもの） |
| `入力シート/エラー確認/` | 必須が空、使えない文字（山田/太郎）、入力シートでない、同じ項目が2行、契約日の行がない |
| `ひな形_エラー確認/1_打ち間違い/` ほか | 場面ごとに1フォルダ。**ひな形フォルダとしてそのフォルダを選ぶ**。`3_対象外の形式/` は仮の3枚 + .xls + .doc + `~$` |

## 完成の条件 → どこで確かめるか

「自動」は `npm test` のテスト名（ファイル: テスト名の頭）。「手」はオーナーが確認表で確かめる部分。

| # | 完成の条件 | 自動 | 手で確かめること |
|---|---|---|---|
| 1 | HTMLをダブルクリックで開ける・ネットなしで動く | build.test: 外部の読み込み・通信がない／JSZip が中に入っている | 会社のパソコンでダブルクリック、ネットを切って開く |
| 2 | 1人のダミーで3枚が「<書類名> 山田 太郎様 20261210 v1」の名前、目印がすべて置き換わる | create.test: 作成(1人)／validate.test: validate(1人) | 保存先の名前を見て、開く |
| 3 | 罫線・結合セル・太字・数式・印刷範囲がひな形と同じ | fill-xlsx.test: 書き換えてよいパート以外は1バイトも変わらない／シートの中も…変わらない、fill-docx.test: 表の罫線・太字／document.xml 以外 | ひな形と並べて見比べる、印刷プレビュー |
| 4 | セル全体の金額は数値・日付は日付、表示形式はそのまま | fill-xlsx.test: セル全体が金額の目印／日付の目印 | 「合計（数式）」の欄が数字で出る（`#VALUE!` にならない） |
| 5 | 開くと数式が再計算されている | fill-xlsx.test: fullCalcOnLoad | 合計の欄が 33,000,000円 になっている |
| 6 | 文中は「30,000,000」「2026年12月10日」 | fill-xlsx.test: 文字と一緒のセル、fill-docx.test: 途中で分かれた目印も… | 契約前メモと承諾書の文を読む |
| 7 | 金額・日付の受け付ける／止まる | accept.test（全部） | `入力シート/受け付け方/` を1つずつ選ぶ |
| 8 | 2人なら2人目も入る、1人なら空欄でエラーなし | create.test: 作成(2人)／作成(1人)、fill-xlsx.test: 2人／空の欄、fill-docx.test: 2人目の欄は空欄 | 2人.xlsx と 1人.xlsx で作る |
| 9 | 変更契約でチェックを1枚外すと、その書類だけ・日付は20270315・変更前後の金額 | create.test: 作成(変更契約)、validate.test: validate(変更契約)、fill-xlsx.test: 変更前・変更後 | 変更契約.xlsx で電子契約承諾書を外して作る |
| 10 | 確認画面に書類ごとの目印の一覧 | validate.test: validate(1人)（Doc.markers）、templates.test: scanTemplate | 画面に出ているか |
| 11 | 必須が空・打ち間違い・閉じていない・使えない文字で、項目名やファイル名つきの赤、ボタンが押せない | validate.test: required-empty／marker-unknown／marker-unclosed・fullwidth／filename-chars（canCreate=false） | 画面の赤い文とボタン |
| 12 | .xls/.doc は「この形式は使えません」、ほかは作れる。`~$` は出ない | templates.test: classifyFiles、validate.test: unsupported-format、create.test: 対象外の形式は作らない | `ひな形_エラー確認/3_対象外の形式/` を選ぶ |
| 13 | 目印が残ると作成後に黄色で、どのファイルのどの目印か | leftovers.test（全部）、create.test: 図形の中に目印が残る書類 | `5_図形の中の目印/` で作る |
| 14 | 同じ保存先でもう一度作ると、ぶつかった名前と次にすること、1枚も書かれない | create.test: 同名が1つでもあれば…／もう一度作ると…、validate.test: same-name | 保存先のファイル数と更新日時が変わらない |
| 15 | ZIPのとき、ZIP1つ・「ダウンロードフォルダで展開してください」・3枚入り | create.test: 作成(ZIP)、makeZip、build.test: 作成後の決まった文がある | フォルダ選択のないブラウザで（または1日目の結果しだい） |
| 16 | 作成後、ひな形と入力シートが変わらない | create.test: 作成後もひな形と入力シートの bytes は変わらない、fill-*.test: 渡された bytes を変えない | 更新日時が変わらない |
| 17 | 書類を自分で増やせる | create.test: 書類を増やす、input-sheet.test: 項目を1行足す | 説明書の手順どおりにオーナーが1人で |
| 18 | 作成後に「出力した書類は、開いて内容を確かめてから使ってください」 | build.test: 作成後の決まった文がある（HTMLに文があるかだけ） | 作成後の画面に出る |

自動テストで見られないもの: 画面の表示そのもの（色・ボタンが押せないこと・作成後の欄）、本物のフォルダ選択と許可、会社の Excel / Word で開いたときの見た目。これらは README の確認表で手で確かめる。
