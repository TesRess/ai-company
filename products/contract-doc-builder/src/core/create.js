// createDocuments / makeZip
import { getJSZip } from './xlsx-read.js';
import { fillTemplate } from './fill.js';
import { fileNameKey } from './naming.js';
import { MSG } from './messages.js';

// createDocuments({ validation, templates, saver }) → Promise<CreateResult>
// CreateResult = { ok, saved: string[], collisions: string[], leftovers: [{ fileName, markers }],
//                  problems: Problem[], warnings: Problem[], saverKind: 'folder'|'zip', zipName? }
// 順番: 同名を全部の名前について先に調べる → 全部の書類をメモリの中で作る → まとめて書く。
// 同名が1つでもあれば、saver.writeAll は呼ばない（1枚も書かない）。
export async function createDocuments({ validation, templates, saver }) {
  const result = {
    ok: false, saved: [], collisions: [], leftovers: [], problems: [], warnings: [],
    saverKind: saver.kind,
  };
  if (saver.kind === 'zip') result.zipName = saver.label;

  if (!validation || !validation.canCreate) {
    result.problems = validation && validation.problems.length ? validation.problems.slice() : [MSG.noneChecked()];
    return result;
  }
  const docs = validation.docs.filter((d) => d.checked);

  // 1) 同名を先に調べる
  const existing = await saver.existingNames();
  const existingKeys = new Set(Array.from(existing || [], fileNameKey));
  result.collisions = docs.map((d) => d.outputName).filter((n) => existingKeys.has(fileNameKey(n)));
  if (result.collisions.length) {
    result.problems.push(MSG.sameName(result.collisions, true));
    return result;
  }

  // 2) メモリの中で全部作る
  const files = [];
  for (const d of docs) {
    const t = (templates || []).find((x) => x.fileName === d.fileName);
    if (!t) {
      result.problems.push(MSG.templateUnreadable(d.fileName));
      return result;
    }
    let filled;
    try {
      filled = await fillTemplate(t.bytes, validation.values);
    } catch (err) {
      result.problems.push(MSG.templateUnreadable(d.fileName));
      return result;
    }
    files.push({ name: d.outputName, bytes: filled.bytes });
    if (filled.leftovers.length) {
      result.leftovers.push({ fileName: d.outputName, markers: filled.leftovers });
      for (const m of filled.leftovers) result.warnings.push(MSG.leftover(d.outputName, m));
    }
  }

  // 3) まとめて書く
  try {
    await saver.writeAll(files);
  } catch (err) {
    const written = err && Array.isArray(err.written) ? err.written.slice() : [];
    result.saved = written;
    result.problems.push(MSG.saveFailed(written));
    return result;
  }
  result.saved = files.map((f) => f.name);
  result.ok = true;
  return result;
}

// [{ name, bytes }] → Promise<Uint8Array>（ZIP 1つ）
export async function makeZip(files) {
  const JSZip = getJSZip();
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.bytes, { createFolders: false });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
