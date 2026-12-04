// 画面側: ファイル・フォルダ選び、保存（Saver の本物）、前回のフォルダを覚える（IndexedDB）。
// 約束: import は1行・相対パス。export は export function / export async function / export const だけ。
// build で1つの <script> にまとまるので、いちばん外側の名前は core と重ならないようにする（pk / ui で始める）。

import { makeZip } from '../core/create.js';

// ---- 使えるかどうか ----

export function canPickFolders() {
  return typeof globalThis.showDirectoryPicker === 'function';
}

// ---- 前回のフォルダを覚える（IndexedDB） ----

const pkDbName = 'contract-doc-builder';
const pkStoreName = 'folders';

function pkOpenDb() {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = globalThis.indexedDB.open(pkDbName, 1);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(pkStoreName)) db.createObjectStore(pkStoreName);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// key は 'templateFolder' か 'saveFolder'。覚えられなければ何もしない（毎回選ぶ）。
export async function rememberFolder(key, handle) {
  try {
    if (!globalThis.indexedDB) return false;
    const db = await pkOpenDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(pkStoreName, 'readwrite');
      tx.objectStore(pkStoreName).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (e) {
    return false;
  }
}

export async function recallFolder(key) {
  try {
    if (!globalThis.indexedDB) return null;
    const db = await pkOpenDb();
    const value = await new Promise((resolve, reject) => {
      const tx = db.transaction(pkStoreName, 'readonly');
      const req = tx.objectStore(pkStoreName).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (value && value.kind === 'directory' && typeof value.getFileHandle === 'function') return value;
    return null;
  } catch (e) {
    return null;
  }
}

// ---- 権限 ----

// mode は 'read' か 'readwrite'。'granted' / 'prompt' / 'denied' を返す。
export async function checkPermission(handle, mode) {
  try {
    if (!handle || typeof handle.queryPermission !== 'function') return 'granted';
    return await handle.queryPermission({ mode });
  } catch (e) {
    return 'prompt';
  }
}

// ボタンを押した操作の中で、最初に呼ぶこと（ブラウザの「許可しますか」が出る）。
export async function askPermission(handle, mode) {
  try {
    if (!handle) return 'denied';
    if (typeof handle.requestPermission !== 'function') return 'granted';
    const now = await checkPermission(handle, mode);
    if (now === 'granted') return 'granted';
    return await handle.requestPermission({ mode });
  } catch (e) {
    return 'denied';
  }
}

// ---- フォルダを選ぶ ----

function pkIsAbort(e) {
  return !!e && e.name === 'AbortError';
}

// ひな形フォルダ: 読むだけ。選ばなかったときは null。
// 戻り値 = { kind: 'handle', name, handle } または { kind: 'files', name, files: File[] }
export async function pickTemplateFolder(fallbackInput) {
  if (canPickFolders()) {
    try {
      const handle = await globalThis.showDirectoryPicker({ id: 'cdb-templates', mode: 'read' });
      return { kind: 'handle', name: handle.name, handle };
    } catch (e) {
      if (pkIsAbort(e)) return null;
      throw e;
    }
  }
  const files = await pkPickWithInput(fallbackInput);
  if (!files || files.length === 0) return null;
  return pkSourceFromFiles(files);
}

// <input type="file" webkitdirectory> で選ぶ（showDirectoryPicker がないブラウザ）。
function pkPickWithInput(input) {
  return new Promise((resolve) => {
    if (!input) {
      resolve(null);
      return;
    }
    const done = () => {
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
    };
    const onChange = () => {
      done();
      resolve(Array.from(input.files || []));
    };
    const onCancel = () => {
      done();
      resolve(null);
    };
    input.value = '';
    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    input.click();
  });
}

function pkSourceFromFiles(files) {
  // webkitRelativePath = "フォルダ名/ファイル名"。フォルダの直下だけを見る。
  let name = '';
  const direct = [];
  for (const f of files) {
    const parts = String(f.webkitRelativePath || f.name).split('/');
    if (!name && parts.length > 1) name = parts[0];
    if (parts.length <= 2) direct.push(f);
  }
  return { kind: 'files', name: name || 'ひな形フォルダ', files: direct };
}

// 保存先フォルダ: 書き込みあり。showDirectoryPicker が使えるときだけ呼ぶ。選ばなかったときは null。
export async function pickSaveFolder() {
  try {
    return await globalThis.showDirectoryPicker({ id: 'cdb-save', mode: 'readwrite' });
  } catch (e) {
    if (pkIsAbort(e)) return null;
    throw e;
  }
}

// ---- ひな形フォルダの中身 ----

// フォルダの直下のファイル名の一覧（中のフォルダは見ない）。
export async function listTemplateNames(source) {
  if (source.kind === 'files') return source.files.map((f) => f.name);
  const names = [];
  for await (const entry of source.handle.values()) {
    if (entry.kind === 'file') names.push(entry.name);
  }
  return names;
}

// 1つのファイルを読む（読むだけ。書き込み用の handle は作らない）。
export async function readTemplateBytes(source, fileName) {
  let file;
  if (source.kind === 'files') {
    file = source.files.find((f) => f.name === fileName);
    if (!file) throw new Error('not found: ' + fileName);
  } else {
    const fh = await source.handle.getFileHandle(fileName);
    file = await fh.getFile();
  }
  return new Uint8Array(await file.arrayBuffer());
}

export async function readFileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

// ---- Saver の本物 ----

async function pkNamesIn(dirHandle) {
  const names = new Set();
  for await (const entry of dirHandle.values()) names.add(entry.name);
  return names;
}

// Windows は大文字小文字を区別しないので、書く前の再確認はそろえて比べる（core の fileNameKey と同じ決まり）
function pkNameKey(name) {
  return String(name).normalize('NFC').toLowerCase();
}

// 保存先フォルダに書く Saver。
// writeAll は書く前にもう一度、全部の名前について同名がないか調べ、1つでもあれば1枚も書かずに throw する。
// 途中で失敗したときは、書けた分の名前を err.written に入れて throw する。
export function makeFolderSaver(dirHandle) {
  return {
    kind: 'folder',
    label: dirHandle.name,
    async existingNames() {
      return pkNamesIn(dirHandle);
    },
    async writeAll(files) {
      const existing = new Set(Array.from(await pkNamesIn(dirHandle), pkNameKey));
      const clash = files.filter((f) => existing.has(pkNameKey(f.name))).map((f) => f.name);
      if (clash.length > 0) {
        const err = new Error('same name: ' + clash.join(', '));
        err.collisions = clash;
        err.written = [];
        throw err;
      }
      const written = [];
      try {
        for (const f of files) {
          const fh = await dirHandle.getFileHandle(f.name, { create: true });
          const w = await fh.createWritable();
          await w.write(f.bytes);
          await w.close();
          written.push(f.name);
        }
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        err.written = written.slice();
        throw err;
      }
    },
  };
}

// ZIP 1つをダウンロードする Saver（フォルダ選択が使えないブラウザ用）。同名は調べられない。
export function makeZipSaver(zipName) {
  return {
    kind: 'zip',
    label: zipName,
    async existingNames() {
      return new Set();
    },
    async writeAll(files) {
      const bytes = await makeZip(files);
      const blob = new Blob([bytes], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
  };
}
