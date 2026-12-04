// Saver のテスト用の差し替え（仕様「画面と処理の受け渡し」の Saver の形）。
// 保存先に見立てたメモリに、書かれた名前と bytes を記録する。
//
//   const saver = makeMemorySaver({ existing: ['電子契約承諾書 山田 太郎様 20261210 v1.xlsx'] });
//   await createDocuments({ validation, templates, saver });
//   saver.calls.writeAll   // writeAll が呼ばれた回数
//   saver.written          // [{ name, bytes }]（書かれた順）
//
// options:
//   existing: 保存先にもとからある名前の配列（kind が 'zip' のときは調べない＝空の Set を返す）
//   kind:     'folder'（既定） | 'zip'
//   label:    フォルダ名 または ZIP の名前
//   fail:     true なら writeAll が throw する（保存の途中で失敗した場面）
export function makeMemorySaver({ existing = [], kind = 'folder', label, fail = false } = {}) {
  const files = new Map(existing.map((n) => [n, null]));
  const saver = {
    kind,
    label: label ?? (kind === 'zip' ? '契約書類.zip' : 'テスト用の保存先'),
    written: [],
    calls: { existingNames: 0, writeAll: 0 },
    /** 保存先にある名前（もとからある分 + 書かれた分） */
    files,
    async existingNames() {
      saver.calls.existingNames++;
      return kind === 'zip' ? new Set() : new Set(files.keys());
    },
    async writeAll(list) {
      saver.calls.writeAll++;
      if (fail) throw new Error('テスト用: 保存に失敗しました');
      for (const { name, bytes } of list) {
        if (!(bytes instanceof Uint8Array)) throw new TypeError(`writeAll: ${name} の bytes が Uint8Array ではありません`);
        if (kind === 'folder' && files.has(name)) throw new Error(`writeAll: 同じ名前に上書きしようとしました: ${name}`);
        const copy = new Uint8Array(bytes);
        saver.written.push({ name, bytes: copy });
        files.set(name, copy);
      }
    },
  };
  return saver;
}
