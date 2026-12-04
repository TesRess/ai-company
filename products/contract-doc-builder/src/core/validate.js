// buildValues / validate（同期。チェックを切り替えたら、もう一度呼ぶ）
import { acceptValue, normalizeItemName } from './values.js';
import { findBadFilenameChars, makeOutputName, makeZipName, dateForFileName, fileNameKey } from './naming.js';
import { MSG, ITEM_CUSTOMER1, ITEM_CUSTOMER2, ITEM_CONTRACT_DATE, ITEM_CHANGE_DATE, ITEM_TOTAL_WITH_TAX } from './messages.js';

// Values = { [項目名]: { kind: 'text'|'money'|'date'|'empty', text, number?, date? } }
// 形の誤りがある項目は { kind: 'empty', text: '', invalid: true }（validate が赤にするので、そのまま作られることはない）
export function buildValues(input) {
  const values = {};
  if (!input || !input.items) return values;
  for (const item of input.items) {
    if (Object.prototype.hasOwnProperty.call(values, item.name)) continue;
    const r = acceptValue(item.name, item.raw);
    values[item.name] = r.ok ? r.value : { kind: 'empty', text: '', invalid: true };
  }
  return values;
}

function validateItemProblems(input) {
  const problems = [];
  if (!input || !input.items) return problems;
  for (const item of input.items) {
    const r = acceptValue(item.name, item.raw);
    if (!r.ok) {
      problems.push(r.code === 'money-format' ? MSG.moneyFormat(item.name, r.rawText) : MSG.dateFormat(item.name, r.rawText));
      continue;
    }
    if (item.required && r.value.kind === 'empty') problems.push(MSG.requiredEmpty(item.name));
  }
  return problems;
}

// validate(input, templates, options) → Validation
// options = { checked?: Set<fileName>, unsupported?: string[], templateFolderName?: string, existingNames?: Set<string>|null }
export function validate(input, templates, options) {
  const opts = options || {};
  const tpls = templates || [];
  const problems = [];
  const warnings = [];
  const inputOk = !!(input && input.ok);
  const values = inputOk ? buildValues(input) : {};

  // 入力シート全体の問題（どの書類にも関わるので常に数える）
  if (input && input.problems) for (const p of input.problems) problems.push(p);
  if (inputOk) for (const p of validateItemProblems(input)) problems.push(p);

  const val = (name) => (Object.prototype.hasOwnProperty.call(values, name) ? values[name] : null);
  const customer1 = val(ITEM_CUSTOMER1);
  const customer1Text = customer1 && customer1.kind === 'text' ? customer1.text : '';
  const customerBadChars = findBadFilenameChars(customer1Text);
  if (customerBadChars.length) problems.push(MSG.filenameCharsItem(ITEM_CUSTOMER1, customer1Text, customerBadChars));

  const dateOf = (name) => {
    const v = val(name);
    return v && v.kind === 'date' ? v.date : null;
  };
  const contractDate = dateOf(ITEM_CONTRACT_DATE);
  const changeDate = dateOf(ITEM_CHANGE_DATE);
  const dateForName = dateForFileName(changeDate || contractDate);
  const total = val(ITEM_TOTAL_WITH_TAX);
  const customers = [ITEM_CUSTOMER1, ITEM_CUSTOMER2]
    .map((n) => val(n))
    .filter((v) => v && v.kind !== 'empty' && v.text !== '')
    .map((v) => v.text);
  const canName = customer1Text !== '' && customerBadChars.length === 0 && dateForName !== null;

  // 書類ごと
  const itemNames = new Set(inputOk ? input.items.map((it) => normalizeItemName(it.name)) : []);
  const existingKeys = opts.existingNames ? new Set(Array.from(opts.existingNames, fileNameKey)) : null;
  const docs = tpls.map((t) => {
    const checked = opts.checked ? opts.checked.has(t.fileName) : true;
    const titleBad = findBadFilenameChars(t.title);
    const outputName = canName && titleBad.length === 0 ? makeOutputName(t.title, customer1Text, dateForName, t.ext) : null;
    const docProblems = [];
    const docWarnings = [];
    if (t.readError) {
      docProblems.push(MSG.templateUnreadable(t.fileName));
    } else {
      if (titleBad.length) docProblems.push(MSG.filenameCharsTitle(t.fileName, t.title, titleBad));
      if (inputOk) {
        for (const m of t.markers) {
          if (!itemNames.has(m)) docProblems.push(MSG.markerUnknown(t.fileName, t.title, m));
        }
      }
      for (const b of t.badMarkers) {
        docProblems.push(b.reason === 'fullwidth'
          ? MSG.markerFullwidth(t.fileName, t.title, b.text)
          : MSG.markerUnclosed(t.fileName, t.title, b.text));
      }
      if (!t.markers.length && !t.badMarkers.length) docWarnings.push(MSG.noMarkers(t.fileName, t.title));
    }
    if (outputName && existingKeys && existingKeys.has(fileNameKey(outputName))) {
      docProblems.push(MSG.sameName([outputName], false));
    }
    return {
      fileName: t.fileName, title: t.title, ext: t.ext, outputName, checked,
      markers: t.markers.slice(), problems: docProblems, warnings: docWarnings,
    };
  });

  if (!tpls.length) problems.push(MSG.templateFolderEmpty(opts.templateFolderName));
  for (const d of docs) {
    if (!d.checked) continue;
    for (const p of d.problems) problems.push(p);
    for (const w of d.warnings) warnings.push(w);
  }
  for (const f of opts.unsupported || []) warnings.push(MSG.unsupportedFormat(f));

  const checkedCount = docs.filter((d) => d.checked).length;
  if (tpls.length && checkedCount === 0) problems.push(MSG.noneChecked());

  return {
    canCreate: inputOk && problems.length === 0 && checkedCount > 0,
    problems,
    warnings,
    summary: {
      customers,
      contractDate,
      changeDate,
      totalWithTax: total && total.kind === 'money' ? total.number : null,
    },
    dateForName,
    zipName: canName ? makeZipName(customer1Text, dateForName) : null,
    docs,
    checkedCount,
    values,
  };
}
