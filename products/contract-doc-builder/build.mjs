// src/ と vendor/ を1つのHTMLにまとめる（依存なし）。npm run build
//   contract-doc-builder.html  ← src/ui/index.html + style.css + JSZip + src/core/* + src/ui/pickers.js + src/ui/app.js
//   day1/day1-check.html       ← src/day1/day1.html + JSZip + src/core/* + src/day1/day1.js
// 約束（仕様「まとめ方の約束」）:
//   - import は1行の `import { a, b } from './x.js';` だけ。build はこの行を消す。
//   - export は `export function` / `export async function` / `export const` だけ。build は `export ` を取る。
//   - いちばん外側の名前が重なれば止まる。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));

const CORE_FILES = [
  'messages.js', 'values.js', 'markers.js', 'naming.js', 'xlsx-read.js', 'input-sheet.js',
  'templates.js', 'validate.js', 'fill-xlsx.js', 'fill-docx.js', 'fill.js', 'create.js',
].map((f) => join('src', 'core', f));
const UI_FILES = ['pickers.js', 'app.js'].map((f) => join('src', 'ui', f));
const DAY1_FILES = [join('src', 'day1', 'day1.js')];

const JSZIP_COMMENT = '<!-- JSZip v3.10.1 (MIT License) https://stuk.github.io/jszip/ -->';
const FORBIDDEN = ['src="http', "src='http", 'href="http', "href='http", 'fetch(', 'import('];

class BuildError extends Error {}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

// 1つのモジュールを、つなげられる形にする。戻り値: { code, names: [{ name, line }] }
function processModule(rel) {
  const lines = read(rel).replace(/^\uFEFF/, '').split(/\r?\n/);
  const out = [];
  const names = [];
  lines.forEach((line, i) => {
    const where = `${rel}:${i + 1}`;
    if (/^\s*import\s*\{[^}]*\}\s*from\s*['"]\.{1,2}\/[^'"]+['"]\s*;?\s*$/.test(line)) return; // 消す
    if (/^\s*import\b/.test(line)) throw new BuildError(`${where}: import は1行の「import { a, b } from './x.js';」の形だけにしてください`);
    let l = line;
    if (/^export\b/.test(l)) {
      const m = /^export\s+((?:async\s+)?function\b|const\b)/.exec(l);
      if (!m) throw new BuildError(`${where}: export は export function / export async function / export const だけにしてください`);
      l = l.replace(/^export\s+/, '');
    } else if (/^\s+export\b/.test(l)) {
      throw new BuildError(`${where}: export はいちばん外側（行の先頭）にだけ書いてください`);
    }
    const fn = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(l);
    const decl = /^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/.exec(l);
    const m = fn || decl;
    if (m) names.push({ name: m[1], where });
    out.push(l);
  });
  return { code: `// ---- ${rel.split('\\').join('/')} ----\n${out.join('\n')}`, names };
}

function bundleScript(files) {
  const seen = new Map();
  const parts = [];
  for (const rel of files) {
    if (!existsSync(join(ROOT, rel))) throw new BuildError(`${rel} がありません`);
    const { code, names } = processModule(rel);
    for (const n of names) {
      if (seen.has(n.name)) throw new BuildError(`いちばん外側の名前「${n.name}」が重なっています: ${seen.get(n.name)} と ${n.where}`);
      seen.set(n.name, n.where);
    }
    parts.push(code);
  }
  const jszip = read(join('vendor', 'jszip.min.js'));
  const ours = parts.join('\n\n');
  const js = `${jszip}\n;(function () {\n'use strict';\n${ours}\n})();\n`;
  if (js.includes('<!--')) throw new BuildError('JS の中に「<!--」があります。HTMLの中で壊れるので、文字を分けて書いてください（例: \'<!\' + \'--\'）');
  return js.replace(/<\/script/gi, '<\\/script');
}

function assemble(htmlRel, cssRel, jsFiles, outRel) {
  let html = read(htmlRel);
  if (!html.includes('<!--SCRIPT-->')) throw new BuildError(`${htmlRel} に <!--SCRIPT--> がありません`);
  if (html.includes('<!--STYLE-->')) {
    if (!cssRel || !existsSync(join(ROOT, cssRel))) throw new BuildError(`${htmlRel} に <!--STYLE--> がありますが ${cssRel} がありません`);
    const css = read(cssRel);
    if (/<\/style/i.test(css)) throw new BuildError(`${cssRel} に </style が入っています`);
    html = html.replace('<!--STYLE-->', () => `<style>\n${css}\n</style>`);
  }
  const js = bundleScript(jsFiles);
  html = html.replace('<!--SCRIPT-->', () => `<script>\n${js}</script>`);
  // 先頭近くに JSZip の表記
  if (/^\s*<!DOCTYPE[^>]*>/i.test(html)) html = html.replace(/^(\s*<!DOCTYPE[^>]*>)/i, (m) => `${m}\n${JSZIP_COMMENT}`);
  else html = `${JSZIP_COMMENT}\n${html}`;

  for (const f of FORBIDDEN) {
    if (html.includes(f)) throw new BuildError(`${outRel} に外部の読み込み「${f}」が入っています。通信なしにしてください`);
  }
  if (/<(?:link|script)\b[^>]*\s(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(html)) {
    throw new BuildError(`${outRel} に外部の読み込み（<link> / <script src>）が入っています`);
  }
  mkdirSync(dirname(join(ROOT, outRel)), { recursive: true });
  writeFileSync(join(ROOT, outRel), html);
  console.log(`作りました: ${outRel}（${Math.round(Buffer.byteLength(html) / 1024)} KB）`);
}

function checkCoreList() {
  const dir = join(ROOT, 'src', 'core');
  const listed = new Set(CORE_FILES.map((f) => relative(dir, join(ROOT, f))));
  const missing = readdirSync(dir).filter((f) => f.endsWith('.js') && !listed.has(f));
  if (missing.length) throw new BuildError(`src/core/ に build の一覧にないファイルがあります: ${missing.join(', ')}（build.mjs の CORE_FILES に足してください）`);
}

let failed = false;
function step(label, fn) {
  try {
    fn();
  } catch (err) {
    failed = true;
    if (err instanceof BuildError) console.error(`止まりました（${label}）: ${err.message}`);
    else throw err;
  }
}

step('確認', checkCoreList);
if (!failed) {
  step('1日目の確認用', () => assemble(join('src', 'day1', 'day1.html'), null, [...CORE_FILES, ...DAY1_FILES], join('day1', 'day1-check.html')));
  step('本体', () => assemble(join('src', 'ui', 'index.html'), join('src', 'ui', 'style.css'), [...CORE_FILES, ...UI_FILES], 'contract-doc-builder.html'));
}
if (failed) process.exitCode = 1;
