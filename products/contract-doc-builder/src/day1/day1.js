// 1日目の確認用（day1/day1-check.html）。ブラウザ・フォルダ保存・前回のフォルダ・Excel書式の試作を確かめる。
// ひな形・入力シートは読むだけ。書くのは選んだ保存先フォルダの新しいファイルだけ（同じ名前があれば書かない）。
import { acceptValue, itemKind } from '../core/values.js';
import { scanTemplate } from '../core/templates.js';
import { fillTemplate } from '../core/fill.js';
import { makeZip } from '../core/create.js';

const D1_TEST_NAME = '確認用 書き込みテスト.txt';
const D1_DB_NAME = 'contract-doc-builder-day1';
const D1_STORE = 'handles';
const D1_KEY = 'saveDir';

// ダミーの値（仕様の「扱うデータ」の例）。知らない目印は「テスト」
const D1_DUMMY = {
  'お客様名1': '山田 太郎', 'ふりがな1': 'やまだ たろう', 'お客様名2': '山田 花子', 'ふりがな2': 'やまだ はなこ',
  '住所': '東京都架空区見本町1-2-3', '電話': '000-0000-0000', '建築地の住所': '架空県試験市サンプル町4-5',
  '地番': '123番4', '商品名': 'ダミープランA', '担当者名': '試験 一郎',
  '契約日': '2026-12-10', '変更契約日': '2027-03-15',
  '契約金額 税抜': '30000000', '消費税': '3000000', '契約金額 税込': '33000000',
  '申込金': '100000', '契約金': '3200000', '中間金': '14850000', '残金': '14850000',
  '変更前の金額': '33000000', '変更後の金額': '34100000',
};

const d1State = { dir: null, dirFromMemory: false, results: {} };

function d1El(id) {
  return document.getElementById(id);
}

function d1Show(id, text, cls) {
  const el = d1El(id);
  el.textContent = text;
  el.className = 'result' + (cls ? ' ' + cls : '');
}

function d1Record(key, text) {
  d1State.results[key] = text;
  const order = ['ブラウザ', 'フォルダ選択', '開き方', '保存', '同名で止まる', '前回のフォルダ', '前回のフォルダの許可', 'IndexedDB', 'Excel試作'];
  const lines = order.filter((k) => d1State.results[k] !== undefined).map((k) => `${k}: ${d1State.results[k]}`);
  d1El('d1-summary').value = lines.join('\n');
}

function d1BrowserName() {
  const ua = navigator.userAgent;
  let m;
  if ((m = /Edg\/([\d.]+)/.exec(ua))) return `Microsoft Edge ${m[1]}`;
  if ((m = /OPR\/([\d.]+)/.exec(ua))) return `Opera ${m[1]}`;
  if ((m = /Firefox\/([\d.]+)/.exec(ua))) return `Firefox ${m[1]}`;
  if ((m = /Chrome\/([\d.]+)/.exec(ua))) return `Google Chrome ${m[1]}`;
  if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) return `Safari ${m[1]}`;
  return `不明（${ua}）`;
}

function d1HasPicker() {
  return typeof window.showDirectoryPicker === 'function';
}

// ---------- IndexedDB ----------

function d1IdbOpen() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB が使えません'));
      return;
    }
    const req = indexedDB.open(D1_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(D1_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function d1IdbGet(key) {
  const db = await d1IdbOpen();
  return new Promise((resolve, reject) => {
    const req = db.transaction(D1_STORE, 'readonly').objectStore(D1_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function d1IdbPut(key, value) {
  const db = await d1IdbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(D1_STORE, 'readwrite');
    tx.objectStore(D1_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---------- 保存先フォルダ ----------

async function d1EnsurePermission(handle) {
  const opts = { mode: 'readwrite' };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return (await handle.requestPermission(opts)) === 'granted';
}

async function d1Exists(dir, name) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (err) {
    if (err && err.name === 'NotFoundError') return false;
    throw err;
  }
}

// 同じ名前があれば書かずに false
async function d1WriteNew(dir, name, data) {
  if (await d1Exists(dir, name)) return false;
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
  return true;
}

function d1ShowDir() {
  d1Show('d1-dir', d1State.dir ? `保存先フォルダ: ${d1State.dir.name}${d1State.dirFromMemory ? '（前回のフォルダ）' : ''}` : '保存先フォルダ: まだ選んでいません');
}

async function d1Pick() {
  if (!d1HasPicker()) {
    d1Show('d1-write-result', 'このブラウザでは保存先フォルダを選べません。ZIPのダウンロードで進めます。', 'warn');
    return;
  }
  try {
    d1State.dir = await window.showDirectoryPicker({ mode: 'readwrite' });
    d1State.dirFromMemory = false;
    d1ShowDir();
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    d1Show('d1-write-result', `フォルダを選べませんでした: ${err && err.message}`, 'ng');
    d1Record('フォルダ選択', `選べなかった（${err && err.name}）`);
    return;
  }
  try {
    await d1IdbPut(D1_KEY, d1State.dir);
    d1Record('IndexedDB', 'フォルダを覚えるための保存ができた');
  } catch (err) {
    d1Record('IndexedDB', `フォルダを覚えるための保存ができない（${err && err.name}）`);
  }
}

async function d1WriteTest() {
  if (!d1HasPicker()) {
    d1Show('d1-write-result', 'このブラウザでは保存先フォルダを選べません。', 'warn');
    return;
  }
  if (!d1State.dir) {
    d1Show('d1-write-result', '先に「保存先フォルダを選ぶ」を押してください。', 'warn');
    return;
  }
  try {
    if (!(await d1EnsurePermission(d1State.dir))) {
      d1Show('d1-write-result', '保存の許可がありません。もう一度押して「許可」を選んでください。', 'ng');
      return;
    }
    const text = `契約書類まとめ作成ツールの1日目の確認で保存したファイルです。消してかまいません。\r\n保存した日時: ${new Date().toLocaleString('ja-JP')}\r\n`;
    const wrote = await d1WriteNew(d1State.dir, D1_TEST_NAME, new Blob(['﻿' + text], { type: 'text/plain' }));
    if (wrote) {
      d1Show('d1-write-result', `「${D1_TEST_NAME}」を保存しました。フォルダを開いて確かめてください。\nもう一度「書き込みテスト」を押すと、書かずに止まるはずです。`, 'ok');
      d1Record('保存', 'できた');
    } else {
      d1Show('d1-write-result', `同じ名前のファイル「${D1_TEST_NAME}」があるので、書かずに止めました（これで正しい動きです）。\nフォルダの中のファイルの更新日時が変わっていないことも確かめてください。`, 'ok');
      d1Record('同名で止まる', '止まった');
    }
  } catch (err) {
    d1Show('d1-write-result', `保存できませんでした: ${err && err.name} ${err && err.message}`, 'ng');
    d1Record('保存', `できなかった（${err && err.name}）`);
  }
}

async function d1LoadRemembered() {
  let handle = null;
  try {
    handle = await d1IdbGet(D1_KEY);
  } catch (err) {
    d1Show('d1-remember', `前回のフォルダを読めませんでした（${err && err.name}）。毎回選ぶことになります。`, 'warn');
    d1Record('前回のフォルダ', `読めない（${err && err.name}）`);
    return;
  }
  if (!handle) {
    d1Show('d1-remember', '前回のフォルダはまだありません（2でフォルダを選んでから、このページを開き直してください）。');
    return;
  }
  d1State.dir = handle;
  d1State.dirFromMemory = true;
  d1ShowDir();
  let perm = '不明';
  try {
    perm = await handle.queryPermission({ mode: 'readwrite' });
  } catch (err) {
    perm = `調べられない（${err && err.name}）`;
  }
  d1Show('d1-remember', `前回のフォルダ「${handle.name}」を覚えていました。\n今の許可の状態: ${perm}（granted = 許可ずみ / prompt = 使うときに聞かれる）\n「前回のフォルダを使う」を押して、許可の聞かれ方を見てください。`, 'ok');
  d1Record('前回のフォルダ', `覚えていた（${handle.name}）、開いた直後の許可: ${perm}`);
}

async function d1Reuse() {
  if (!d1State.dir || !d1State.dirFromMemory) {
    d1Show('d1-remember', '前回のフォルダがありません。2でフォルダを選んでから、このページを開き直してください。', 'warn');
    return;
  }
  try {
    const before = await d1State.dir.queryPermission({ mode: 'readwrite' });
    const ok = await d1EnsurePermission(d1State.dir);
    const asked = before !== 'granted';
    d1Show('d1-remember', ok
      ? `前回のフォルダ「${d1State.dir.name}」を使えます。${asked ? '（許可を聞かれました）' : '（聞かれずに使えました）'}`
      : '許可されませんでした。もう一度押して「許可」を選んでください。', ok ? 'ok' : 'ng');
    d1Record('前回のフォルダの許可', ok ? (asked ? '聞かれて許可した' : '聞かれずに使えた') : '許可されなかった');
  } catch (err) {
    d1Show('d1-remember', `前回のフォルダを使えませんでした: ${err && err.name} ${err && err.message}`, 'ng');
    d1Record('前回のフォルダの許可', `使えない（${err && err.name}）`);
  }
}

// ---------- Excel書式の試作 ----------

function d1DummyValues(markers) {
  const values = {};
  for (const name of markers) {
    let raw = D1_DUMMY[name];
    if (raw === undefined) {
      const kind = itemKind(name);
      raw = kind === 'date' ? '2026-12-10' : kind === 'money' ? '30000000' : 'テスト';
    }
    const r = acceptValue(name, { type: 'text', text: raw });
    values[name] = r.ok ? r.value : { kind: 'text', text: 'テスト' };
  }
  return values;
}

function d1Download(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function d1Trial() {
  const file = d1El('d1-xlsx').files[0];
  if (!file) {
    d1Show('d1-trial-result', '先に .xlsx を1つ選んでください。', 'warn');
    return;
  }
  if (!/\.xlsx$/i.test(file.name)) {
    d1Show('d1-trial-result', '.xlsx を選んでください。', 'warn');
    return;
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const tpl = await scanTemplate(bytes, file.name);
    if (tpl.readError) {
      d1Show('d1-trial-result', `「${file.name}」を開けませんでした（${tpl.readError}）。`, 'ng');
      d1Record('Excel試作', '開けなかった');
      return;
    }
    const values = d1DummyValues(tpl.markers);
    const filled = await fillTemplate(bytes, values);
    const outName = `試作 ${file.name}`;
    const lines = [`見つかった目印: ${tpl.markers.length ? tpl.markers.join('、') : '（なし）'}`];
    if (tpl.badMarkers.length) lines.push(`形の正しくない目印: ${tpl.badMarkers.map((b) => b.text).join('、')}`);
    if (filled.leftovers.length) lines.push(`置き換わらずに残った目印: ${filled.leftovers.join('、')}（図形・ヘッダーの中などは置き換えません）`);

    if (d1HasPicker()) {
      if (!d1State.dir) {
        d1Show('d1-trial-result', '先に2の「保存先フォルダを選ぶ」で保存先を選んでください。', 'warn');
        return;
      }
      if (!(await d1EnsurePermission(d1State.dir))) {
        d1Show('d1-trial-result', '保存の許可がありません。もう一度押して「許可」を選んでください。', 'ng');
        return;
      }
      const wrote = await d1WriteNew(d1State.dir, outName, filled.bytes);
      if (!wrote) {
        d1Show('d1-trial-result', `保存先に「${outName}」がすでにあるので、書かずに止めました。古いファイルを別のフォルダへ移してから、もう一度押してください。`, 'warn');
        return;
      }
      lines.unshift(`「${outName}」を「${d1State.dir.name}」に保存しました。Excelで開いて、5の項目を見比べてください。`);
    } else {
      d1Download('試作.zip', await makeZip([{ name: outName, bytes: filled.bytes }]));
      lines.unshift('「試作.zip」をダウンロードしました。ダウンロードフォルダで展開して、Excelで開いて、5の項目を見比べてください。');
    }
    d1Show('d1-trial-result', lines.join('\n'), filled.leftovers.length ? 'warn' : 'ok');
    d1Record('Excel試作', `作れた（${file.name}、目印 ${tpl.markers.length} 種類、残り ${filled.leftovers.length}）`);
  } catch (err) {
    d1Show('d1-trial-result', `試作を作れませんでした: ${err && err.name} ${err && err.message}`, 'ng');
    d1Record('Excel試作', `作れなかった（${err && err.message}）`);
  }
}

function d1Init() {
  const browser = d1BrowserName();
  const picker = d1HasPicker();
  d1El('d1-browser').textContent = browser;
  d1El('d1-picker').textContent = picker ? '選べる（フォルダに直接保存できるはず）' : '選べない（書類はZIP 1つのダウンロードになります）';
  d1El('d1-protocol').textContent = location.protocol === 'file:' ? 'ファイルをダブルクリックで開いている' : location.protocol;
  d1Record('ブラウザ', browser);
  d1Record('フォルダ選択', picker ? '使える' : '使えない');
  d1Record('開き方', location.protocol === 'file:' ? 'ダブルクリック（file:）' : location.protocol);
  if (!picker) {
    d1El('d1-pick').disabled = true;
    d1El('d1-write').disabled = true;
    d1El('d1-reuse').disabled = true;
    d1Show('d1-write-result', 'このブラウザでは保存先フォルダを選べません。4の試作はZIPのダウンロードになります。', 'warn');
  }
  d1El('d1-pick').addEventListener('click', d1Pick);
  d1El('d1-write').addEventListener('click', d1WriteTest);
  d1El('d1-reuse').addEventListener('click', d1Reuse);
  d1El('d1-trial').addEventListener('click', d1Trial);
  if (picker) d1LoadRemembered();
}

d1Init();
