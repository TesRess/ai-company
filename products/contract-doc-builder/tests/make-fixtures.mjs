// npm run fixtures → sample-data/ と 入力シート.xlsx を作り直す（qa）。
// sample-data/ の中は、このスクリプトだけが書く。毎回、前のものを消してから作る。
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURES } from './helpers/fixtures.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

await rm(join(ROOT, 'sample-data'), { recursive: true, force: true });
for (const f of FIXTURES) {
  const out = join(ROOT, f.path);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, await f.build());
  console.log('作成:', f.path);
}
console.log(`${FIXTURES.length} 個のダミーを作りました。`);
