import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Script } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = async (path) => (await readFile(new URL(path, root), 'utf8')).replaceAll('\r\n', '\n').trimEnd();
const manifest = JSON.parse(await read('manifest.json'));
const matches = manifest.content_scripts[0].matches;
const header = [
  '// ==UserScript==',
  '// @name         Bilibili 稍后再看增强',
  '// @namespace    bilibili-watchlater-organizer',
  `// @version      ${manifest.version}`,
  '// @description  在哔哩哔哩稍后再看播放页按 UP 主、标题和时长筛选，排序或随机连播，定位当前视频，复制 BV 号，打开 UP 主主页或单条移除视频。',
  '// @author       LyliAn-C',
  '// @homepageURL  https://github.com/LyliAn-C/bilibili-watchlater',
  '// @supportURL   https://github.com/LyliAn-C/bilibili-watchlater/issues',
  ...matches.map((match) => `// @match        ${match}`),
  '// @run-at       document-idle',
  '// @noframes',
  '// @sandbox      raw',
  '// @grant        GM_getValue',
  '// @grant        GM_setValue',
  '// ==/UserScript==',
].join('\n');

// The shared modules use only named, single-line imports. Check their bindings
// before placing the declarations in one private userscript scope.
const modules = new Map();
async function bundleModule(name) {
  const source = await read(`src/${name}.js`);
  const exports = new Set();
  const code = source.replace(/^import \{ ([\w, ]+) \} from '\.\/(\w+)\.js';\n/gm, (_, names, from) => {
    for (const binding of names.split(', ')) {
      if (!modules.get(from)?.has(binding)) throw new Error(`Missing ${from}.${binding} in ${name}`);
    }
    return '';
  }).replace(/^export ((?:async )?(?:function|class|const) (\w+))/gm, (_, declaration, binding) => {
    exports.add(binding);
    return declaration;
  });
  modules.set(name, exports);
  return `// src/${name}.js\n${code.trim()}`;
}

const parts = [header, "(() => {\n'use strict';"];
for (const name of ['theme', 'model', 'data', 'queue', 'sidebar', 'controller']) {
  parts.push(await bundleModule(name));
}
parts.push(
  `const nativeCss = ${JSON.stringify(await read('src/native.css'))};`,
  `const sidebarCss = ${JSON.stringify(await read('src/sidebar.css'))};`,
  'function installPageBridge() {',
  await read('src/page-bridge.js'),
  '}',
  await read('src/userscript.js'),
  '})();\n',
);
const script = parts.join('\n\n');
new Script(script, { filename: 'bilibili-watchlater-organizer.user.js' });
if (/\bchrome\.|\bimport\s*\(/.test(script)) throw new Error('Unexpected extension dependency');
await mkdir(new URL('dist/', root), { recursive: true });
await writeFile(new URL('dist/bilibili-watchlater-organizer.user.js', root), script);
console.log(`Built dist/bilibili-watchlater-organizer.user.js (${manifest.version_name})`);
