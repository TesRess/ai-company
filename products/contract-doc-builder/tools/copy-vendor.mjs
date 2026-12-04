// node_modules の JSZip を vendor/ に写す（npm run vendor）。
// JSZip は MIT / GPLv3 の選択式。このツールでは MIT として使う。
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'jszip');
const dest = join(root, 'vendor');

const pkg = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'));
if (pkg.version !== '3.10.1') {
  console.error(`JSZip の版が 3.10.1 ではありません（${pkg.version}）。npm install jszip@3.10.1 --save-exact をしてください。`);
  process.exit(1);
}
mkdirSync(dest, { recursive: true });
copyFileSync(join(src, 'dist', 'jszip.min.js'), join(dest, 'jszip.min.js'));
copyFileSync(join(src, 'LICENSE.markdown'), join(dest, 'JSZIP-LICENSE.markdown'));
console.log('vendor/jszip.min.js と vendor/JSZIP-LICENSE.markdown を写しました（JSZip 3.10.1）。');
