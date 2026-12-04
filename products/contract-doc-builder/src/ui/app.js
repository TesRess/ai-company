// 画面の組み立てと操作。1画面（① 置く → ② 確認 → ③ 作成 → 作成後）。
// 問題・注意の文は core が作る（Problem の message と next をそのまま出す）。
// 画面側で書く文は、灰色の案内・作成後の決まった文・ZIP の展開の案内・フォルダの許可まわりだけ。
// build で1つの <script> にまとまるので、いちばん外側の名前は ui で始める（init だけは約束どおり）。

import { readInputSheet } from '../core/input-sheet.js';
import { classifyFiles, scanTemplate } from '../core/templates.js';
import { validate } from '../core/validate.js';
import { createDocuments } from '../core/create.js';
import { formatMoney, formatDateJa } from '../core/values.js';
import { canPickFolders, rememberFolder, recallFolder, checkPermission, askPermission, pickTemplateFolder, pickSaveFolder, listTemplateNames, readTemplateBytes, readFileBytes, makeFolderSaver, makeZipSaver } from './pickers.js';

const uiMarkersShown = 4; // 目印は最初の4つを出し、残りは「すべて見る」

const uiState = {
  folderMode: false, // true = 保存先フォルダに保存 / false = ZIP をダウンロード
  inputFile: null,
  input: null, // InputSheet
  templateSource: null, // { kind: 'handle', name, handle } | { kind: 'files', name, files }
  templateNeedsPermission: false,
  templatePermissionDenied: false,
  saveHandle: null,
  templates: [],
  unsupported: [],
  checked: new Set(),
  existingNames: null,
  validation: null,
  loading: false,
  loadToken: 0,
  loadErrors: [], // 画面で作る赤（フォルダが開けないなど）: { message, next }
  createErrors: [], // ③ の下に出す赤（保存の許可がないなど）
  creating: false,
  result: null, // CreateResult
  createdOnce: false,
};

const uiEls = {};

// ---- 小さな道具 ----

function uiEl(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, String(v));
    }
  }
  for (const c of [].concat(children || [])) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function uiNormName(s) {
  return String(s || '').replace(/　/g, ' ').trim();
}

function uiFindItem(name) {
  if (!uiState.input || !Array.isArray(uiState.input.items)) return null;
  const want = uiNormName(name);
  return uiState.input.items.find((it) => uiNormName(it.name) === want) || null;
}

function uiItemIsEmpty(name) {
  const it = uiFindItem(name);
  return !it || !it.raw || it.raw.type === 'empty';
}

// 問題の一覧（・message → next）
function uiProblemList(problems) {
  return uiEl(
    'ul',
    null,
    problems.map((p) =>
      uiEl('li', null, [p.message || '', p.next ? uiEl('span', { class: 'next', text: '→ ' + p.next }) : null]),
    ),
  );
}

function uiErrorBox(title, problems) {
  return uiEl('div', { class: 'box box-error', role: 'alert' }, [uiEl('p', { class: 'box-title', text: title }), uiProblemList(problems)]);
}

function uiWarningBox(title, problems) {
  return uiEl('div', { class: 'box box-warning' }, [uiEl('p', { class: 'box-title', text: title }), uiProblemList(problems)]);
}

function uiInfo(lines, extra) {
  return uiEl('div', { class: 'info' }, lines.map((t) => uiEl('p', { text: t })).concat(extra ? [extra] : []));
}

// ---- 読み込み（入力シートを選んだとき・フォルダを変えたとき） ----

async function uiAnalyze() {
  const token = ++uiState.loadToken;
  const stale = () => token !== uiState.loadToken;
  uiState.loading = true;
  uiState.loadErrors = [];
  uiState.createErrors = [];
  uiState.result = null;
  uiState.createdOnce = false;
  uiState.validation = null;
  uiRender();

  try {
    // 入力シート
    const inputBytes = await readFileBytes(uiState.inputFile);
    const input = await readInputSheet(inputBytes, uiState.inputFile.name);
    if (stale()) return;
    uiState.input = input;

    // ひな形フォルダ
    uiState.templates = [];
    uiState.unsupported = [];
    uiState.templateNeedsPermission = false;
    const src = uiState.templateSource;
    if (src && src.kind === 'handle') {
      const perm = await checkPermission(src.handle, 'read');
      if (stale()) return;
      if (perm !== 'granted') uiState.templateNeedsPermission = true;
    }
    if (src && !uiState.templateNeedsPermission) {
      let names = null;
      try {
        names = await listTemplateNames(src);
      } catch (e) {
        uiState.loadErrors.push({
          message: 'ひな形フォルダ「' + src.name + '」を開けませんでした。',
          next: 'フォルダが移動・削除されていないか確かめて、①の「変える」でひな形フォルダを選び直してください。',
        });
      }
      if (stale()) return;
      if (names) {
        const classified = classifyFiles(names);
        uiState.unsupported = classified.unsupported || [];
        const templates = [];
        for (const t of classified.targets || []) {
          let tpl;
          try {
            const bytes = await readTemplateBytes(src, t.fileName);
            tpl = await scanTemplate(bytes, t.fileName);
          } catch (e) {
            // 読めないファイルは「template-unreadable」として validate に任せる
            tpl = { fileName: t.fileName, title: t.title, ext: t.ext, bytes: new Uint8Array(0), markers: [], badMarkers: [], readError: String((e && e.message) || e) };
          }
          if (stale()) return;
          templates.push(tpl);
        }
        uiState.templates = templates;
      }
    }

    // 保存先の同名（権限が granted のときだけ②で調べる）
    uiState.existingNames = null;
    if (uiState.folderMode && uiState.saveHandle) {
      const perm = await checkPermission(uiState.saveHandle, 'readwrite');
      if (perm === 'granted') {
        try {
          uiState.existingNames = await makeFolderSaver(uiState.saveHandle).existingNames();
        } catch (e) {
          uiState.existingNames = null; // 調べられなければ③で調べ直す
        }
      }
    }
    if (stale()) return;

    // チェックは毎回すべてオンから
    uiState.checked = new Set(uiState.templates.map((t) => t.fileName));
    uiRevalidate();
  } catch (e) {
    if (stale()) return;
    uiState.validation = null;
    const fileName = uiState.inputFile ? uiState.inputFile.name : '入力シート';
    uiState.loadErrors.push({
      message: '「' + fileName + '」を入力シートとして読めませんでした。',
      next: 'Excel で開いている場合は閉じてから、もう一度「入力シートを選ぶ」で選んでください。直らなければ、ツールと一緒に渡した「入力シート.xlsx」をコピーして使ってください。',
    });
  }
  uiState.loading = false;
  uiRender();
}

function uiRevalidate() {
  if (!uiState.input) {
    uiState.validation = null;
    return;
  }
  uiState.validation = validate(uiState.input, uiState.templates, {
    checked: new Set(uiState.checked),
    unsupported: uiState.unsupported.slice(),
    templateFolderName: uiState.templateSource ? uiState.templateSource.name : '',
    existingNames: uiState.existingNames,
  });
}

function uiTemplateReady() {
  return !!uiState.templateSource && !uiState.templateNeedsPermission && uiState.loadErrors.length === 0;
}

function uiCanPressCreate() {
  const v = uiState.validation;
  if (!v || uiState.loading || uiState.creating || uiState.createdOnce) return false;
  if (!uiTemplateReady()) return false;
  if (uiState.folderMode && !uiState.saveHandle) return false;
  return !!v.canCreate;
}

// ---- 描画 ----

function uiRender() {
  uiRenderPlace();
  uiRenderCheck();
  uiRenderCreate();
  uiRenderAfter();
}

function uiRenderPlace() {
  const inputName = uiEls.inputName;
  if (uiState.inputFile) {
    inputName.textContent = uiState.inputFile.name;
    inputName.className = 'place-name chosen';
  } else {
    inputName.textContent = 'まだ選んでいません';
    inputName.className = 'place-name muted';
  }

  const tName = uiEls.templateName;
  if (uiState.templateSource) {
    tName.textContent = uiState.templateSource.name;
    tName.className = 'place-name chosen';
    uiEls.pickTemplate.textContent = '変える';
  } else {
    tName.textContent = 'まだ選んでいません';
    tName.className = 'place-name muted';
    uiEls.pickTemplate.textContent = 'ひな形フォルダを選ぶ';
  }

  if (uiState.folderMode) {
    const sName = uiEls.saveName;
    if (uiState.saveHandle) {
      sName.textContent = uiState.saveHandle.name;
      sName.className = 'place-name chosen';
      uiEls.pickSave.textContent = '変える';
    } else {
      sName.textContent = 'まだ選んでいません';
      sName.className = 'place-name muted';
      uiEls.pickSave.textContent = '保存先フォルダを選ぶ';
    }
  }
}

function uiRenderCheck() {
  const area = uiEls.checkArea;
  area.replaceChildren();

  if (!uiState.inputFile) {
    area.appendChild(uiInfo(['入力シートを選ぶと、ここに作る書類が出ます。']));
    return;
  }
  if (uiState.loading) {
    area.appendChild(uiInfo(['読み込んでいます…']));
    return;
  }

  const v = uiState.validation;
  const folderChosen = !!uiState.templateSource;

  // 赤い問題
  let red = [];
  const inputUnreadable = !!uiState.input && uiState.input.ok === false;
  if (inputUnreadable) {
    // 入力シートが読めないときは、その問題だけを出す（ほかの問題はそこから起きるため）
    red = (uiState.input.problems || []).slice();
  } else if (v) {
    red = v.problems.filter((p) => p.code !== 'none-checked');
    if (!uiTemplateReady()) red = red.filter((p) => p.code !== 'template-folder-empty');
  }
  red = uiState.loadErrors.concat(red);
  if (red.length > 0) area.appendChild(uiErrorBox('■ 直すまで作成できません（' + red.length + '件）', red));

  // 黄色の注意
  if (v && !inputUnreadable && v.warnings.length > 0) area.appendChild(uiWarningBox('□ 注意（作成はできます）', v.warnings));

  // ひな形フォルダの案内（灰色）
  if (!folderChosen) {
    area.appendChild(uiInfo(['ひな形フォルダを選んでください。→ ①の「ひな形フォルダを選ぶ」で、目印を入れたひな形のコピーが入ったフォルダを選びます。']));
  } else if (uiState.templateNeedsPermission) {
    const lines = [
      '前回のひな形フォルダ「' + uiState.templateSource.name + '」を使うには、ブラウザの許可が要ります。',
      '→ 下のボタンを押し、ブラウザに「許可しますか」と聞かれたら「許可」を押してください。',
    ];
    if (uiState.templatePermissionDenied) lines.push('許可されませんでした。→ もう一度押して「許可」を押すか、①の「変える」でひな形フォルダを選び直してください。');
    const btn = uiEl('button', { type: 'button', class: 'btn', id: 'allow-template', text: 'ひな形フォルダを読む', onclick: uiOnAllowTemplate });
    area.appendChild(uiInfo(lines, btn));
  }

  if (!v || inputUnreadable) return;

  // 要点（大きな文字）
  area.appendChild(uiSummary(v));

  // 作る書類の一覧
  if (v.docs.length > 0) {
    area.appendChild(uiEl('p', { class: 'docs-title', text: '作る書類（' + v.checkedCount + '枚）' }));
    area.appendChild(uiEl('ul', { class: 'doc-list' }, v.docs.map(uiDocItem)));
  }
}

function uiSummary(v) {
  const s = v.summary || {};
  const dl = uiEl('dl', { class: 'summary' });
  const row = (k, vNode) => {
    dl.appendChild(uiEl('dt', { text: k }));
    dl.appendChild(uiEl('dd', null, vNode));
  };
  const customers = (s.customers || []).filter((c) => c);
  row('お客様', customers.length > 0 ? customers.length + '人　' + customers.map((c) => c + ' 様').join(' ・ ') : '（空です）');
  row('契約日', s.contractDate ? formatDateJa(s.contractDate) : uiItemIsEmpty('契約日') ? '（空です）' : '（読めません）');
  if (s.changeDate) {
    row('変更契約日', [formatDateJa(s.changeDate), uiEl('span', { class: 'sub', text: '（ファイル名の日付に使います）' })]);
  } else if (!uiItemIsEmpty('変更契約日')) {
    row('変更契約日', '（読めません）');
  }
  row('税込金額', typeof s.totalWithTax === 'number' ? formatMoney(s.totalWithTax) + '円' : uiItemIsEmpty('契約金額 税込') ? '（空です）' : '（読めません）');
  return dl;
}

function uiDocItem(doc) {
  const checked = uiState.checked.has(doc.fileName);
  const hasProblem = doc.problems && doc.problems.length > 0;
  const cls = 'doc' + (checked ? '' : ' unchecked') + (checked && hasProblem ? ' has-problem' : '');
  const cbId = 'doc-' + encodeURIComponent(doc.fileName).replace(/[^A-Za-z0-9_-]/g, '_');

  const cb = uiEl('input', { type: 'checkbox', id: cbId, 'data-file': doc.fileName, onchange: uiOnToggleDoc });
  cb.checked = checked;

  const children = [
    uiEl('label', { class: 'doc-head', for: cbId }, [cb, uiEl('span', { text: doc.title })]),
    uiEl('div', { class: 'doc-line' }, [uiEl('span', { class: 'k', text: '保存名: ' }), doc.outputName || '（入力シートの問題を直すと決まります）']),
    uiMarkersLine(doc.markers || []),
  ];
  if (hasProblem) {
    if (checked) {
      children.push(uiEl('div', { class: 'doc-problems active', text: 'この書類の問題は、上の赤い欄に出ています（' + doc.problems.length + '件）。' }));
    } else {
      children.push(
        uiEl('div', { class: 'doc-problems' }, [
          'チェックを外しているので、次の問題では止まりません。',
          uiEl('ul', null, doc.problems.map((p) => uiEl('li', { text: p.message }))),
        ]),
      );
    }
  }
  return uiEl('li', { class: cls }, children);
}

function uiMarkersLine(markers) {
  const line = uiEl('div', { class: 'doc-line' }, [uiEl('span', { class: 'k', text: '目印: ' })]);
  if (markers.length === 0) {
    line.appendChild(document.createTextNode('なし'));
    return line;
  }
  line.appendChild(document.createTextNode(markers.slice(0, uiMarkersShown).join(', ')));
  if (markers.length > uiMarkersShown) {
    line.appendChild(document.createTextNode(' ... '));
    line.appendChild(
      uiEl('details', { class: 'markers-all' }, [
        uiEl('summary', { text: '▼すべて見る（' + markers.length + '個）' }),
        uiEl('div', { text: markers.join(', ') }),
      ]),
    );
  }
  return line;
}

function uiRenderCreate() {
  const v = uiState.validation;
  const btn = uiEls.create;
  const showCount = v && uiTemplateReady() && !(uiState.input && uiState.input.ok === false);
  btn.textContent = uiState.creating ? '作成しています…' : showCount ? v.checkedCount + '枚を作成する' : '作成する';
  btn.disabled = !uiCanPressCreate();

  const reason = uiEls.createReason;
  reason.replaceChildren();
  let text = '';
  if (uiState.creating) text = '';
  else if (uiState.createdOnce) text = '作成しました。別のお客様の書類を作るときは、下の「別のお客様の書類を作る」を押してください。';
  else if (!uiState.inputFile) text = '入力シートを選んでください。';
  else if (uiState.loading) text = '読み込んでいます…';
  else if (!v) text = '入力シートを直して、もう一度選んでください。';
  else if (!uiState.templateSource) text = 'ひな形フォルダを選んでください。';
  else if (uiState.templateNeedsPermission) text = '②の「ひな形フォルダを読む」を押してください。';
  else if (uiState.folderMode && !uiState.saveHandle) text = '保存先フォルダを選んでください。';
  else if (v.checkedCount === 0) {
    const p = v.problems.find((x) => x.code === 'none-checked');
    text = p ? p.message : '作る書類を1つ以上選んでください。';
  } else if (!v.canCreate || uiState.loadErrors.length > 0) text = '赤い問題を直すと押せるようになります。';
  if (text) reason.appendChild(uiEl('p', { text }));
  if (uiState.createErrors.length > 0) reason.appendChild(uiErrorBox('■ 作成できませんでした', uiState.createErrors));
}

function uiRenderAfter() {
  const r = uiState.result;
  const area = uiEls.afterArea;
  area.replaceChildren();
  if (!r) {
    uiEls.after.hidden = true;
    return;
  }
  uiEls.after.hidden = false;

  const errors = (r.problems || []).filter((p) => p.level !== 'warning' && p.code !== 'leftover');
  let warnings = (r.warnings || []).concat((r.problems || []).filter((p) => p.level === 'warning' || p.code === 'leftover'));
  const saved = r.saved || [];

  if (!r.ok) {
    area.appendChild(uiErrorBox('■ 保存できませんでした', errors.length > 0 ? errors : [{ message: '保存できませんでした。', next: '保存先フォルダを「変える」で選び直して、もう一度「作成する」を押してください。' }]));
    if (saved.length > 0) {
      area.appendChild(uiEl('p', { class: 'saved-title', text: '保存できた書類（' + saved.length + '枚）' }));
      area.appendChild(uiEl('ul', { class: 'saved-list' }, saved.map((n) => uiEl('li', { text: n }))));
      area.appendChild(uiEl('p', { class: 'final-note', text: '出力した書類は、開いて内容を確かめてから使ってください。' }));
    }
    return;
  }

  if (r.saverKind === 'zip') {
    const zipName = r.zipName || (uiState.validation && uiState.validation.zipName) || '';
    area.appendChild(uiEl('p', { class: 'saved-title', text: saved.length + '枚を1つのファイルにまとめてダウンロードしました。' }));
    area.appendChild(uiEl('p', { text: 'ファイル名: ' + zipName }));
    area.appendChild(uiEl('ul', { class: 'saved-list' }, saved.map((n) => uiEl('li', { text: n }))));
    area.appendChild(
      uiEl('div', { class: 'box box-notice' }, [
        uiEl('p', { class: 'box-title', text: '■ ダウンロードフォルダで展開してください' }),
        uiEl('ol', null, [
          uiEl('li', { text: 'ダウンロードフォルダを開く' }),
          uiEl('li', { text: '上のファイルを右クリック →「すべて展開」' }),
          uiEl('li', { text: '出てきたフォルダを、お客様のフォルダへ移す' }),
        ]),
      ]),
    );
  } else {
    const label = uiState.saveHandle ? uiState.saveHandle.name : '';
    area.appendChild(uiEl('p', { class: 'saved-title', text: saved.length + '枚を「' + label + '」に保存しました。' }));
    area.appendChild(uiEl('ul', { class: 'saved-list' }, saved.map((n) => uiEl('li', { text: n }))));
  }

  // 目印が残っていたとき（黄色）。core が Problem を返していればその文、なければ leftovers から作る。
  if (warnings.length === 0 && Array.isArray(r.leftovers) && r.leftovers.length > 0) {
    warnings = r.leftovers.map((l) => ({
      message: '「' + l.fileName + '」に ' + (l.markers || []).join(' ') + ' が残っています。',
      next: '書類を開いて手で直してください。図形や枠の中の目印は置き換わりません。',
    }));
  }
  if (warnings.length > 0) area.appendChild(uiWarningBox('□ 目印が残っています', warnings));

  area.appendChild(uiEl('p', { class: 'final-note', text: '出力した書類は、開いて内容を確かめてから使ってください。' }));
  area.appendChild(uiEl('button', { type: 'button', class: 'btn', id: 'next-customer', text: '別のお客様の書類を作る', onclick: uiOnNextCustomer }));
}

// ---- 操作 ----

function uiOnPickInput() {
  uiEls.inputFile.value = ''; // 同じファイルを選び直しても読み直す
  uiEls.inputFile.click();
}

function uiOnInputChosen() {
  const f = uiEls.inputFile.files && uiEls.inputFile.files[0];
  if (!f) return;
  uiState.inputFile = f;
  uiAnalyze();
}

async function uiOnPickTemplate() {
  let src;
  try {
    src = await pickTemplateFolder(uiEls.templateFiles);
  } catch (e) {
    src = null;
  }
  if (!src) return;
  uiState.templateSource = src;
  uiState.templateNeedsPermission = false;
  uiState.templatePermissionDenied = false;
  if (src.kind === 'handle') await rememberFolder('templateFolder', src.handle);
  if (uiState.inputFile) uiAnalyze();
  else uiRender();
}

async function uiOnPickSave() {
  let handle;
  try {
    handle = await pickSaveFolder();
  } catch (e) {
    handle = null;
  }
  if (!handle) return;
  uiState.saveHandle = handle;
  await rememberFolder('saveFolder', handle);
  if (uiState.inputFile) uiAnalyze();
  else uiRender();
}

async function uiOnAllowTemplate() {
  const src = uiState.templateSource;
  if (!src || src.kind !== 'handle') return;
  const perm = await askPermission(src.handle, 'read');
  if (perm === 'granted') {
    uiState.templateNeedsPermission = false;
    uiState.templatePermissionDenied = false;
    uiAnalyze();
  } else {
    uiState.templatePermissionDenied = true;
    uiRender();
  }
}

function uiOnToggleDoc(ev) {
  const name = ev.target.getAttribute('data-file');
  if (ev.target.checked) uiState.checked.add(name);
  else uiState.checked.delete(name);
  uiState.createErrors = [];
  uiRevalidate();
  uiRender();
  const again = uiEls.checkArea.querySelector('input[type="checkbox"][data-file="' + CSS.escape(name) + '"]');
  if (again) again.focus();
}

async function uiOnCreate() {
  if (!uiCanPressCreate()) return;
  const validation = uiState.validation;
  uiState.createErrors = [];

  let saver;
  if (uiState.folderMode) {
    // ボタンを押した操作の中で、最初に許可を聞く
    const perm = await askPermission(uiState.saveHandle, 'readwrite');
    if (perm !== 'granted') {
      uiState.createErrors = [
        {
          message: '保存先フォルダ「' + uiState.saveHandle.name + '」への保存が許可されませんでした。1枚も保存していません。',
          next: 'もう一度「作成する」を押して、ブラウザに聞かれたら「許可」を押してください。または、①の「変える」で保存先フォルダを選び直してください。',
        },
      ];
      uiRender();
      return;
    }
    saver = makeFolderSaver(uiState.saveHandle);
  } else {
    // ZIP の名前は core（validate の zipName）が作る。作れないときは作成しない
    if (!validation.zipName) {
      uiState.createErrors = [{ message: 'ZIP の名前を決められませんでした。1枚も保存していません。', next: '②の赤い問題を直して、入力シートを選び直してください。' }];
      uiRender();
      return;
    }
    saver = makeZipSaver(validation.zipName);
  }

  uiState.creating = true;
  uiState.result = null;
  uiRender();

  let result;
  try {
    result = await createDocuments({ validation, templates: uiState.templates, saver });
  } catch (e) {
    // core が throw したときの予備（ふつうは core が CreateResult で返す）
    result = {
      ok: false,
      saved: (e && e.written) || [],
      collisions: (e && e.collisions) || [],
      leftovers: [],
      problems: [{ level: 'error', code: 'save-failed', message: '保存できませんでした。', next: '保存先フォルダを「変える」で選び直して、もう一度「作成する」を押してください。' }],
      saverKind: saver.kind,
    };
  }
  // 保存の直前の再確認（pickers の writeAll）で同名が見つかったときは、ぶつかった名前を出す
  if (!result.ok && saver.kind === 'folder' && !(result.problems || []).some((p) => p.code === 'same-name')) {
    try {
      const existing = new Set(Array.from(await saver.existingNames(), (n) => n.normalize('NFC').toLowerCase()));
      const clash = validation.docs.filter((d) => d.checked && d.outputName && existing.has(d.outputName.normalize('NFC').toLowerCase())).map((d) => d.outputName);
      if (clash.length > 0 && (result.saved || []).length === 0) {
        result = Object.assign({}, result, {
          collisions: clash,
          problems: [
            {
              level: 'error',
              code: 'same-name',
              message: '保存先に同じ名前のファイルがあるため、1枚も保存していません。ぶつかったファイル: ' + clash.join('、'),
              next: '変更契約なら入力シートに「変更契約日」を入れてください。作り直すなら、古いファイルを別のフォルダへ移してから、もう一度「作成する」を押してください。',
            },
          ],
        });
      }
    } catch (e2) {
      // そのまま
    }
  }
  uiState.creating = false;
  uiState.result = result;

  if (result.ok) {
    uiState.createdOnce = true;
  } else if (result.collisions && result.collisions.length > 0 && saver.kind === 'folder') {
    // 同名で止まったときは、②にも赤で出す
    try {
      uiState.existingNames = await saver.existingNames();
      uiRevalidate();
    } catch (e) {
      // そのまま
    }
  }
  uiRender();
  uiEls.after.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function uiOnNextCustomer() {
  uiState.loadToken++;
  uiState.inputFile = null;
  uiState.input = null;
  uiState.templates = [];
  uiState.unsupported = [];
  uiState.checked = new Set();
  uiState.existingNames = null;
  uiState.validation = null;
  uiState.loading = false;
  uiState.loadErrors = [];
  uiState.createErrors = [];
  uiState.result = null;
  uiState.createdOnce = false;
  uiEls.inputFile.value = '';
  uiRender();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  uiEls.pickInput.focus();
}

// ---- はじめ ----

export async function init() {
  const $ = (id) => document.getElementById(id);
  uiEls.pickInput = $('pick-input');
  uiEls.inputFile = $('input-file');
  uiEls.inputName = $('input-name');
  uiEls.templateName = $('template-name');
  uiEls.pickTemplate = $('pick-template');
  uiEls.templateFiles = $('template-files');
  uiEls.saveBody = $('save-body');
  uiEls.saveName = $('save-name');
  uiEls.pickSave = $('pick-save');
  uiEls.saveHint = $('save-hint');
  uiEls.checkArea = $('check-area');
  uiEls.create = $('create');
  uiEls.createReason = $('create-reason');
  uiEls.after = $('after');
  uiEls.afterArea = $('after-area');

  uiState.folderMode = canPickFolders();

  uiEls.pickInput.addEventListener('click', uiOnPickInput);
  uiEls.inputFile.addEventListener('change', uiOnInputChosen);
  uiEls.pickTemplate.addEventListener('click', uiOnPickTemplate);
  uiEls.create.addEventListener('click', uiOnCreate);

  if (uiState.folderMode) {
    uiEls.pickSave.addEventListener('click', uiOnPickSave);
  } else {
    // ZIP のとき: 保存先の代わりに案内
    uiEls.saveBody.replaceChildren(
      uiEl('p', {
        class: 'hint',
        id: 'zip-hint',
        text: 'このブラウザでは保存先フォルダを選べません。書類は1つのファイル（ZIP）にまとめて「ダウンロード」フォルダに保存されます。同じ名前のファイルがあるかは調べられません。',
      }),
    );
  }

  uiRender();

  // 前回のフォルダ（覚えていられるブラウザだけ）
  if (uiState.folderMode) {
    const [tpl, save] = await Promise.all([recallFolder('templateFolder'), recallFolder('saveFolder')]);
    if (tpl && !uiState.templateSource) uiState.templateSource = { kind: 'handle', name: tpl.name, handle: tpl };
    if (save && !uiState.saveHandle) uiState.saveHandle = save;
    uiRender();
  }
}

init();
