// テストの最初に読む。src/core は globalThis.JSZip を使うので、ここで入れる。
import JSZip from 'jszip';

globalThis.JSZip = JSZip;
