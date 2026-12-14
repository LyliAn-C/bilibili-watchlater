import { appearanceFrom, contrast, paletteFor } from '../src/theme.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ListError, matchesSnapshotHead, normalizeVideo, readList } from '../src/data.js';
import { isId, settingsFrom, filterVideos, groupUploaders, hasCustomQueue, nextAfterRemoval, summarize } from '../src/model.js';
import { RandomTraversal } from '../src/queue.js';
import { record, pagedFixture } from './fixtures.js';

const pace = async () => {};
const baseline = Array.from({ length: 722 }, (_, index) => record(index));

test('T01 enumerates all 37 pages and retains native order', async () => {
  const calls = [];
  const get = pagedFixture(baseline, (page, pn) => {
    calls.push(pn);
    return page;
  });
  const progress = [];
  const result = await readList({ get, pace, progress: (n, total) => progress.push([n, total]) });
  assert.equal(result.complete, true);
  assert.equal(result.total, 722);
  assert.deepEqual(result.videos.map(({ bvid }) => bvid), baseline.map(({ bvid }) => bvid));
  assert.deepEqual(calls, Array.from({ length: 37 }, (_, index) => index + 1));
  assert.deepEqual(progress.at(-1), [722, 722]);
});

test('complete native fields and empty lists skip the supplementary request', async () => {
  for (const items of [baseline.slice(0, 42), []]) {
    const page = pagedFixture(items);
    const get = async (path) => {
      assert.doesNotMatch(path, /\/history\//);
      return page(path);
    };
    const result = await readList({ get, pace });
    assert.equal(result.complete, true);
    assert.equal(result.videos.length, items.length);
  }
});

test('supplement starts when later pages reveal missing fields and fills only those fields', async () => {
  const items = baseline.slice(0, 42);
  items[20] = { ...items[20], arc_info: { ...items[20].arc_info, owner: null, add_at: null } };
  items[41] = { ...items[41], arc_info: { ...items[41].arc_info, pubdate: null } };
  const events = [];
  const page = pagedFixture(items, (payload, pn) => {
    events.push(pn);
    return payload;
  });
  const get = async (path) => {
    if (!path.includes('/history/')) return page(path);
    events.push('supplement');
    return { list: [
      { bvid: items[20].bvid, title: '补充标题', owner: { mid: 777, name: '补充作者' }, add_at: 1111 },
      { bvid: items[41].bvid, pubdate: 2222 },
      { bvid: record(100).bvid, title: '额外条目' },
    ] };
  };
  const result = await readList({ get, pace });
  assert.equal(result.complete, true);
  assert.deepEqual(events, [1, 2, 3, 'supplement']);
  assert.equal(result.videos.length, 42);
  assert.equal(result.videos[20].title, items[20].arc_info.title);
  assert.equal(result.videos[20].uploaderUid, '777');
  assert.equal(result.videos[20].uploaderName, '补充作者');
  assert.equal(result.videos[20].addedAt, 1111);
  assert.equal(result.videos[41].publishedAt, 2222);
  const missing = await readList({
    pace,
    get: async (path) => {
      if (path.includes('/history/')) throw new ListError('network');
      return page(path);
    },
  });
  assert.equal(missing.complete, true);
  assert.equal(missing.videos[20].addedAt, null);
  assert.equal(missing.videos[41].publishedAt, null);
});

test('T01 detects duplicates, early end, mutation, and transport failure', async () => {
  const cases = [
    (page, pn) => pn === 2 ? { ...page, list: baseline.slice(0, 20) } : page,
    (page, pn) => pn === 2 ? { ...page, has_more: false } : page,
    (page, pn) => pn === 2 ? { ...page, count: 700 } : page,
    (page, pn) => {
      if (pn === 2) throw new ListError('network');
      return page;
    },
  ];
  for (const onPage of cases) {
    const result = await readList({ get: pagedFixture(baseline, onPage), pace });
    assert.equal(result.complete, false);
    assert.ok(result.videos.length >= 20 && result.videos.length < 722);
    assert.equal(new Set(result.videos.map(({ key }) => key)).size, result.videos.length);
  }
});

test('an inconsistent last-page flag requires an empty page with the same total', async () => {
  const records = baseline.slice(0, 45);
  const pages = [];
  const get = pagedFixture(records, (page, pn) => {
    pages.push(pn);
    return pn >= 3 ? { ...page, has_more: true } : page;
  });
  const result = await readList({ get, pace });
  assert.equal(result.complete, true);
  assert.equal(result.videos.length, 45);
  assert.deepEqual(pages, [1, 2, 3, 4]);
  const changed = await readList({ get: pagedFixture(records, (page, pn) =>
    pn === 3 ? { ...page, has_more: true } : pn === 4 ? { ...page, count: 46 } : page), pace });
  assert.equal(changed.complete, false);
  assert.equal(changed.issue, 'changed');
});

test('pagination limits concurrency, preserves ordering and verifies a locally removed item', async () => {
  let active = 0;
  let peak = 0;
  const get = pagedFixture(baseline, async (page, pn) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, pn % 3 + 1));
    active -= 1;
    return page;
  });
  const result = await readList({ get, pace });
  assert.equal(peak, 3);
  assert.deepEqual(result.videos.map(({ bvid }) => bvid), baseline.map(({ bvid }) => bvid));
  const after = { total: 721, videos: result.videos.slice(1) };
  assert.equal(matchesSnapshotHead({ count: 721, has_more: true, list: baseline.slice(1, 21) }, after), true);
  assert.equal(matchesSnapshotHead({ count: 721, has_more: true, list: baseline.slice(0, 20) }, after), false);
});

test('T01 rejects unsupported shape and propagates logout or cancellation', async () => {
  await assert.rejects(readList({ get: pagedFixture([], () => ({ count: 0 })), pace }), { code: 'shape' });
  await assert.rejects(readList({ get: pagedFixture(baseline, (page, pn) => {
    if (pn === 2) throw new ListError('login');
    return page;
  }), pace }), { code: 'login' });
  const abort = new AbortController();
  await assert.rejects(readList({ get: pagedFixture(baseline), signal: abort.signal, pace,
    progress: () => abort.abort() }), { name: 'AbortError' });
});

test('T01 handles an empty list and counts invalid entries without making them playable', async () => {
  assert.deepEqual(await readList({ get: pagedFixture([]), pace }), {
    videos: [], total: 0, issue: null, complete: true,
  });
  const { videos, total, complete } = await readList({ get: pagedFixture([record(0),
    { index: 1, arc_info: { state: -404, pic: 'https://example.org/redirect' } }]), pace });
  assert.equal(complete, true);
  assert.equal(total, 2);
  assert.equal(videos[1].playable, false);
  assert.equal(videos[1].coverUrl, null);
  assert.equal(videos[1].durationSec, null);
});

test('normalization reads archive fields, sums parts, and fills only available metadata', () => {
  const raw = record(0);
  delete raw.arc_info.owner;
  delete raw.arc_info.add_at;
  raw.arc_info.pages.push({ page: 2, cid: 456, duration: 80 });
  const model = normalizeVideo(raw, { owner: { mid: 123, name: '作者' }, add_at: 1000 }, 0);
  assert.equal(model.durationSec, 180);
  assert.equal(model.addedAt, 1000);
  assert.equal(model.uploaderUid, '123');
  assert.equal(model.cid, '200');
  assert.equal(model.playable, true);
  raw.arc_info.charging_pay = 1;
  assert.equal(normalizeVideo(raw, null, 0).playable, false);
});

const videos = baseline.slice(0, 10).map((item, index) => normalizeVideo(item, null, index));

test('deletion advances in the current results, then falls back to all playable videos', () => {
  const filtered = [videos[1], { ...videos[4], playable: false }, videos[7]];
  assert.deepEqual(nextAfterRemoval(filtered, videos, videos[1].key), { video: videos[7], useAll: false });
  assert.deepEqual(nextAfterRemoval(filtered, videos, videos[7].key), { video: videos[1], useAll: false });
  assert.deepEqual(nextAfterRemoval([videos[1]], videos, videos[1].key), { video: videos[0], useAll: true });
  assert.deepEqual(nextAfterRemoval([videos[1]], [videos[1]], videos[1].key), { video: null, useAll: true });
});

test('A02 groups by UID with disambiguation and exact counts', () => {
  assert.deepEqual(groupUploaders(videos, 'count', '同名作者').map(({ uid, count }) => [uid, count]), [
    ['1000', 4], ['1001', 3],
  ]);
  assert.equal(groupUploaders(videos, 'name', '1001').length, 1);
});

test('A03 combines title, UID and duration and restores the original list', () => {
  assert.deepEqual(filterVideos(videos, settingsFrom({ title: '同名作者' })), []);
  assert.deepEqual(filterVideos(videos, settingsFrom({ uploaderIds: ['1000', '1001'], title: '视频 ７' }))
    .map(({ index }) => index), [6]);
  assert.equal(filterVideos(videos, settingsFrom({ duration: 'medium' })).length, 0);
  assert.equal(filterVideos(videos, settingsFrom()).length, 10);
  assert.equal(hasCustomQueue(settingsFrom()), false);
  assert.equal(hasCustomQueue(settingsFrom({ title: '视频' })), true);
});

test('A04 keeps unknown values last, stable ties, and known-duration sums', () => {
  const source = [
    { ...videos[0], durationSec: null },
    { ...videos[1], durationSec: 600 },
    { ...videos[2], durationSec: 599 },
    { ...videos[3], durationSec: 600 },
  ];
  for (const [direction, indexes] of [['asc', [2, 1, 3, 0]], ['desc', [1, 3, 2, 0]]]) {
    assert.deepEqual(filterVideos(source, settingsFrom({ sort: 'durationSec', direction }))
      .map(({ index }) => index), indexes);
  }
  assert.deepEqual(filterVideos(source, settingsFrom({ duration: 'medium' })).map(({ index }) => index), [1, 3]);
  assert.deepEqual(summarize(source), { count: 4, missing: 1, seconds: 1799 });
});

test('A07 validates UID and persisted fields', () => {
  assert.equal(isId(78), true);
  assert.equal(isId(2 ** 53), false);
  assert.deepEqual(settingsFrom({ uploaderIds: [8, '8', {}, '-1'], duration: '__proto__', enabled: false }), {
    appearance: settingsFrom().appearance,
    enabled: false, uploaderIds: ['8'], uploaderSort: 'count', title: '', duration: 'all',
    sort: 'addedAt', direction: 'desc', mode: 'sequence', uploaderLink: true, copyBvid: true,
    showUploaderUid: true, showBvid: true,
    showAddedDate: true, showPublishedDate: true, confirmDelete: true,
  });
  assert.equal(settingsFrom({ uploaderLink: false }).uploaderLink, false);
  assert.equal(settingsFrom({ copyBvid: false }).copyBvid, false);
  const dates = settingsFrom({ showAddedDate: false });
  assert.equal(dates.showAddedDate, false);
  assert.equal(dates.showPublishedDate, true);
  assert.equal(hasCustomQueue(dates), false);
  const hiddenIds = settingsFrom({ showUploaderUid: false, showBvid: false });
  assert.equal(hiddenIds.showUploaderUid, false);
  assert.equal(hiddenIds.showBvid, false);
  assert.equal(hiddenIds.copyBvid, true);
  assert.equal(hasCustomQueue(hiddenIds), false);
  const directDelete = settingsFrom({ confirmDelete: false });
  assert.equal(directDelete.confirmDelete, false);
  assert.equal(hasCustomQueue(directDelete), false);
  assert.equal(settingsFrom({ confirmDelete: 0 }).confirmDelete, true);
});

test('A05 shuffle visits only matches once across document reloads and terminates', () => {
  let data;
  const store = {
    getItem: () => data,
    setItem: (_key, value) => { data = value; },
    removeItem: () => { data = null; },
  };
  const ids = ['a', 'b', 'c', 'd'];
  const visited = [ids[0]];
  for (let index = 0; index < 3; index += 1) {
    const queue = new RandomTraversal(store, () => 100);
    visited.push(queue.next(ids, visited.at(-1), 'scope'));
  }
  assert.deepEqual([...visited].sort(), ids);
  assert.equal(new RandomTraversal(store).next(ids, visited.at(-1), 'scope'), null);
  assert.equal(new RandomTraversal(store).next([], 'outsider', 'scope'), null);
  assert.equal(new RandomTraversal(store).next(['a'], 'b', 'scope'), 'a');
  assert.ok(Object.values(JSON.parse(data)).every(Number.isInteger));
});

test('A08 measures local model processing of 722 entries', (context) => {
  const model = baseline.map((item, index) => normalizeVideo(item, null, index));
  const settings = settingsFrom({ uploaderIds: ['1000', '1001'], title: '测试', sort: 'durationSec' });
  const start = performance.now();
  let result;
  for (let repeat = 0; repeat < 30; repeat += 1) {
    result = summarize(filterVideos(model, settings));
  }
  assert.equal(result.count, 482);
  context.diagnostic(`过滤并统计 722 条数据平均 ${((performance.now() - start) / 30).toFixed(2)} ms`);
});

test('appearance validation, separate palettes and readable text on every surface', () => {
  assert.deepEqual(settingsFrom({ appearance: { mode: 'bad', light: { text: 'url(x)' } } }).appearance,
    appearanceFrom());
  const sample = ['#ffffff', '#000000', '#ffff00', '#0000ff', '#ff0000', '#00ff00', '#777777', '#ff00ff'];
  for (const scheme of ['light', 'dark']) {
    for (const background of sample) for (const text of sample) for (const accent of sample) {
      const colors = { background, text, accent };
      const appearance = appearanceFrom({ mode: scheme, [scheme]: colors });
      assert.deepEqual(appearance[scheme], colors);
      assert.equal(hasCustomQueue(settingsFrom({ appearance })), false);
      const palette = paletteFor(scheme, colors);
      for (const surface of [palette.background, palette.hover, palette.current]) {
        for (const key of ['text', 'muted', 'accent', 'danger', 'border']) {
          assert.ok(contrast(palette[key], surface) >= (key === 'border' ? 3 : 4.5), JSON.stringify(palette));
        }
      }
    }
  }
});
