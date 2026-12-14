import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { record } from '../tests/fixtures.js';

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
const userscriptMode = process.argv[2] === '--userscript';
const extension = userscriptMode ? null : resolve(process.argv[2] ?? `dist/unpacked-${manifest.version_name}`);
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
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId: session ?? undefined }) + '\0');
  });
}

const origin = 'https://www.bilibili.com';
const outside = 'https://outside.test';
let uid = 9001;
let items = Array.from({ length: 25 }, (_, index) => {
  const item = record(index);
  item.arc_info.pic = '';
  return item;
});
let mediaRequests = 0;
let metadataRequests = 0;
let nativeWindowRequests = 0;
let deleteRequests = 0;
let refuseDelete = false;
let duplicateTail = false;
const anchor = '/list/watchlater';
const legacy = '/medialist/play/watchlater';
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
      const nativeItem = ({ index, bvid, arc_info: arc }) =>
        ({ index, bvid, aid: arc.aid, cid: arc.cid, pages: arc.pages, type: 2 });
      const storeState = {
        watchlaterCfg: {}, cursor: { bvid: '', oid: 0, otype: 2 }, direction: false,
        listResetting: false, resourceListLoadTs: 0, listError: { code: 200 },
        listTotal: records.length, resourceList: records.map(nativeItem),
      };
      class NativeRow {
        constructor({ parent, propsData }, mounted = false) {
          this.parent = parent;
          this.info = propsData.info;
          this.mounted = mounted;
          this.$options = { name: 'ActionListItem' };
          this.handlers = new Set();
        }
        $on(_name, handler) { this.handlers.add(handler); }
        $off(_name, handler) { this.handlers.delete(handler); }
        $destroy() { window.detachedDestroyed = true; }
        async itemDelete(item) {
          if (!(this instanceof NativeRow)) throw new Error('Component instance required');
          const response = await fetch('https://www.bilibili.com/x/v2/history/toview/del', {
            method: 'POST', body: new URLSearchParams({ bvids: item.bvid })
          });
          if ((await response.json()).code !== 0) return;
          if (this.mounted) this.parent.handleAfterDelete(item);
          this.handlers.forEach((handler) => handler());
          this.parent.$broadcastWatchlater({ action: 'delete', video: { aid: item.aid } });
        }
      }
      const fake = {
        $el: root,
        $options: { name: 'ActionList', components: { ActionListItem: NativeRow } },
        $store: { state: storeState, commit(name, value) {
          const key = name[3].toLowerCase() + name.slice(4);
          storeState[key] = value;
          watched.forEach((listener) => listener());
        } },
        playlist: { type: 2 }, initFetched: true, bvid: ${JSON.stringify(initial.bvid)}, p: 1,
        userInfo: { isLogin: true, mid: ${uid} }, isRandomPlay: false,
        get resourceList() { return storeState.resourceList; },
        set resourceList(value) { storeState.resourceList = value; },
        get listTotal() { return storeState.listTotal; },
        set listTotal(value) { storeState.listTotal = value; },
        get $children() {
          return this.resourceList.map((info) => new NativeRow({ parent: this, propsData: { info } }, true));
        },
        get validResourceList() { return this.resourceList; },
        set validResourceList(items) { this.resourceList = items; },
        restoreWindow() { this.resourceList = records.map(nativeItem); },
        async loadResourceList() {
          const params = new URLSearchParams({ bvid: storeState.cursor.bvid, with_current: 'true' });
          if (this.refuseWindow) params.set('mockRefusal', '1');
          const response = await fetch('https://api.bilibili.com/x/v2/medialist/toview/web?' + params);
          const payload = await response.json();
          this.$store.commit('setListError', { code: payload.code === 0 ? 200 : 404 });
          if (payload.code === 0) {
            this.$store.commit('setResourceList', payload.data.list.map(nativeItem));
            this.$store.commit('setListTotal', payload.data.count);
          }
        },
        t(key) { return key; },
        setResourceList(items) { this.resourceList = items; },
        setListTotal(total) { this.listTotal = total; watched.forEach((listener) => listener()); },
        handleAfterDelete(item) {
          this.setResourceList(this.resourceList.filter(({ bvid }) => bvid !== item.bvid));
          this.setListTotal(this.listTotal - 1);
        },
        changeAccount(uid) {
          this.userInfo = { isLogin: true, mid: uid };
          watched.forEach((listener) => listener());
        },
        $watch(_read, listener) { watched.add(listener); return () => watched.delete(listener); },
        $broadcastWatchlater() {},
        async getPrevAndNextVideo({ offset }) {
          const index = this.validResourceList.findIndex((item) => item.bvid === this.bvid);
          return this.validResourceList[index + offset] || {};
        },
        switchVideo(item) {
          if (item.bvid) {
            window.switchCount = (window.switchCount ?? 0) + 1;
            this.bvid = item.bvid;
            history.replaceState(null, '', '?bvid=' + item.bvid);
          }
          window.lastSwitch = item.bvid || 'stopped';
          watched.forEach((listener) => listener());
        },
      };
      const original = fake.getPrevAndNextVideo;
      if (location.pathname === '/medialist/play/watchlater') {
        // Hydration can finish after document-idle without another DOM mutation.
        setTimeout(() => { root.__vue__ = fake; }, 400);
      } else {
        root.__vue__ = fake;
      }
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
  if (url.origin === outside) {
    content = '<!doctype html><title>Unrelated site fixture</title><p>Unrelated page</p>';
    headers.push({ name: 'Content-Type', value: 'text/html; charset=utf-8' });
  } else if (url.origin === origin && [anchor, legacy, anchor + '-other'].includes(url.pathname)) {
    content = html(url);
    headers.push({ name: 'Content-Type', value: 'text/html; charset=utf-8' });
  } else if (url.origin === origin && url.pathname === '/x/v2/history/toview/del') {
    assert.equal(request.method, 'POST');
    deleteRequests += 1;
    const bvid = new URLSearchParams(request.postData).get('bvids');
    assert.ok(items.some((item) => item.bvid === bvid));
    if (!refuseDelete) items = items.filter((item) => item.bvid !== bvid);
    content = JSON.stringify({ code: refuseDelete ? -400 : 0 });
    headers.push({ name: 'Content-Type', value: 'application/json' });
  } else if (url.hostname === 'api.bilibili.com') {
    assert.equal(request.method, 'GET');
    headers.push({ name: 'Access-Control-Allow-Origin', value: origin },
      { name: 'Access-Control-Allow-Credentials', value: 'true' },
      { name: 'Content-Type', value: 'application/json' });
    let data;
    if (url.pathname === '/x/v2/history/toview/web') {
      metadataRequests += 1;
      data = { count: items.length, list: [] };
    } else if (url.pathname === '/x/v2/medialist/toview/web') {
      const cursor = url.searchParams.get('bvid');
      if (cursor) nativeWindowRequests += 1;
      else mediaRequests += 1;
      const start = cursor ? items.findIndex((item) => item.bvid === cursor) : (Number(url.searchParams.get('pn')) - 1) * 20;
      const list = items.slice(start, start + 20);
      if (!cursor && duplicateTail && start === 20) list.push(items[0]);
      data = { count: items.length, has_more: start + 20 < items.length, list };
    }
    assert.ok(data, `Unexpected API request ${url.pathname}`);
    content = JSON.stringify({ code: url.searchParams.has('mockRefusal') ? -400 : 0, data });
  } else {
    await command('Fetch.failRequest', { requestId, errorReason: 'Aborted' });
    return;
  }
  await command('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: headers,
    body: Buffer.from(content).toString('base64') });
});

async function evaluate(expression, context = sessionId) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, context);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function until(expression, context = sessionId) {
  for (let retry = 0; retry < 120; retry += 1) {
    if (await evaluate(expression, context)) return;
    await wait(100);
  }
  throw new Error(`Condition timed out: ${expression}; ${await evaluate(status)}`);
}

const panel = 'document.querySelector(".bwlo-sidebar")?.shadowRoot';
const status = `${panel}?.querySelector(".status").textContent`;
const totals = `${panel}?.querySelector(".totals").textContent`;
const notice = `${panel}?.querySelector(".quick-notice")`;
const setTitle = (title) => evaluate(`(() => {
  const field = ${panel}.querySelector('[data-key="title"]');
  field.value = ${JSON.stringify(title)};
  field.dispatchEvent(new Event("input"));
})()`);
const click = (action) => evaluate(`${panel}.querySelector('[data-action="${action}"]').click()`);
const cardSelector = (bvid) => `.result:has(button[data-bwlo-delete="${bvid}"])`;
async function trustedClick(selector, farEdge = false) {
  const { x, y } = await evaluate(`(() => {
    const node = ${panel}.querySelector(${JSON.stringify(selector)});
    node.scrollIntoView({ block: 'nearest' });
    const rect = node.getBoundingClientRect();
    return { x: ${farEdge} ? rect.right - 5 : rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
const dialogOpen = `${panel}.querySelector('dialog').open`;
async function confirmDelete(selector) {
  await trustedClick(selector);
  await until(dialogOpen);
  await trustedClick('.confirm-delete');
}
const setMode = (mode) => evaluate(`(() => {
  const field = ${panel}.querySelector('[data-key="mode"]');
  field.value = ${JSON.stringify(mode)};
  field.dispatchEvent(new Event("change"));
})()`);

// Exercise the actual bundle with a small storage stand-in in the disposable
// fixture profile. Run it twice to catch duplicate listeners and mount races.
async function installUserscriptFixture() {
  const script = await readFile('dist/bilibili-watchlater-organizer.user.js', 'utf8');
  const values = (key) => [...script.matchAll(new RegExp('^// @' + key + ' +(.+)$', 'gm'))].map((match) => match[1]);
  assert.deepEqual(values('match'), manifest.content_scripts[0].matches);
  assert.deepEqual(values('grant'), ['GM_getValue', 'GM_setValue']);
  assert.deepEqual(values('sandbox'), ['raw']);
  assert.deepEqual(values('version'), [manifest.version]);
  assert.doesNotMatch(script, /@(?:require|connect|include)\b/);
  const { identifier } = await command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.addEventListener('DOMContentLoaded', () => {
      const GM_getValue = (key, fallback) => JSON.parse(localStorage.getItem(key)) ?? fallback;
      const GM_setValue = (key, value) => localStorage.setItem(key, JSON.stringify(value));
      function run() {
        ${script}
      }
      run();
      run();
    }, { once: true });`,
  });
  return identifier;
}

async function toolbarCheck(extensionId, targetId) {
  await command('Target.activateTarget', { targetId }, null);
  const { targetInfos } = await command('Target.getTargets', {}, null);
  const worker = targetInfos.find(({ url, type }) =>
    type === 'service_worker' && url === `chrome-extension://${extensionId}/src/action.js`);
  assert.ok(worker, 'Expected the action service worker to be active');
  const { sessionId: workerSession } = await command('Target.attachToTarget', {
    targetId: worker.targetId, flatten: true,
  }, null);
  const tabId = await evaluate(
    'chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => tab?.id)', workerSession);
  assert.ok(Number.isInteger(tabId));
  return (enabled) => until(`chrome.action.isEnabled(${tabId}).then(value => value === ${enabled})`, workerSession);
}

try {
  const version = await command('Browser.getVersion');
  const extensionId = userscriptMode ? null : (await command('Extensions.loadUnpacked', { path: extension })).id;
  if (!userscriptMode) assert.ok(extensionId);
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await command('Target.attachToTarget', { targetId, flatten: true }));
  await command('Page.enable');
  const scriptId = userscriptMode ? await installUserscriptFixture() : null;
  await command('Fetch.enable', { patterns: [
    { urlPattern: 'https://www.bilibili.com/*' }, { urlPattern: 'https://api.bilibili.com/*' },
    { urlPattern: 'https://i0.hdslb.com/*' }, { urlPattern: 'https://space.bilibili.com/*' },
    { urlPattern: `${outside}/*` },
  ] });
  await command('Page.navigate', { url: origin + anchor });
  await until(`${totals}?.includes("全量 25 条")`);
  assert.equal(mediaRequests, 2);
  assert.equal(metadataRequests, 1, 'Missing covers should trigger one supplementary read');
  assert.equal(await evaluate('document.querySelectorAll(".bwlo-sidebar").length'), 1);
  console.log(`PASS A01/A08/A10 ${version.product}, ${userscriptMode ? 'userscript with mock GM storage' : 'unpacked extension'}, two-page list, one sidebar`);

  const menu = `${panel}.querySelector('.more-settings')`;
  const section = `${panel}.querySelector('section')`;
  const panelHeight = `${section}.getBoundingClientRect().height`;
  const panelBottom = `${section}.getBoundingClientRect().bottom`;
  const fitsViewport = `Math.abs(${panelBottom} + scrollY - (visualViewport.height - 28)) <= 1`;
  const viewport = `${panel}.querySelector('.results-viewport')`;
  const viewportHeight = `${viewport}.clientHeight`;
  await until(`getComputedStyle(${section}).display === 'grid'`);
  await until(fitsViewport);
  const baseHeight = await evaluate(panelHeight);
  const baseResultsHeight = await evaluate(viewportHeight);
  assert.equal(await evaluate(`${menu}.open`), false);
  assert.equal(await evaluate(`${panel}.querySelectorAll('.filters > .uploaders, .filters > [data-key="title"]').length`), 2);
  assert.equal(await evaluate(`${menu}.querySelectorAll('details').length`), 0);
  assert.equal(await evaluate(`${menu}.querySelectorAll('select, [data-action], .card-options input').length`), 14);
  await trustedClick('.more-settings > summary');
  await until(`${menu}.open`);
  assert.equal(await evaluate(`${menu}.querySelector('[data-key="confirmDelete"]').checked`), true);
  const currentRow = `${panel}.querySelector('.result[aria-current="true"]')`;
  assert.equal(await evaluate(`getComputedStyle(${currentRow}.querySelector('.result-title')).fontSize`), '14px');
  const emulate = (value) => command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value }],
  });
  const theme = (selector, value) => evaluate(`(() => {
    const field = ${menu}.querySelector('${selector}');
    field.value = "${value}";
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('change'));
  })()`);
  const scheme = `getComputedStyle(${section}).colorScheme`;
  const background = `getComputedStyle(${section}).backgroundColor`;
  const requestsBeforeTheme = mediaRequests;
  await emulate('dark');
  await until(`${scheme} === 'dark'`);
  assert.equal(await evaluate(background), 'rgb(32, 35, 41)');
  await theme('[data-color="background"]', '#112233');
  assert.equal(await evaluate(background), 'rgb(17, 34, 51)');
  await theme('[data-color="text"]', '#112233');
  assert.notEqual(await evaluate(`getComputedStyle(${section}).color`), 'rgb(17, 34, 51)');
  await theme('[data-color="accent"]', '#ff88aa');
  await emulate('light');
  await until(`${scheme} === 'light'`);
  assert.equal(await evaluate(background), 'rgb(255, 255, 255)');
  await theme('.theme-mode', 'dark');
  assert.equal(await evaluate(background), 'rgb(17, 34, 51)');
  await evaluate(`${menu}.querySelector('.reset-colors').click()`);
  assert.equal(await evaluate(background), 'rgb(32, 35, 41)');
  if (process.env.BWLO_THEME_PREVIEW === '1') {
    await evaluate(`${panel}.querySelector('.reset-colors').scrollIntoView({ block: 'nearest' })`);
    const shot = await command('Page.captureScreenshot', { format: 'png' });
    await writeFile('tmp/theme-preview.png', Buffer.from(shot.data, 'base64'));
  }
  await theme('.theme-mode', 'auto');
  assert.equal(await evaluate(scheme), 'light');
  assert.equal(mediaRequests, requestsBeforeTheme);
  assert.equal(await evaluate(panelHeight), baseHeight);
  console.log('PASS browser theme, manual override, independent colors, reset, no extra list requests');
  assert.notEqual(await evaluate(`getComputedStyle(${currentRow}).backgroundColor`), await evaluate(background));
  assert.equal(await evaluate(panelHeight), baseHeight);
  assert.ok(await evaluate(viewportHeight) < baseResultsHeight);
  const originalList = 'getComputedStyle(document.querySelector("#playlist-video-action-list-body")).display';
  const nativeButton = '[data-action="native"]';
  const nativeLabel = `${panel}.querySelector('${nativeButton}').textContent`;
  assert.ok((await evaluate(status)).includes('使用原生队列'));
  assert.equal(await evaluate(originalList), 'none');
  assert.equal(await evaluate(nativeLabel), '开启原生列表');
  await trustedClick(nativeButton);
  assert.equal(await evaluate(originalList), 'block');
  assert.equal(await evaluate(nativeLabel), '关闭原生列表');
  await trustedClick(nativeButton);
  assert.equal(await evaluate(originalList), 'none');
  assert.equal(await evaluate(nativeLabel), '开启原生列表');
  const details = `${panel}.querySelector('.result .details').textContent`;
  assert.match(await evaluate(details), /发布 .*加入 /);
  await trustedClick('[data-key="showAddedDate"]');
  assert.match(await evaluate(details), /发布 /);
  assert.doesNotMatch(await evaluate(details), /加入 /);
  await trustedClick('[data-key="showPublishedDate"]');
  await trustedClick('[data-key="showAddedDate"]');
  assert.match(await evaluate(details), /加入 /);
  assert.doesNotMatch(await evaluate(details), /发布 /);
  console.log('PASS independent card dates and native list visibility with all uploaders selected');
  const copyControl = `${panel}.querySelector('.result .copy-bvid')`;
  assert.match(await evaluate(details), /UID /);
  assert.equal(await evaluate(`${copyControl}.textContent`), id(0));
  await trustedClick('[data-key="showUploaderUid"]');
  assert.doesNotMatch(await evaluate(details), /UID /);
  assert.ok((await evaluate(details)).includes(id(0)));
  await trustedClick('[data-key="showBvid"]');
  assert.equal(await evaluate(`${copyControl}.textContent`), '复制 BV 号');
  assert.equal(await evaluate(`${copyControl}.getAttribute('aria-label')`), '复制 BV 号');
  assert.ok(!(await evaluate(details)).includes(id(0)));
  await trustedClick('[data-key="copyBvid"]');
  assert.equal(await evaluate(`Boolean(${copyControl})`), false);
  assert.match(await evaluate(details), /^加入 /);
  await trustedClick('[data-key="showBvid"]');
  assert.equal(await evaluate(`Boolean(${copyControl})`), false);
  assert.ok((await evaluate(details)).startsWith(id(0)));
  await trustedClick('[data-key="copyBvid"]');
  await trustedClick('[data-key="showBvid"]');
  assert.equal(await evaluate(`${copyControl}.textContent`), '复制 BV 号');
  console.log('PASS UID visibility and all BV display and copy combinations');
  await trustedClick('.uploaders > summary');
  assert.equal(await evaluate(panelHeight), baseHeight);
  await trustedClick('.uploaders > summary');
  await trustedClick('.more-settings > summary');
  await until(`!${menu}.open`);
  assert.equal(await evaluate(viewportHeight), baseResultsHeight);
  await setTitle('no such title');
  assert.equal(await evaluate(panelHeight), baseHeight);
  assert.equal(await evaluate(`${panel}.querySelector('.empty').hidden`), false);
  assert.equal(await evaluate(`Boolean(${panel}.querySelector('[data-action="resize"]'))`), false);
  await setTitle('');
  await evaluate(`(() => {
    const spacer = document.createElement('div');
    spacer.id = 'fixture-inset';
    spacer.style.height = '106px';
    document.querySelector('main').before(spacer);
  })()`);
  await until(fitsViewport);
  assert.ok(await evaluate(panelHeight) < baseHeight);
  await command('Emulation.setDeviceMetricsOverride', {
    width: 450, height: 520, deviceScaleFactor: 1.25, mobile: false,
  });
  await until(fitsViewport);
  assert.equal(await evaluate('devicePixelRatio'), 1.25);
  const beforeScroll = await evaluate(`({ height: ${panelHeight}, results: ${viewportHeight},
    bottom: ${panelBottom} + scrollY })`);
  await evaluate(`(() => {
    const tail = document.createElement('div');
    tail.id = 'fixture-scroll-tail';
    tail.style.height = '900px';
    document.body.append(tail);
    window.scrollTo(0, 120);
  })()`);
  await until('scrollY === 120');
  const waitForLayout = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await waitForLayout();
  assert.equal(await evaluate(panelHeight), beforeScroll.height);
  assert.equal(await evaluate(viewportHeight), beforeScroll.results);
  assert.equal(await evaluate(`${panelBottom} + scrollY`), beforeScroll.bottom);

  // A layout measurement triggered by viewport resizing must also use the document position.
  await command('Emulation.setDeviceMetricsOverride', {
    width: 450, height: 550, deviceScaleFactor: 1.25, mobile: false,
  });
  await until(fitsViewport);
  assert.equal(await evaluate('scrollY'), 120);
  assert.ok(Math.abs(await evaluate(panelHeight) - beforeScroll.height - 30) <= 1);
  const beforeExternalShift = await evaluate(`({ height: ${panelHeight}, results: ${viewportHeight} })`);
  await evaluate(`document.querySelector('#fixture-inset').style.height = '666px'; window.scrollTo(0, 680);`);
  await until('scrollY === 680');
  await evaluate(`window.dispatchEvent(new Event('resize'))`);
  await waitForLayout();
  assert.deepEqual(await evaluate(`({ height: ${panelHeight}, results: ${viewportHeight} })`), beforeExternalShift);
  await evaluate(`document.querySelector('#fixture-inset').style.height = '106px';`);
  await evaluate('window.scrollTo(0, 0)');
  await until('scrollY === 0');
  await evaluate('document.querySelector("#fixture-scroll-tail").remove()');
  await evaluate('document.querySelector("#fixture-inset").remove()');
  await command('Emulation.clearDeviceMetricsOverride');
  await until(fitsViewport);
  assert.equal(await evaluate(panelHeight), baseHeight);
  console.log('PASS sidebar keeps its height on page scroll and external layout shifts at 125% scaling');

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
  const beforeCrossing = mediaRequests;
  await evaluate('site.validResourceList = site.validResourceList.slice(0, 20); window.sameDocument = true;');
  await evaluate('finish()');
  await until(`window.site?.bvid === "${id(24)}" && ${status}?.includes("增强队列已启用")`);
  assert.ok((await evaluate('location.search')).includes(id(24)));
  assert.equal(await evaluate('sameDocument'), true);
  assert.equal(mediaRequests, beforeCrossing);
  assert.equal(nativeWindowRequests, 1);
  await setTitle('视频 2');
  await evaluate('site.refuseWindow = true');
  await trustedClick(cardSelector(id(1)), true);
  await until(`${status}.includes("暂未加载目标稿件")`);
  assert.equal(await evaluate('site.resourceList.length'), 1);
  assert.equal(await evaluate('site.bvid'), id(24));
  await evaluate('site.refuseWindow = false');
  await trustedClick(cardSelector(id(1)), true);
  await until(`site.bvid === "${id(1)}"`);
  assert.equal(mediaRequests, beforeCrossing);
  assert.equal(nativeWindowRequests, 3);
  await evaluate(`site.restoreWindow(); site.switchVideo({ bvid: "${id(24)}" });`);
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
  console.log('PASS A05 native cursor switch, rollback, same document and random exhaustion');

  await setMode('sequence');
  const fromCard = cardSelector(id(1));
  const uploader = await evaluate(`${panel}.querySelector('${fromCard} a.card-action').href`);
  assert.equal(uploader, 'https://space.bilibili.com/1001');
  assert.equal(await evaluate(`${panel}.querySelector('${fromCard} a.card-action').target`), '_blank');
  await command('Browser.grantPermissions', {
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin,
  }, null);
  const beforeCopy = await evaluate('site.bvid');
  assert.equal(await evaluate(`${panel}.querySelector('${fromCard} .copy-bvid').textContent`), '复制 BV 号');
  await trustedClick(`${fromCard} .copy-bvid`);
  await until(`!${notice}.hidden && ${notice}.textContent === "已复制 BV 号"`);
  assert.equal(await evaluate('navigator.clipboard.readText()'), id(1));
  assert.equal(await evaluate('site.bvid'), beforeCopy);
  await trustedClick(fromCard, true);
  await until(`site.bvid === "${id(1)}"`);
  if (process.env.BWLO_SCREENSHOT === '1') {
    await until(`${notice}.hidden`);
    await command('Emulation.setDeviceMetricsOverride', {
      width: 450, height: 620, deviceScaleFactor: 1, mobile: false,
    });
    await until(fitsViewport);
    const shot = await command('Page.captureScreenshot', { format: 'png' });
    await writeFile('dist/sidebar-synthetic-preview.png', Buffer.from(shot.data, 'base64'));
  }
  await evaluate(`for (const field of ${panel}.querySelectorAll('[data-key="uploaderLink"], [data-key="copyBvid"]')) {
    field.checked = false; field.dispatchEvent(new Event('change'));
  }`);
  assert.equal(await evaluate(`${panel}.querySelectorAll('.copy-bvid, a.card-action').length`), 0);
  console.log('PASS clickable card body, profile link, real clipboard write, and action toggles');

  await setTitle('视频 2');
  await until(`${status}.includes("增强队列已启用")`);
  const mediaBeforeDelete = mediaRequests;
  const last = `button[data-bwlo-delete="${id(24)}"]`;
  await evaluate(`${panel}.querySelector('${last}').click()`);
  assert.equal(await evaluate(dialogOpen), false);
  await trustedClick(last);
  await until(dialogOpen);
  await evaluate(`${panel}.querySelector('.confirm-delete').click()`);
  assert.equal(await evaluate(dialogOpen), true);
  await trustedClick('.cancel-delete');
  assert.equal(deleteRequests, 0);
  refuseDelete = true;
  await confirmDelete(last);
  await until(`!${notice}.hidden && ${notice}.textContent.includes("删除失败")`);
  assert.equal(deleteRequests, 1);
  assert.equal(await evaluate('site.listTotal'), 25);
  assert.equal(await evaluate(`${totals}.includes("全量 25 条")`), true);
  refuseDelete = false;
  await evaluate(`site.switchVideo({ bvid: "${id(24)}" });`);
  await evaluate('site.validResourceList = site.validResourceList.slice(0, 20)');
  await confirmDelete(last);
  await until(`${totals}.includes("全量 24 条")`);
  await until(`site.bvid === "${id(1)}"`);
  assert.equal(await evaluate('site.listTotal'), 24);
  assert.equal(await evaluate('window.detachedDestroyed'), true);
  assert.equal(await evaluate(`Boolean(${panel}.querySelector('${last}'))`), false);
  assert.equal(mediaRequests, mediaBeforeDelete);
  await wait(1050);
  assert.equal(mediaRequests, mediaBeforeDelete + 1);

  const removed = items.at(-1);
  items = items.slice(0, 23);
  await evaluate(`site.setListTotal(23);
    site.$broadcastWatchlater({ action: "delete", video: { aid: ${removed.arc_info.aid} } });`);
  await until(`${totals}.includes("全量 23 条")`);
  assert.equal(mediaRequests, mediaBeforeDelete + 1);
  await trustedClick(cardSelector(id(21)), true);
  await until(`site.bvid === "${id(21)}"`);
  const beforeNonCurrentDelete = await evaluate('({ bvid: site.bvid, switches: window.switchCount })');
  await confirmDelete(`button[data-bwlo-delete="${id(19)}"]`);
  await until(`${totals}.includes("全量 22 条")`);
  assert.deepEqual(await evaluate('({ bvid: site.bvid, switches: window.switchCount })'), beforeNonCurrentDelete);
  assert.equal(await evaluate('site.listTotal'), 22);
  assert.equal(await evaluate(`site.resourceList.some(({ bvid }) => bvid === "${id(19)}")`), false);
  await setTitle('视频 21');
  await trustedClick(cardSelector(id(20)), true);
  await until(`site.bvid === "${id(20)}"`);
  await confirmDelete(`button[data-bwlo-delete="${id(20)}"]`);
  await until(`${totals}.includes("全量 21 条") && site.bvid === "${id(0)}"`);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="title"]').value`), '');
  await setTitle('视频 2');
  console.log('PASS non-current delete preserves playback, current delete wraps or falls back to all');
  await click('toggle');
  await until(`${panel}.querySelector(".controls").hidden`);
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#playlist-video-action-list-body")).display'), 'block');
  await click('toggle');
  await until(`${totals}.includes("全量 21 条")`);
  await theme('.theme-mode', 'dark');
  await theme('[data-color="background"]', '#162431');
  await theme('[data-color="accent"]', '#ffc499');
  await wait(150);
  await command('Page.navigate', { url: origin + anchor + '?reload=1' });
  await until(`${panel}?.querySelector('[data-key="title"]').value === "视频 2"`);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="showAddedDate"]').checked`), true);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="showPublishedDate"]').checked`), false);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="showUploaderUid"]').checked`), false);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="showBvid"]').checked`), false);
  await trustedClick(`button[data-bwlo-delete="${id(1)}"]`);
  await until(dialogOpen);
  assert.equal(await evaluate(scheme), 'dark');
  assert.equal(await evaluate(background), 'rgb(22, 36, 49)');
  assert.equal(await evaluate(`getComputedStyle(${panel}.querySelector("dialog")).backgroundColor`), 'rgb(22, 36, 49)');
  assert.equal(await evaluate(`${menu}.querySelector('[data-color="accent"]').value`), '#ffc499');
  const deletesBeforeAccountChange = deleteRequests;
  uid = 9002;
  await evaluate('site.changeAccount(9002)');
  await until(`${status}?.includes("使用原生队列")`);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="showPublishedDate"]').checked`), true);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="showBvid"]').checked`), true);
  assert.equal(await evaluate(dialogOpen), false);
  assert.equal(deleteRequests, deletesBeforeAccountChange);
  assert.equal(await evaluate(`${panel}.querySelector('[data-key="title"]').value`), '');
  assert.equal(await evaluate(scheme), 'light');
  assert.equal(await evaluate(background), 'rgb(255, 255, 255)');
  console.log('PASS theme persistence, dialog colors and account isolation');
  console.log('PASS A06/A07 synthetic native mutation, disable/enable, settings reload and account isolation');

  duplicateTail = true;
  await click('refresh');
  await until(`${status}.includes("分页数据不一致") && ${totals}.includes("已加载 21 条")`);
  await setTitle('视频 2');
  await trustedClick(`${cardSelector(id(1))} .copy-bvid`);
  await until(`!${notice}.hidden && ${notice}.textContent === "已复制 BV 号"`);
  assert.equal(await evaluate(`${status}.includes("分页数据不一致")`), true);
  await until(`${notice}.hidden`);
  const partialTarget = `button[data-bwlo-delete="${id(1)}"]`;
  assert.equal(await evaluate(`${panel}.querySelector('${partialTarget}').getAttribute('aria-disabled')`), 'false');
  const beforePartialDelete = deleteRequests;
  duplicateTail = false;
  await trustedClick(cardSelector(id(1)), true);
  await until(`site.bvid === "${id(1)}"`);
  await confirmDelete(partialTarget);
  await until(`${totals}.includes("已加载 20 条") && site.bvid === "${id(21)}"`);
  assert.equal(deleteRequests, beforePartialDelete + 1);
  assert.equal(await evaluate('site.listTotal'), 20);
  await until(`${totals}.includes("全量 20 条")`);
  console.log('PASS known card stays deletable with incomplete pagination, then syncs and resumes playback');

  await setTitle('视频 2');
  await until(`${status}?.includes("增强队列已启用")`);
  await evaluate(`document.querySelector("main").__vue__ = null;
    document.dispatchEvent(new CustomEvent("bwlo:probe"));`);
  await until(`${status}?.includes("暂未识别原生播放器")`);
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  console.log('PASS A09 unsupported native structure restores original handoff');

  const supplementaryReads = metadataRequests;
  items = Array.from({ length: 85 }, (_, index) => record(index));
  await command('Page.navigate', { url: origin + anchor + '?long-results=1' });
  await until(`${totals}?.includes("全量 85 条")`);
  assert.equal(metadataRequests, supplementaryReads, 'Complete native fields should skip the supplementary read');
  await setTitle('');
  const rows = `${panel}.querySelectorAll('.result').length`;
  const longListHeight = await evaluate(panelHeight);
  assert.equal(await evaluate(rows), 40);
  const scrollToEnd = () => evaluate(`(() => {
    const region = ${viewport};
    region.scrollTop = region.scrollHeight;
  })()`);
  await scrollToEnd();
  await until(`${rows} === 80`);
  await scrollToEnd();
  await until(`${rows} === 85`);
  assert.equal(await evaluate(`${panel}.querySelector('.result-sentinel').hidden`), true);
  assert.equal(await evaluate(panelHeight), longListHeight);
  console.log('PASS complete fields skip the supplementary read and all results remain reachable');

  await setTitle('视频');
  await evaluate(`site.switchVideo({ bvid: "${id(82)}" }); window.scrollTo(0, 0);`);
  await until(`${rows} === 40`);
  const beforeJump = await evaluate('({ scrollY, switchCount })');
  await trustedClick('.jump-current');
  await until(`${rows} === 85 && ${currentRow} && ${viewport}.scrollTop > 0`);
  assert.equal(await evaluate(`${currentRow}.querySelector('.remove-video').dataset.bwloDelete`), id(82));
  assert.ok(await evaluate(`${currentRow}.getBoundingClientRect().top >= ${viewport}.getBoundingClientRect().top - 1 &&
    ${currentRow}.getBoundingClientRect().bottom <= ${viewport}.getBoundingClientRect().bottom + 1`));
  assert.deepEqual(await evaluate('({ scrollY, switchCount })'), beforeJump);
  await setTitle('视频 1');
  await trustedClick('.jump-current');
  await until(`!${notice}.hidden && ${notice}.textContent === '当前视频不在筛选结果中'`);
  assert.equal(await evaluate('site.bvid'), id(82));
  await setTitle('');
  console.log('PASS current video locator finds a later batch and keeps playback and page scroll intact');

  const checkToolbar = userscriptMode ? null : await toolbarCheck(extensionId, targetId);
  await checkToolbar?.(true);
  await evaluate('history.pushState({}, "", "/video/synthetic")');
  await checkToolbar?.(false);
  await until(`!${panel}`);
  await evaluate('history.back()');
  await until(`location.pathname === "${anchor}"`);
  await checkToolbar?.(true);
  await until(`${totals}?.includes("全量 85 条")`);

  const confirmSetting = '[data-key="confirmDelete"]';
  await trustedClick('.more-settings > summary');
  await trustedClick(confirmSetting);
  const directDelete = `button[data-bwlo-delete="${id(2)}"]`;
  await until(`${panel}.querySelector('${directDelete}')?.hasAttribute('data-account')`);
  const beforeDirectDelete = deleteRequests;
  await evaluate(`${panel}.querySelector('${directDelete}').click()`);
  assert.equal(deleteRequests, beforeDirectDelete);
  await trustedClick(directDelete);
  await until(`${totals}?.includes("全量 84 条")`);
  assert.equal(deleteRequests, beforeDirectDelete + 1);
  assert.equal(await evaluate(dialogOpen), false);
  await command('Page.navigate', { url: origin + anchor + '?direct-delete=1' });
  await until(`${totals}?.includes("全量 84 条")`);
  assert.equal(await evaluate(`${panel}.querySelector('${confirmSetting}').checked`), false);
  console.log('PASS deletion confirmation defaults on, explicit opt-out persists and accepts only trusted clicks');

  await command('Page.navigate', { url: outside });
  await until('document.title === "Unrelated site fixture"');
  await checkToolbar?.(false);
  assert.equal(await evaluate('Boolean(document.querySelector(".bwlo-sidebar"))'), false);
  assert.deepEqual(manifest.permissions, ['storage']);
  console.log('PASS playback route changes and unrelated sites');

  await command('Page.navigate', { url: origin + anchor + '-other' });
  await until('location.pathname.endsWith("-other") && window.site && document.readyState === "complete"');
  assert.equal(await evaluate('Boolean(document.querySelector(".bwlo-sidebar"))'), false);
  await command('Page.navigate', { url: origin + legacy });
  await until(`${totals}?.includes("全量 84 条")`);
  assert.equal(await evaluate('document.querySelectorAll(".bwlo-sidebar").length'), 1);
  console.log('PASS exact path and late native component on legacy route');

  if (userscriptMode) await command('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  else await command('Extensions.uninstall', { id: extensionId }, null);
  await command('Page.navigate', { url: origin + anchor + '?removed=1' });
  await until('location.search === "?removed=1" && window.site && document.readyState === "complete"');
  assert.equal(await evaluate('Boolean(document.querySelector(".bwlo-sidebar"))'), false);
  assert.equal(await evaluate('site.getPrevAndNextVideo === original'), true);
  console.log('PASS A10 unload restores untouched native playback on page reload');
} finally {
  browser.kill();
}
