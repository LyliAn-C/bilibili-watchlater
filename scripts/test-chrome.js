import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { record } from '../tests/fixtures.js';

const extension = resolve(process.argv[2] ?? 'dist/unpacked-1.0.0-rc.1');
const chrome = process.env.BWLO_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
await mkdir('tmp', { recursive: true });
const profile = resolve(await mkdtemp('tmp/chrome-'));
const browser = spawn(chrome, [
  '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  '--no-first-run', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
  `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });

let sequence = 0;
let buffer = '';
const pending = new Map();
const listeners = new Map();
let failure;
browser.on('error', (error) => { failure = error; });
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split('\0');
  buffer = lines.pop();
  for (const line of lines) {
    const message = JSON.parse(line);
    if (message.id) {
      const call = pending.get(message.id);
      if (!call) continue;
      pending.delete(message.id);
      clearTimeout(call.timer);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    } else {
      listeners.get(message.method)?.(message.params).catch((error) => { failure = error; });
    }
  }
});

let sessionId;
function command(method, params = {}, session = sessionId) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    if (failure) return reject(failure);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 12_000);
    pending.set(id, { resolve, reject, timer });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId: session }) + '\0');
  });
}

const origin = 'https://www.bilibili.com';
let uid = 9001;
let items = Array.from({ length: 25 }, (_, index) => {
  const item = record(index);
  item.arc_info.pic = '';
  return item;
});
let mediaRequests = 0;
const anchor = '/list/watchlater';
const id = (index) => record(index).bvid;

function html(url) {
  const initial = items.find((item) => item.bvid === url.searchParams.get('bvid')) ?? items[0];
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Synthetic playback</title>
    <style>
      body { margin: 0; padding: 28px; background: #f4f6f8; font: 14px system-ui, sans-serif }
      main { max-width: 390px; margin: auto; border: 1px solid #dce0e3; border-radius: 10px; overflow: hidden; background: white }
      .action-list-header { padding: 12px; font-weight: bold }
      #playlist-video-action-list-body { padding: 12px }
    </style>
    <main class="action-list-container">
      <div class="action-list-header"><div class="list-count">稍后再看 · 1/${items.length}</div></div>
      <div id="playlist-video-action-list-body">原生列表（合成测试）</div>
    </main><script>
      const root = document.querySelector('main');
      const records = ${JSON.stringify(items)};
      const watched = new Set();
      const fake = {
        $options: { name: 'ActionList' }, $store: { state: { watchlaterCfg: {} } },
        playlist: { type: 2 }, initFetched: true, bvid: ${JSON.stringify(initial.bvid)}, p: 1,
        listTotal: records.length,
        validResourceList: records.map(({ bvid, arc_info: arc }) =>
          ({ bvid, aid: arc.aid, cid: arc.cid, pages: arc.pages, type: 2 })),
        $watch(_read, listener) { watched.add(listener); return () => watched.delete(listener); },
        $broadcastWatchlater() {},
        async getPrevAndNextVideo({ offset }) {
          const index = this.validResourceList.findIndex((item) => item.bvid === this.bvid);
          return this.validResourceList[index + offset] || {};
        },
        switchVideo(item) {
          if (item.bvid) this.bvid = item.bvid;
          window.lastSwitch = item.bvid || 'stopped';
          watched.forEach((listener) => listener());
        },
      };
      const original = fake.getPrevAndNextVideo;
      root.__vue__ = fake;
      window.site = fake;
      window.original = original;
      const player = new EventTarget();
      const handoff = async (offset = 1) => fake.switchVideo(await fake.getPrevAndNextVideo({ offset }));
      player.addEventListener('ended', () => handoff());
      window.finish = () => player.dispatchEvent(new Event('ended'));
      window.next = () => handoff();
    </script></html>`;
}

listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
  const url = new URL(request.url);
  const headers = [];
  let content;
  if (url.origin === origin && url.pathname === anchor) {
    content = html(url);
    headers.push({ name: 'Content-Type', value: 'text/html; charset=utf-8' });
  } else if (url.hostname === 'api.bilibili.com') {
    assert.equal(request.method, 'GET');
    headers.push({ name: 'Access-Control-Allow-Origin', value: origin },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
      { name: 'Content-Type', value: 'application/json' });
    let data;
    if (url.pathname === '/x/web-interface/nav') {
      data = { isLogin: true, mid: uid };
    } else if (url.pathname === '/x/v2/history/toview/web') {
      data = { count: items.length, list: [] };
    } else if (url.pathname === '/x/v2/medialist/toview/web') {
      mediaRequests += 1;
      const start = (Number(url.searchParams.get('pn')) - 1) * 20;
      data = { count: items.length, has_more: start + 20 < items.length, list: items.slice(start, start + 20) };
    }
    assert.ok(data, `Unexpected API request ${url.pathname}`);
    content = JSON.stringify({ code: 0, data });
  } else {
    await command('Fetch.failRequest', { requestId, errorReason: 'Aborted' });
    return;
  }
  await command('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: headers,
    body: Buffer.from(content).toString('base64') });
});

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function until(expression) {
  for (let retry = 0; retry < 120; retry += 1) {
    if (await evaluate(expression)) return;
    await wait(100);
  }
  throw new Error(`Condition timed out: ${expression}; ${await evaluate(status)}`);
}

const panel = 'document.querySelector(".bwlo-sidebar")?.shadowRoot';
const status = `${panel}?.querySelector(".status").textContent`;
const totals = `${panel}?.querySelector(".totals").textContent`;
const setTitle = (title) => evaluate(`(() => {
  const field = ${panel}.querySelector('[data-key="title"]');
  field.value = ${JSON.stringify(title)};
  field.dispatchEvent(new Event("input"));
})()`);
const click = (action) => evaluate(`${panel}.querySelector('[data-action="${action}"]').click()`);
const setMode = (mode) => evaluate(`(() => {
  const field = ${panel}.querySelector('[data-key="mode"]');
  field.value = ${JSON.stringify(mode)};
  field.dispatchEvent(new Event("change"));
})()`);

try {
  const version = await command('Browser.getVersion');
  const { id: extensionId } = await command('Extensions.loadUnpacked', { path: extension });
  assert.ok(extensionId);
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await command('Target.attachToTarget', { targetId, flatten: true }));
  await command('Page.enable');
  await command('Fetch.enable', { patterns: [
    { urlPattern: 'https://www.bilibili.com/*' }, { urlPattern: 'https://api.bilibili.com/*' },
    { urlPattern: 'https://i0.hdslb.com/*' },
  ] });
  await command('Page.navigate', { url: origin + anchor });
  await until(`${totals}?.includes("全量 25 条")`);
  assert.equal(mediaRequests, 2);
  assert.equal(await evaluate('document.querySelectorAll(".bwlo-sidebar").length'), 1);
  console.log(`PASS A01/A08/A10 ${version.product}, unpacked load, two-page list, one sidebar`);

  await setTitle('视频 3');
  await until(`${status}.includes("增强队列已启用")`);
  assert.equal(await evaluate('site.bvid'), id(0));
  await evaluate('finish()');
  await until(`site.bvid === "${id(2)}"`);
  await evaluate('next()');
  await until('lastSwitch === "stopped"');
  await setTitle('no matching title');
  await evaluate('finish()');
  assert.equal(await evaluate('site.bvid'), id(2));
  await click('reset');
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  await evaluate('next()');
  await until(`site.bvid === "${id(3)}"`);
  console.log('PASS A03/A05 synthetic ended, next, out-of-range current, empty results, native reset');

  await setTitle('视频 25');
  await until(`${status}.includes("增强队列已启用")`);
  await evaluate('site.validResourceList = site.validResourceList.slice(0, 20)');
  await evaluate('finish()');
  await until(`window.site?.bvid === "${id(24)}" && ${status}?.includes("增强队列已启用")`);
  assert.ok((await evaluate('location.search')).includes(id(24)));
  await setTitle('视频 2');
  await setMode('random');
  const visited = new Set([id(24)]);
  for (let index = 0; index < 6; index += 1) {
    await evaluate('next()');
    const current = await evaluate('site.bvid');
    if (await evaluate('lastSwitch === "stopped"')) break;
    assert.ok(!visited.has(current));
    assert.ok(current === id(1) || items.slice(19).some((item) => item.bvid === current));
    visited.add(current);
  }
  assert.equal(visited.size, 7);
  await evaluate('next()');
  await until('lastSwitch === "stopped"');
  console.log('PASS A05 synthetic next outside native window, full navigation and random exhaustion');

  await setMode('sequence');
  if (process.env.BWLO_SCREENSHOT === '1') {
    await command('Emulation.setDeviceMetricsOverride', {
      width: 450, height: 620, deviceScaleFactor: 1, mobile: false,
    });
    const shot = await command('Page.captureScreenshot', { format: 'png' });
    await writeFile('dist/sidebar-synthetic-preview.png', Buffer.from(shot.data, 'base64'));
  }

  await setTitle('视频 2');
  await until(`${status}.includes("增强队列已启用")`);
  items = items.slice(0, 24);
  await evaluate(`site.listTotal = 24;
    site.validResourceList = site.validResourceList.slice(0, 24);
    site.$broadcastWatchlater({ action: "delete" });
    site.switchVideo({ bvid: site.bvid });`);
  await until(`${totals}.includes("全量 24 条")`);
  await click('toggle');
  await until(`${panel}.querySelector(".controls").hidden`);
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#playlist-video-action-list-body")).display'), 'block');
  await click('toggle');
  await until(`${totals}.includes("全量 24 条")`);
  await command('Page.navigate', { url: origin + anchor + '?reload=1' });
  await until(`${panel}?.querySelector('[data-key="title"]').value === "视频 2"`);
  uid = 9002;
  await click('refresh');
  await until(`${status}?.includes("使用原生队列")`);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="title"]').value`), '');
  console.log('PASS A06/A07 synthetic native mutation, disable/enable, settings reload and account isolation');

  await setTitle('视频 2');
  await until(`${status}?.includes("增强队列已启用")`);
  await evaluate(`document.querySelector("main").__vue__ = null;
    document.dispatchEvent(new CustomEvent("bwlo:probe"));`);
  await until(`${status}?.includes("暂未识别原生播放器")`);
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  console.log('PASS A09 unsupported native structure restores original handoff');

  const browserSession = sessionId;
  sessionId = undefined;
  await command('Extensions.uninstall', { id: extensionId });
  sessionId = browserSession;
  await command('Page.navigate', { url: origin + anchor + '?removed=1' });
  await until('location.search === "?removed=1" && window.site && document.readyState === "complete"');
  assert.equal(await evaluate('Boolean(document.querySelector(".bwlo-sidebar"))'), false);
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  console.log('PASS A10 unload restores untouched native playback on page reload');
} finally {
  browser.kill();
}
