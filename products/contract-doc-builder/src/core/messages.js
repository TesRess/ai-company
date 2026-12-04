// 問題・注意の文言（デザイナーの「エラー・注意・空っぽのときの表示」の表の文をここに集める）。
// 画面は Problem の message と next をそのまま出す（→ の後が next）。

// 要点に使う項目名
export const ITEM_CUSTOMER1 = 'お客様名1';
export const ITEM_CUSTOMER2 = 'お客様名2';
export const ITEM_CONTRACT_DATE = '契約日';
export const ITEM_CHANGE_DATE = '変更契約日';
export const ITEM_TOTAL_WITH_TAX = '契約金額 税込';

// 入力シートに行がなければ止める項目
export const ESSENTIAL_ITEMS = [ITEM_CUSTOMER1, ITEM_CONTRACT_DATE, ITEM_TOTAL_WITH_TAX];

export const FILENAME_CHARS_HELP = '（使えない文字: \\ / : * ? " < > |）';

function msgProblem(level, code, message, next, extra) {
  return Object.assign({ level, code, message, next }, extra || {});
}

export const MSG = {
  inputUnreadable(fileName) {
    return msgProblem('error', 'input-unreadable',
      `「${fileName}」を入力シートとして読めませんでした。`,
      'ツールと一緒に渡した「入力シート.xlsx」をコピーして使ってください。',
      { file: fileName });
  },
  inputMissingRow(item) {
    return msgProblem('error', 'input-missing-row',
      `入力シートに「${item}」の行がありません。`,
      'ツールと一緒に渡した「入力シート.xlsx」と見比べて行を足し、上書き保存してから、もう一度選んでください。',
      { item });
  },
  inputDuplicateItem(item, rows) {
    return msgProblem('error', 'input-duplicate-item',
      `入力シートに「${item}」の行が2つ以上あります（${rows.join('行目と')}行目）。`,
      '1つにまとめて上書き保存し、もう一度選んでください。',
      { item });
  },
  requiredEmpty(item) {
    return msgProblem('error', 'required-empty',
      `入力シートの「${item}」が空です。`,
      '入力シートに入れて上書き保存し、もう一度選んでください。',
      { item });
  },
  moneyFormat(item, rawText) {
    return msgProblem('error', 'money-format',
      `「${item}」の「${rawText}」は使えません。`,
      '数字とカンマだけ（例: 33,000,000）にしてください。「万」「円」「¥」、小数点、マイナスは使えません。',
      { item });
  },
  dateFormat(item, rawText) {
    return msgProblem('error', 'date-format',
      `「${item}」の「${rawText}」は使えません。`,
      '2026-12-10 または 2026/12/10 の形にしてください。',
      { item });
  },
  filenameCharsItem(item, value, chars) {
    return msgProblem('error', 'filename-chars',
      `「${item}」の「${value}」には、ファイル名に使えない文字「${chars.join('')}」が入っています。`,
      `入力シートで取り除いてください。${FILENAME_CHARS_HELP}`,
      { item });
  },
  filenameCharsTitle(fileName, title, chars) {
    return msgProblem('error', 'filename-chars',
      `書類名「${title}」には、ファイル名に使えない文字「${chars.join('')}」が入っています。`,
      `ひな形のファイル名から取り除いてください。${FILENAME_CHARS_HELP}`,
      { file: fileName });
  },
  templateFolderEmpty(folderName) {
    const where = folderName ? `「${folderName}」フォルダ` : 'ひな形フォルダ';
    return msgProblem('error', 'template-folder-empty',
      `${where}に、使えるひな形（.xlsx / .docx）がありません。`,
      '目印を入れたひな形のコピーをこのフォルダに入れるか、別のフォルダを選んでください。');
  },
  templateUnreadable(fileName) {
    return msgProblem('error', 'template-unreadable',
      `「${fileName}」をひな形として開けませんでした。`,
      'Excel / Word で開けるか確かめ、.xlsx / .docx で保存し直してください。要らなければチェックを外してください。',
      { file: fileName });
  },
  markerUnknown(fileName, title, marker) {
    return msgProblem('error', 'marker-unknown',
      `「${title}」の目印 {{${marker}}} は、入力シートにない項目です。`,
      'ひな形の目印の打ち間違いを直すか、入力シートに行を足してください。',
      { file: fileName, marker: `{{${marker}}}` });
  },
  markerUnclosed(fileName, title, text) {
    return msgProblem('error', 'marker-unclosed',
      `「${title}」の目印「${text}」が閉じていません。`,
      'ひな形を開いて、最後に }} を付けてください。',
      { file: fileName, marker: text });
  },
  markerFullwidth(fileName, title, text) {
    return msgProblem('error', 'marker-fullwidth',
      `「${title}」の目印「${text}」が全角です。`,
      '半角の {{ }} に直してください。',
      { file: fileName, marker: text });
  },
  noMarkers(fileName, title) {
    return msgProblem('warning', 'no-markers',
      `「${title}」には目印が1つもありません。`,
      'このまま作ると、ひな形と同じ中身で保存されます。要らなければチェックを外してください。',
      { file: fileName });
  },
  unsupportedFormat(fileName) {
    return msgProblem('warning', 'unsupported-format',
      `「${fileName}」はこの形式は使えません。`,
      '.xlsx / .docx で保存し直してください。（このファイルは作りません）',
      { file: fileName });
  },
  // atCreate: 「作成する」を押したあとに見つかったとき（1枚も保存していない）
  sameName(names, atCreate) {
    const head = atCreate
      ? '保存先に同じ名前のファイルがあるため、1枚も保存していません。'
      : '保存先に同じ名前のファイルがあります。';
    return msgProblem('error', 'same-name',
      `${head}ぶつかったファイル: ${names.join('、')}`,
      '変更契約なら入力シートに「変更契約日」を入れてください。作り直すなら、古いファイルを別のフォルダへ移してから、もう一度「作成する」を押してください。',
      names.length === 1 ? { file: names[0] } : {});
  },
  noneChecked() {
    return msgProblem('error', 'none-checked',
      '作る書類を1つ以上選んでください。',
      '');
  },
  saveFailed(written) {
    const part = written && written.length
      ? `途中まで保存したファイル: ${written.join('、')}`
      : '';
    return msgProblem('error', 'save-failed',
      `保存できませんでした。${part}`,
      written && written.length
        ? '途中まで保存したファイルを別のフォルダへ移すか、保存先フォルダを「変える」で選び直して、もう一度「作成する」を押してください。'
        : '保存先フォルダを「変える」で選び直して、もう一度「作成する」を押してください。');
  },
  leftover(outputName, marker) {
    return msgProblem('warning', 'leftover',
      `「${outputName}」に ${marker} が残っています。`,
      '書類を開いて手で直してください。図形や枠の中の目印は置き換わりません。',
      { file: outputName, marker });
  },
};
