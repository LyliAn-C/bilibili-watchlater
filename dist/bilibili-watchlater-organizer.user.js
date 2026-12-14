// ==UserScript==
// @name         Bilibili 稍后再看增强
// @namespace    bilibili-watchlater-organizer
// @version      1.0.0.16
// @description  在哔哩哔哩稍后再看播放页按 UP 主、标题和时长筛选，排序或随机连播，定位当前视频，复制 BV 号，打开 UP 主主页或单条移除视频。
// @author       LyliAn-C
// @homepageURL  https://github.com/LyliAn-C/bilibili-watchlater
// @supportURL   https://github.com/LyliAn-C/bilibili-watchlater/issues
// @match        https://www.bilibili.com/list/watchlater*
// @match        https://www.bilibili.com/medialist/play/watchlater*
// @run-at       document-idle
// @noframes
// @sandbox      raw
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(() => {
'use strict';

// src/theme.js
const colorDefaults = Object.freeze({
  light: Object.freeze({ background: '#ffffff', text: '#18191c', accent: '#006c94' }),
  dark: Object.freeze({ background: '#202329', text: '#e4e7eb', accent: '#69c9f0' }),
});

function appearanceFrom(input) {
  const result = { mode: ['light', 'dark'].includes(input?.mode) ? input.mode : 'auto' };
  for (const [scheme, defaults] of Object.entries(colorDefaults)) {
    result[scheme] = {};
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = input?.[scheme]?.[key];
      result[scheme][key] = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
        ? value.toLowerCase() : fallback;
    }
  }
  return result;
}

function channels(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function mix(from, to, fraction) {
  const end = channels(to);
  return '#' + channels(from).map((c, i) =>
    Math.round(c + (end[i] - c) * fraction).toString(16).padStart(2, '0')).join('');
}

// WCAG sRGB relative luminance. Check the rounded colors that CSS actually uses.
function luminance(hex) {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const x = luminance(a) + 0.05;
  const y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

function paletteFor(scheme, colors) {
  const dark = scheme === 'dark';
  const neutral = colorDefaults[scheme].background;
  const ink = dark ? '#ffffff' : '#000000';
  // Limit saturation on large surfaces while retaining the chosen hue.
  let background = colors.background;
  for (let i = 1; i <= 20; i++) {
    const rgb = channels(background);
    if (Math.max(...rgb) - Math.min(...rgb) <= 48 &&
        (dark ? luminance(background) <= 0.055 : luminance(background) >= 0.65)) break;
    background = mix(colors.background, neutral, i / 20);
  }
  const tint = contrast(colors.accent, background) < 1.5 ? mix(colors.accent, ink, 0.55) : colors.accent;
  const hover = mix(background, tint, 0.06);
  const current = mix(background, tint, 0.14);
  const surfaces = [background, hover, current];
  function readable(color, threshold) {
    for (let i = 0; i <= 40; i++) {
      const candidate = mix(color, ink, i / 40);
      if (surfaces.every((surface) => contrast(candidate, surface) >= threshold)) return candidate;
    }
    return ink;
  }
  const text = readable(colors.text, 6);
  return {
    background, hover, current, text,
    muted: readable(mix(text, background, 0.32), 4.5),
    accent: readable(colors.accent, 4.5),
    danger: readable(dark ? '#ff99a6' : '#ae3244', 4.5),
    border: readable(mix(text, background, 0.58), 3),
    line: mix(background, text, 0.14),
  };
}

// src/model.js
const defaults = Object.freeze({
  enabled: true,
  appearance: appearanceFrom(),
  uploaderIds: Object.freeze([]),
  uploaderSort: 'count',
  title: '',
  duration: 'all',
  sort: 'addedAt',
  direction: 'desc',
  mode: 'sequence',
  uploaderLink: true,
  copyBvid: true,
  showUploaderUid: true,
  showBvid: true,
  showAddedDate: true,
  showPublishedDate: true,
  confirmDelete: true,
});

const cardSettingKeys = Object.freeze([
  'uploaderLink', 'copyBvid', 'showUploaderUid', 'showBvid', 'showAddedDate', 'showPublishedDate', 'confirmDelete',
]);

const durationRanges = Object.freeze({
  all: [0, Infinity],
  short: [0, 600],
  medium: [600, 1800],
  long: [1800, 3600],
  extra: [3600, Infinity],
});

const isBvid = (value) => typeof value === 'string' && /^BV[0-9A-Za-z]{10}$/.test(value);
const isId = (value) => /^[1-9][0-9]{0,19}$/.test(String(value)) &&
  (typeof value === 'string' || Number.isSafeInteger(value));

function settingsFrom(value) {
  const input = value && typeof value === 'object' ? value : {};
  return {
    appearance: appearanceFrom(input.appearance),
    enabled: input.enabled !== false,
    uploaderIds: Array.isArray(input.uploaderIds) ? [...new Set(input.uploaderIds.filter(isId).map(String))] : [],
    uploaderSort: input.uploaderSort === 'name' ? 'name' : 'count',
    title: typeof input.title === 'string' ? input.title.slice(0, 200) : '',
    duration: Object.hasOwn(durationRanges, input.duration) ? input.duration : 'all',
    sort: ['addedAt', 'publishedAt', 'durationSec'].includes(input.sort) ? input.sort : 'addedAt',
    direction: input.direction === 'asc' ? 'asc' : 'desc',
    mode: input.mode === 'random' ? 'random' : 'sequence',
    uploaderLink: input.uploaderLink !== false,
    copyBvid: input.copyBvid !== false,
    showUploaderUid: input.showUploaderUid !== false,
    showBvid: input.showBvid !== false,
    showAddedDate: input.showAddedDate !== false,
    showPublishedDate: input.showPublishedDate !== false,
    confirmDelete: input.confirmDelete !== false,
  };
}

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const searchText = (value) => value.normalize('NFKC').trim().toLocaleLowerCase('zh-CN');

function groupUploaders(videos, sort, query = '') {
  const groups = new Map();
  for (const video of videos) {
    const { uploaderUid: uid, uploaderName: name } = video;
    if (!uid) continue;
    const group = groups.get(uid) ?? { uid, name, count: 0 };
    group.count += 1;
    group.name ||= name;
    groups.set(uid, group);
  }
  const keyword = searchText(query);
  return [...groups.values()]
    .filter(({ name, uid }) => searchText(name).includes(keyword) || uid.includes(keyword))
    .sort((a, b) => (sort === 'count' ? b.count - a.count : 0) ||
      collator.compare(a.name, b.name) || collator.compare(a.uid, b.uid));
}

function hasCustomQueue(settings) {
  return settings.enabled && (settings.uploaderIds.length > 0 || searchText(settings.title) !== '' ||
    settings.duration !== 'all' || settings.sort !== defaults.sort ||
    settings.direction !== defaults.direction || settings.mode !== defaults.mode);
}

function filterVideos(videos, settings) {
  const uploaders = new Set(settings.uploaderIds);
  const title = searchText(settings.title);
  const [min, max] = durationRanges[settings.duration];
  return videos.filter((video) => (!uploaders.size || uploaders.has(video.uploaderUid)) &&
    searchText(video.title).includes(title) && (settings.duration === 'all' ||
      (video.durationSec !== null && video.durationSec >= min && video.durationSec < max)))
    .sort((a, b) => {
      const x = a[settings.sort];
      const y = b[settings.sort];
      if (x === y) return a.index - b.index;
      if (x === null) return 1;
      if (y === null) return -1;
      return settings.direction === 'asc' ? x - y : y - x;
    });
}

function summarize(videos) {
  const result = { count: videos.length, seconds: 0, missing: 0 };
  for (const { durationSec } of videos) {
    if (durationSec === null) result.missing += 1;
    else result.seconds += durationSec;
  }
  return result;
}

function nextAfterRemoval(results, all, removedKey) {
  const position = results.findIndex((video) => video.key === removedKey);
  const available = (video) => video.playable && video.key !== removedKey;
  const next = results.slice(position + 1).find(available) ?? results.find(available);
  return next ? { video: next, useAll: false }
    : { video: all.find(available) ?? null, useAll: true };
}

// src/data.js
const apiOrigin = 'https://api.bilibili.com';
const listPath = '/x/v2/medialist/toview/web';
const metadataPath = '/x/v2/history/toview/web?jsonp=jsonp';
const pageSize = 20;
const maxPages = 100;

class ListError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function request(path, signal) {
  const timeout = AbortSignal.timeout(10_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await fetch(apiOrigin + path, {
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: requestSignal,
    });
    if (!response.ok) throw new ListError('network');
    const payload = await response.json();
    if (payload?.code === -101) throw new ListError('login');
    if (payload?.code !== 0 || !payload.data) throw new ListError('response');
    return payload.data;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof ListError) throw error;
    throw new ListError('network');
  }
}

async function readFirstPage(signal, get = request) {
  const page = await get(pagePath(1), signal);
  validatePage(page);
  return page;
}

function listHead(page) {
  return JSON.stringify([page.count, page.has_more, page.list.map((item) => [
    item.index, item.bvid, item.arc_info?.aid, item.bangumi_info?.ep_id, item.arc_info?.state,
  ])]);
}

function matchesSnapshotHead(page, snapshot) {
  return page.count === snapshot.total && Boolean(page.has_more) === (page.count > page.list.length) &&
    page.list.length === Math.min(snapshot.videos.length, pageSize) && page.list.every((item, index) =>
    normalizeNativeVideo(item, index).key === snapshot.videos[index]?.key);
}

function positiveNumber(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function timestamp(value) {
  return positiveNumber(value) && value <= 253402300799 ? value : null;
}

const text = (value) => typeof value === 'string' ? value.trim() : '';

function safeCover(value) {
  try {
    const url = new URL(value, 'https://www.bilibili.com');
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password &&
        /^(?:[a-z0-9-]+\.)+hdslb\.com$/.test(url.hostname)) {
      url.protocol = 'https:';
      return url.href;
    }
  } catch {
    // An unavailable cover has no effect on the result or playback queue.
  }
  return null;
}

function archiveMetadata(archive) {
  return {
    title: text(archive.title),
    uploaderUid: isId(archive.owner?.mid) ? String(archive.owner.mid) : null,
    uploaderName: text(archive.owner?.name),
    durationSec: positiveNumber(archive.duration),
    publishedAt: timestamp(archive.pubdate),
    addedAt: timestamp(archive.add_at),
    coverUrl: safeCover(archive.pic),
  };
}

function normalizeNativeVideo(raw, index) {
  const arc = raw.arc_info ?? {};
  const metadata = archiveMetadata(arc);
  const bvid = isBvid(raw.bvid) ? raw.bvid : null;
  const aid = isId(arc.aid) ? String(arc.aid) : null;
  const parts = Array.isArray(arc.pages) ? arc.pages : [];
  const partDuration = metadata.durationSec === null && parts.length > 0 &&
    parts.every((part) => positiveNumber(part?.duration))
    ? parts.reduce((sum, part) => sum + part.duration, 0)
    : null;
  const episode = raw.bangumi_info;
  const pgc = raw.is_pgc === true || raw.is_pgc === 1;
  const seasonId = isId(episode?.season?.season_id) ? String(episode.season.season_id) : null;
  const episodeId = isId(episode?.ep_id) ? String(episode.ep_id) : null;
  const cid = isId(parts[0]?.cid) ? String(parts[0].cid) : isId(arc.cid) ? String(arc.cid) : null;
  return {
    ...metadata,
    key: pgc && episodeId ? `ep:${episodeId}` : bvid || (aid ? `av:${aid}` : `invalid:${index}`),
    bvid,
    aid,
    cid,
    type: pgc ? 24 : 2,
    seasonId,
    episodeId,
    index,
    nativeIndex: Number.isSafeInteger(raw.index) && raw.index >= 0 ? raw.index : null,
    title: text(arc.translated_title) || metadata.title,
    durationSec: metadata.durationSec ?? partDuration,
    coverUrl: episode?.cover ? safeCover(episode.cover) : metadata.coverUrl,
    playable: Boolean(bvid && aid && cid && Number.isInteger(arc.state) && arc.state >= 0 && !arc.charging_pay &&
      (!pgc || (seasonId && episodeId))),
  };
}

function needsMetadata(video) {
  return video.bvid && (!video.title || !video.uploaderUid || !video.uploaderName ||
    video.durationSec === null || video.publishedAt === null || video.addedAt === null || !video.coverUrl);
}

function fillMetadata(video, supplement) {
  if (!supplement) return video.title ? video : { ...video, title: '标题未知' };
  return {
    ...video,
    title: video.title || supplement.title || '标题未知',
    uploaderUid: video.uploaderUid ?? supplement.uploaderUid,
    uploaderName: video.uploaderName || supplement.uploaderName,
    durationSec: video.durationSec ?? supplement.durationSec,
    publishedAt: video.publishedAt ?? supplement.publishedAt,
    addedAt: video.addedAt ?? supplement.addedAt,
    coverUrl: video.coverUrl ?? supplement.coverUrl,
  };
}

function normalizeVideo(raw, metadata, index) {
  return fillMetadata(normalizeNativeVideo(raw, index), metadata && archiveMetadata(metadata));
}

function pagePath(pn) {
  const params = new URLSearchParams({
    mobi_app: 'web',
    ps: String(pageSize),
    desc: 'true',
    otype: '2',
    with_current: 'false',
    direction: 'false',
    preview: '0',
    use_pn: 'true',
    pn: String(pn),
  });
  return `${listPath}?${params}`;
}

function validatePage(page) {
  if (!Number.isSafeInteger(page?.count) || page.count < 0 ||
      ![true, false, 1, 0].includes(page.has_more) || !Array.isArray(page.list) ||
      page.list.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    throw new ListError('shape');
  }
}

async function readList({ signal, firstPage, progress = () => {}, get = request,
  pace = () => new Promise((resolve) => setTimeout(resolve, 120)) } = {}) {
  const first = firstPage ?? await get(pagePath(1), signal);
  validatePage(first);
  const total = first.count;
  const videos = [];
  const identities = new Set();
  const nativeIndexes = new Set();
  const needsSupplement = new Set();
  let metadataResponse = null;
  let complete = false;
  let issue = null;
  let batch = [];
  for (let pn = 1; pn <= maxPages; pn += 1) {
    signal?.throwIfAborted();
    try {
      if (pn > 1 && !batch.length) {
        await pace();
        signal?.throwIfAborted();
        const size = Math.max(1, Math.min(3, Math.ceil(total / pageSize) - pn + 1, maxPages - pn + 1));
        batch = await Promise.allSettled(Array.from({ length: size }, (_, index) => get(pagePath(pn + index), signal)));
      }
      const result = pn === 1 ? { status: 'fulfilled', value: first } : batch.shift();
      if (result.status === 'rejected') throw result.reason;
      const page = result.value;
      validatePage(page);
      const confirmedEnd = pn > 1 && page.list.length === 0 && videos.length === total;
      if (page.count !== total || (page.has_more && page.list.length === 0 && !confirmedEnd)) {
        throw new ListError('changed');
      }
      for (const item of page.list) {
        const video = normalizeNativeVideo(item, videos.length);
        const { nativeIndex } = video;
        if (identities.has(video.key) || (nativeIndex !== null && nativeIndexes.has(nativeIndex))) {
          issue = 'changed';
          continue;
        }
        identities.add(video.key);
        if (nativeIndex !== null) nativeIndexes.add(nativeIndex);
        if (needsMetadata(video)) {
          needsSupplement.add(video.bvid);
          metadataResponse ??= get(metadataPath, signal).catch(() => null);
        }
        videos.push(video);
      }
      progress(Math.min(videos.length, total), total);
      if (issue || videos.length > total) {
        issue = 'changed';
        break;
      }
      // Some terminal pages may retain has_more. Verify just one more page once the count matches.
      if (!page.has_more || confirmedEnd) {
        complete = videos.length === total;
        if (!complete) issue = 'changed';
        break;
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (error.code === 'login') throw error;
      issue = error.code ?? 'response';
      break;
    }
  }
  const supplemental = metadataResponse ? await metadataResponse : null;
  signal?.throwIfAborted();
  const metadata = new Map();
  if (Array.isArray(supplemental?.list)) {
    for (const item of supplemental.list) {
      if (needsSupplement.has(item?.bvid)) metadata.set(item.bvid, archiveMetadata(item));
    }
  }
  return {
    videos: videos.map((video) => fillMetadata(video, metadata.get(video.bvid))),
    total,
    complete,
    issue: complete ? null : issue ?? 'limit',
  };
}

// src/queue.js
// A tab retains only a random seed and numeric position across full-page navigation.
const storageKey = 'bwlo:random-position';

function hash(text, seed) {
  let result = seed;
  for (const char of text) result = Math.imul(result ^ char.charCodeAt(0), 16777619);
  return result >>> 0;
}

function shuffle(ids, seed) {
  const order = [...ids];
  let state = seed || 1;
  for (let i = order.length - 1; i > 0; i -= 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const index = Math.floor((state >>> 0) / 2 ** 32 * (i + 1));
    [order[index], order[i]] = [order[i], order[index]];
  }
  return order;
}

class RandomTraversal {
  #store;
  #state;

  constructor(store, seed = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
    this.#store = store;
    this.seed = seed;
    try {
      this.#state = JSON.parse(store.getItem(storageKey));
    } catch {
      this.#state = null;
    }
  }

  #save(value) {
    this.#state = value;
    try {
      if (value) this.#store.setItem(storageKey, JSON.stringify(value));
      else this.#store.removeItem(storageKey);
    } catch {
      // In-memory traversal still works when browser storage is unavailable.
    }
  }

  reset() {
    if (this.#state) this.#save(null);
  }

  next(ids, current, scope) {
    if (!ids.length) return null;
    const old = this.#state;
    const seed = Number.isSafeInteger(old?.seed) ? old.seed : this.seed();
    const fingerprint = hash(`${scope}:${ids.join(',')}`, seed);
    const order = shuffle(ids, seed);
    const index = order.indexOf(current);
    const continuing = old?.fingerprint === fingerprint && Number.isInteger(old.next) &&
      old.next === index && index >= 0 && Number.isInteger(old.remaining) &&
      old.remaining >= 0 && old.remaining < order.length;
    const remaining = continuing ? old.remaining : order.length - Number(index >= 0);
    if (remaining === 0) return null;
    const next = (index + 1) % order.length;
    this.#save({ seed, fingerprint, next, remaining: remaining - 1 });
    return order[next];
  }
}

// src/sidebar.js
const batchSize = 40;
const viewportBottomGap = 28;
const preferredPanelMinimum = 360;
const when = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });

function duration(seconds) {
  if (seconds === null) return '时长未知';
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}

function totalText(videos) {
  const { count, seconds, missing } = summarize(videos);
  return `${count} 条 · ${duration(seconds)}${missing ? `（${missing} 条时长未知）` : ''}`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function videoUrl(video) {
  const url = new URL('https://www.bilibili.com/list/watchlater');
  url.searchParams.set('oid', video.aid);
  url.searchParams.set('bvid', video.bvid);
  return url.href;
}

function setDeleteTarget(button, video, account) {
  button.dataset.aid = video.aid;
  button.dataset.account = account;
  if (video.nativeIndex !== null) button.dataset.index = String(video.nativeIndex);
  else delete button.dataset.index;
}

function card(video, view, actions) {
  const { current, settings, canDelete } = view;
  const row = element('li', 'result');
  if (video.playable) row.classList.add('playable');
  if (video.bvid && video.bvid === current) row.setAttribute('aria-current', 'true');
  if (video.coverUrl) {
    const cover = element('img', 'cover');
    cover.src = video.coverUrl;
    cover.alt = '';
    cover.loading = 'lazy';
    cover.referrerPolicy = 'no-referrer';
    cover.addEventListener('error', () => cover.remove(), { once: true });
    row.append(cover);
  }
  const info = element('div', 'result-info');
  const title = element(video.playable ? 'a' : 'span', 'result-title', video.title);
  if (video.playable) {
    title.href = videoUrl(video);
    title.addEventListener('click', (event) => {
      if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (actions.play(video)) event.preventDefault();
    });
  }
  const byline = element('div', 'meta');
  const canLink = settings.uploaderLink && video.uploaderUid;
  const uploader = element(canLink ? 'a' : 'span', canLink ? 'card-action' : '',
    video.uploaderName || 'UP 主未知');
  if (canLink) {
    uploader.href = `https://space.bilibili.com/${video.uploaderUid}`;
    uploader.target = '_blank';
    uploader.rel = 'noopener noreferrer';
  }
  byline.append(uploader);
  const meta = [duration(video.durationSec)];
  if (video.bvid && video.bvid === current) meta.push('正在播放');
  else if (!video.playable) meta.push('请在原生列表查看');
  byline.append(' · ' + meta.join(' · '));
  info.append(title, byline);
  const details = element('div', 'meta details');
  if (video.bvid && settings.copyBvid) {
    const copy = element('button', 'card-action copy-bvid', settings.showBvid ? video.bvid : '复制 BV 号');
    copy.type = 'button';
    copy.setAttribute('aria-label', settings.showBvid ? `复制 ${video.bvid}` : '复制 BV 号');
    copy.title = '复制 BV 号';
    copy.addEventListener('click', () => actions.copy(video.bvid));
    details.append(copy);
  } else if (video.bvid && settings.showBvid) {
    details.append(video.bvid);
  }
  const metadata = [settings.showUploaderUid && video.uploaderUid && `UID ${video.uploaderUid}`,
    settings.showPublishedDate && video.publishedAt && `发布 ${when.format(video.publishedAt * 1000)}`,
    settings.showAddedDate && video.addedAt && `加入 ${when.format(video.addedAt * 1000)}`].filter(Boolean);
  if (metadata.length) details.append((details.hasChildNodes() ? ' · ' : '') + metadata.join(' · '));
  if (details.hasChildNodes()) info.append(details);
  row.append(info);
  if (video.bvid && video.aid) {
    const remove = element('button', 'card-action remove-video', '删除');
    remove.type = 'button';
    remove.setAttribute('aria-disabled', String(!canDelete));
    remove.dataset.bwloDelete = video.bvid;
    if (canDelete && !settings.confirmDelete) setDeleteTarget(remove, video, view.account);
    remove.setAttribute('aria-label', `从稍后再看删除 ${video.title}`);
    remove.title = canDelete ? '从稍后再看删除' : '当前原生模式或列表状态暂不可删除';
    remove.addEventListener('click', (event) => {
      if (event.isTrusted && !event.defaultPrevented) actions.remove(video);
    });
    row.append(remove);
  }
  return row;
}

class Sidebar {
  constructor(container, actions, style) {
    this.actions = { ...actions, remove: (video) => this.confirmDelete(video) };
    this.container = container;
    this.host = element('div', 'bwlo-sidebar');
    this.root = this.host.attachShadow({ mode: 'open' });
    const section = element('section');
    section.setAttribute('aria-label', '稍后再看增强');
    section.innerHTML = `
      <header>
        <strong>筛选与队列</strong>
        <button type="button" class="jump-current" disabled>当前播放</button>
        <button type="button" data-action="refresh">刷新</button>
        <button type="button" data-action="toggle">关闭增强</button>
      </header>
      <div class="status" role="status"></div>
      <div class="quick-notice" role="status" hidden></div>
      <div class="controls" hidden>
        <div class="filters">
          <details class="uploaders">
            <summary>全部 UP 主</summary>
            <div class="uploader-tools">
              <input type="search" class="uploader-query" placeholder="搜索 UP 主或 UID" aria-label="搜索 UP 主或 UID" maxlength="100">
              <select data-key="uploaderSort" aria-label="UP 主排序">
                <option value="count">按数量</option><option value="name">按名称</option>
              </select>
              <button type="button" data-action="clear-uploaders">清空</button>
            </div>
            <div class="uploader-list" role="group" aria-label="筛选 UP 主"></div>
          </details>
          <input type="search" data-key="title" placeholder="仅搜索视频标题" aria-label="搜索视频标题" maxlength="200">
          <details class="more-settings">
            <summary>更多设置</summary>
            <div class="settings-content">
              <div class="row">
                <select data-key="sort" aria-label="稿件排序">
                  <option value="addedAt">加入时间</option><option value="publishedAt">发布时间</option><option value="durationSec">时长</option>
                </select>
                <select data-key="direction" aria-label="稿件排序方向">
                  <option value="desc">降序</option><option value="asc">升序</option>
                </select>
                <select data-key="duration" aria-label="时长区间">
                  <option value="all">全部时长</option><option value="short">少于 10 分钟</option>
                  <option value="medium">10–30 分钟</option><option value="long">30–60 分钟</option><option value="extra">60 分钟及以上</option>
                </select>
              </div>
              <div class="row">
                <select data-key="mode" aria-label="增强播放模式">
                  <option value="sequence">顺序播放</option><option value="random">随机播放</option>
                </select>
                <button type="button" data-action="reset">重置条件</button>
                <button type="button" data-action="native" aria-expanded="false">开启原生列表</button>
              </div>
              <div class="row card-options">
                <label><input type="checkbox" data-key="uploaderLink"> 点击 UP 主打开主页</label>
                <label><input type="checkbox" data-key="copyBvid"> 启用 BV 号复制</label>
                <label><input type="checkbox" data-key="showUploaderUid"> 显示 UID</label>
                <label><input type="checkbox" data-key="showBvid"> 显示 BV 号</label>
                <label><input type="checkbox" data-key="showAddedDate"> 显示加入日期</label>
                <label><input type="checkbox" data-key="showPublishedDate"> 显示发布日期</label>
                <label title="关闭后，点删除会立即将该视频移出稍后再看。"><input type="checkbox" data-key="confirmDelete"> 删除前二次确认</label>
              </div>
              <div class="appearance">
                <div class="row">
                  <strong>外观</strong>
                  <select class="theme-mode" aria-label="侧栏主题">
                    <option value="auto">跟随浏览器</option>
                    <option value="light">浅色</option>
                    <option value="dark">深色</option>
                  </select>
                  <button type="button" class="reset-colors">恢复配色</button>
                </div>
                <div class="row swatches">
                  <label><input type="color" data-color="background">背景</label>
                  <label><input type="color" data-color="text">文字</label>
                  <label><input type="color" data-color="accent">强调色</label>
                </div>
                <small class="theme-hint"></small>
              </div>
            </div>
          </details>
        </div>
        <div class="totals" aria-live="polite"></div>
        <div class="results-viewport" role="region" aria-label="筛选结果" tabindex="0">
          <div class="empty" hidden>没有匹配的视频。<button type="button" data-action="reset">清除条件</button></div>
          <ol class="results"></ol>
          <div class="result-sentinel" aria-hidden="true" hidden></div>
        </div>
      </div>
      <dialog aria-labelledby="bwlo-remove-title">
        <strong id="bwlo-remove-title">从稍后再看删除 1 条视频？</strong>
        <p class="remove-summary"></p>
        <p class="remove-effect"></p>
        <div class="row">
          <button type="button" class="cancel-delete" autofocus>取消</button>
          <button type="button" class="confirm-delete">确认删除</button>
        </div>
      </dialog>`;
    this.root.append(style, section);
    this.$ = (selector) => this.root.querySelector(selector);
    this.$('.jump-current').addEventListener('click', () => this.jumpToCurrent());
    const dialog = this.$('dialog');
    dialog.addEventListener('close', () => {
      if (!dialog.open) this.$('.confirm-delete').removeAttribute('data-account');
    });
    this.$('.cancel-delete').addEventListener('click', () => dialog.close());
    this.$('.confirm-delete').addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      dialog.close();
      if (!event.defaultPrevented) actions.removeUnavailable();
    });
    this.limit = batchSize;
    this.resultObserver = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || !this.view || this.limit >= this.view.filtered.length) return;
      const start = this.limit;
      this.limit += batchSize;
      this.renderRows(start);
    }, { root: this.$('.results-viewport'), rootMargin: '0px 0px 140px 0px' });
    this.$('.uploader-query').addEventListener('input', () => this.renderUploaders());
    this.root.querySelectorAll('[data-key]').forEach((field) => {
      field.addEventListener(field.type === 'search' ? 'input' : 'change', () => {
        actions.update(field.dataset.key, field.type === 'checkbox' ? field.checked : field.value);
      });
    });
    this.$('.uploader-list').addEventListener('change', ({ target }) => {
      if (target instanceof HTMLInputElement) actions.uploader(target.value, target.checked);
    });
    this.root.querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', () => actions[button.dataset.action]());
    });
    container.querySelector(':scope > .action-list-header').after(this.host);
    this.layoutEvents = new AbortController();
    this.bindAppearance(this.layoutEvents.signal);
    const scheduleFit = () => {
      if (this.fitFrame) return;
      this.fitFrame = requestAnimationFrame(() => {
        this.fitFrame = null;
        this.fitViewport();
      });
    };
    const options = { passive: true, signal: this.layoutEvents.signal };
    window.addEventListener('resize', scheduleFit, options);
    window.visualViewport?.addEventListener('resize', scheduleFit, options);
    this.layoutObserver = new ResizeObserver(scheduleFit);
    this.layoutObserver.observe(container.parentElement ?? container);
    this.layoutObserver.observe(container);
    this.fitViewport();
  }

  applyAppearance(appearance, preview = false) {
    const scheme = appearance.mode === 'auto' ? (this.darkMedia.matches ? 'dark' : 'light') : appearance.mode;
    const colors = appearance[scheme];
    const palette = paletteFor(scheme, colors);
    const section = this.$('section');
    section.style.colorScheme = scheme;
    for (const [name, value] of Object.entries(palette)) section.style.setProperty('--' + name, value);
    if (!preview) {
      this.$('.theme-mode').value = appearance.mode;
      for (const field of this.root.querySelectorAll('[data-color]')) field.value = colors[field.dataset.color];
    }
    const adjusted = Object.keys(colors).some((key) => colors[key] !== palette[key]);
    this.$('.theme-hint').textContent = (scheme === 'dark' ? '深色' : '浅色') +
      (adjusted ? ' · 已自动调整显示对比度' : ' · 浅色和深色分别保存配色');
    this.scheme = scheme;
  }

  bindAppearance(signal) {
    this.darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
    this.darkMedia.addEventListener('change', () => {
      if (this.view?.settings.appearance.mode === 'auto') this.applyAppearance(this.view.settings.appearance);
    }, { signal });
    const update = (value) => this.actions.update('appearance', value);
    this.$('.theme-mode').addEventListener('change', ({ target }) =>
      update({ ...this.view.settings.appearance, mode: target.value }));
    this.$('.reset-colors').addEventListener('click', () =>
      update({ ...this.view.settings.appearance, [this.scheme]: colorDefaults[this.scheme] }));
    for (const field of this.root.querySelectorAll('[data-color]')) {
      const selection = () => {
        const appearance = this.view.settings.appearance;
        return { ...appearance, [this.scheme]: { ...appearance[this.scheme], [field.dataset.color]: field.value } };
      };
      field.addEventListener('input', () => this.applyAppearance(selection(), true));
      field.addEventListener('change', () => update(selection()));
    }
  }

  fitViewport() {
    const section = this.$('section');
    const viewport = window.visualViewport;
    const viewportHeight = viewport?.height ?? document.documentElement.clientHeight;
    const bounds = section.getBoundingClientRect();
    if (!bounds.width || !viewportHeight) return;
    const available = Math.max(0, viewportHeight - viewportBottomGap);
    const minimum = Math.min(preferredPanelMinimum, available * 0.6);
    const documentTop = Math.max(0, bounds.top + window.scrollY);
    // Keep the last usable page position across external layout shifts.
    const visibleTop = Math.max(0, bounds.top - (viewport?.offsetTop ?? 0));
    const panelTop = available - documentTop >= minimum ? documentTop : this.panelTop ?? visibleTop;
    this.panelTop = panelTop;
    const height = Math.floor(Math.max(minimum, available - panelTop));
    const value = `${height}px`;
    if (section.style.getPropertyValue('--panel-height') !== value) {
      section.style.setProperty('--panel-height', value);
    }
  }

  renderUploaders() {
    const { videos, settings } = this.view;
    const groups = groupUploaders(videos, settings.uploaderSort, this.$('.uploader-query').value);
    const selected = new Set(settings.uploaderIds);
    const focus = this.root.activeElement?.value;
    const list = this.$('.uploader-list');
    const scroll = list.scrollTop;
    const fragment = document.createDocumentFragment();
    let restoreFocus;
    for (const { uid, name, count } of groups) {
      const label = element('label', 'uploader');
      const box = element('input');
      box.type = 'checkbox';
      box.value = uid;
      box.checked = selected.has(uid);
      if (focus === uid) restoreFocus = box;
      const display = element('span', '', name || 'UP 主未知');
      label.append(box, display, element('small', '', `${count} 条 · UID ${uid}`));
      fragment.append(label);
    }
    if (!groups.length) fragment.append(element('div', 'meta', '未找到有 UID 的 UP 主'));
    list.replaceChildren(fragment);
    list.scrollTop = scroll;
    restoreFocus?.focus({ preventScroll: true });
    this.$('summary').textContent = selected.size ? `已选 ${selected.size} 位 UP 主` : '全部 UP 主';
  }

  renderRows(start = 0) {
    const results = this.$('.results');
    const { filtered } = this.view;
    const fragment = document.createDocumentFragment();
    for (const video of filtered.slice(start, this.limit)) fragment.append(card(video, this.view, this.actions));
    if (start) results.append(fragment);
    else results.replaceChildren(fragment);
    const sentinel = this.$('.result-sentinel');
    this.resultObserver.unobserve(sentinel);
    sentinel.hidden = this.limit >= filtered.length;
    if (!sentinel.hidden) this.resultObserver.observe(sentinel);
  }

  confirmDelete(video) {
    if (!this.view.canDelete || !this.view.settings.confirmDelete) return this.actions.removeUnavailable();
    const dialog = this.$('dialog');
    if (dialog.open) return;
    const button = this.$('.confirm-delete');
    button.dataset.bwloConfirmDelete = video.bvid;
    setDeleteTarget(button, video, this.view.account);
    this.$('.remove-summary').textContent = `${video.title}（${video.bvid}）`;
    this.$('.remove-effect').textContent = '只有删除正在播放的视频才会切换。重新添加时，原加入时间和位置可能改变。';
    dialog.showModal();
  }

  jumpToCurrent() {
    const { filtered, current } = this.view;
    const index = filtered.findIndex((video) => video.bvid === current);
    if (index < 0) return this.toast('当前视频不在筛选结果中');
    if (index >= this.limit) {
      const start = this.limit;
      this.limit = Math.ceil((index + 1) / batchSize) * batchSize;
      this.renderRows(start);
    }
    const viewport = this.$('.results-viewport');
    const row = this.$('.results').children[index];
    viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  }

  toast(message) {
    const notice = this.$('.quick-notice');
    clearTimeout(this.noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    this.noticeTimer = setTimeout(() => { notice.hidden = true; }, message.length <= 12 ? 1500 : 2800);
  }

  update(view) {
    const previous = this.view;
    this.view = view;
    if (previous?.account !== view.account && this.$('dialog').open) this.$('dialog').close();
    const { settings, snapshot, status, nativeVisible, countsAgree } = view;
    const section = this.$('section');
    if (previous?.settings.appearance !== settings.appearance) this.applyAppearance(settings.appearance);
    section.classList.toggle('disabled', !settings.enabled);
    this.$('.status').textContent = status;
    this.$('[data-action="toggle"]').textContent = settings.enabled ? '关闭增强' : '开启增强';
    this.$('[data-action="refresh"]').disabled = !settings.enabled || view.loading;
    this.$('.jump-current').disabled = !settings.enabled || !snapshot || !view.current;
    this.$('.controls').hidden = !settings.enabled || !snapshot;
    this.host.classList.toggle('bwlo-hide-native', Boolean(snapshot && settings.enabled && !nativeVisible));
    if (!settings.enabled || !snapshot) return;
    this.root.querySelectorAll('[data-key]').forEach((field) => {
      const value = settings[field.dataset.key];
      if (field.type === 'checkbox') field.checked = value;
      else if (field.value !== value) field.value = value;
    });
    const nativeToggle = this.$('[data-action="native"]');
    nativeToggle.textContent = nativeVisible ? '关闭原生列表' : '开启原生列表';
    nativeToggle.setAttribute('aria-expanded', String(nativeVisible));
    if (previous?.videos !== view.videos || previous.settings.uploaderIds !== settings.uploaderIds ||
        previous.settings.uploaderSort !== settings.uploaderSort) this.renderUploaders();
    if (previous?.snapshot !== snapshot || previous.filtered !== view.filtered || previous.countsAgree !== countsAgree) {
      const unknownUploader = view.videos.filter((video) => !video.uploaderUid).length;
      const uploaderNote = unknownUploader ? ` · ${unknownUploader} 条无 UP 主 UID` : '';
      const scope = snapshot.complete && countsAgree ? '全量' : '已加载';
      this.$('.totals').textContent = `${scope} ${totalText(view.videos)}｜结果 ${totalText(view.filtered)}${uploaderNote}`;
    }
    this.$('.empty').hidden = view.filtered.length !== 0;
    if (previous?.filtered !== view.filtered) {
      const results = this.$('.results-viewport');
      const preserve = previous?.snapshot !== snapshot;
      if (!preserve) this.limit = batchSize;
      const scroll = preserve ? results.scrollTop : 0;
      this.renderRows();
      results.scrollTop = scroll;
    } else if (previous?.current !== view.current || previous.canDelete !== view.canDelete ||
        cardSettingKeys.some((key) => previous.settings[key] !== settings[key])) {
      this.renderRows();
    }
  }

  destroy() {
    clearTimeout(this.noticeTimer);
    cancelAnimationFrame(this.fitFrame);
    this.layoutObserver.disconnect();
    this.layoutEvents.abort();
    this.resultObserver.disconnect();
    this.host.remove();
  }
}

// src/controller.js
const prefix = 'bwlo:';
const empty = Object.freeze([]);
const errors = {
  login: '请在 B 站登录后刷新播放页。',
  network: '网络请求未完成，稍后可手动刷新。',
  response: 'B 站拒绝或未返回预期数据，可稍后重试。',
  shape: 'B 站返回结构发生变化。',
  changed: '分页数据不一致，刷新后重试。',
  limit: '达到分页安全上限。',
  account: '账号已变化，请重新加载数据。',
};

function send(name, detail = {}) {
  document.dispatchEvent(new CustomEvent(prefix + name, { detail: JSON.stringify(detail) }));
}

function receive(name, callback) {
  document.addEventListener(prefix + name, (event) => {
    if (typeof event.detail !== 'string' || event.detail.length > 1024) return;
    let data;
    try {
      data = JSON.parse(event.detail);
    } catch {
      return;
    }
    if (data && typeof data === 'object') callback(data);
  });
}

const settingsKey = (uid) => `settings:v1:${uid}`;

function start({ readSettings, writeSettings, createSidebarStyle }) {
  let tabStorage;
  try {
    tabStorage = window.sessionStorage;
  } catch {
    // Browser policies may disable page storage.
  }
  const random = new RandomTraversal(tabStorage);
  let sidebar;
  let native = {};
  let snapshot = null;
  let settings = settingsFrom();
  let account = null;
  let task = null;
  let loading = false;
  let progress = '';
  let error = null;
  let note = '';
  let nativeVisible = false;
  let filtered = empty;
  let playable = empty;
  let checkedAt = 0;
  let loadedAt = 0;
  let head = null;
  let mountTimer;
  let syncTimer;
  let selected = false;
  let holdQueue = false;
  let inRoute = true;
  let lastProbe = 0;
  let armed = false;

  function sameRoute() {
    return /^\/(?:list|medialist\/play)\/watchlater\/?$/.test(location.pathname);
  }

  function queueStatus() {
    if (!sameRoute() || !sidebar || !snapshot?.complete || loading || error || !settings.enabled) return 'inactive';
    if (!native.filtered && Number.isSafeInteger(native.total) && native.total !== snapshot.total) return 'mismatch';
    if (!hasCustomQueue(settings)) return 'native';
    if (!native.ready || !isBvid(native.current)) return 'unsupported';
    if (native.filtered) return 'filtered';
    return 'active';
  }

  function draw() {
    const queue = queueStatus();
    const active = queue === 'active' || (settings.enabled && loading && holdQueue);
    if (armed !== active) {
      armed = active;
      send('arm', { active });
    }
    let status = '';
    if (settings.enabled) {
      status = progress || errors[error] || note || ({
        active: `增强队列已启用 · ${playable.length} 条可尝试播放`,
        native: '使用原生队列。设置筛选或排序后接管下一条。',
        unsupported: '暂未识别原生播放器，结果支持手动点播。',
        filtered: '当前原生播单已有筛选，请从稍后再看页进入无筛选的播放全部。',
        mismatch: '列表总数与原生播单不一致，请刷新后重试。',
        inactive: snapshot ? '数据尚未齐全，当前使用原生队列。'
          : native.ready ? '等待 B 站页面提供登录状态。' : '暂未识别原生播放器，等待读取列表。',
      })[queue];
    }
    sidebar?.update({
      settings,
      snapshot,
      status,
      loading,
      nativeVisible,
      countsAgree: native.filtered || !Number.isSafeInteger(native.total) || native.total === snapshot?.total,
      videos: snapshot?.videos ?? empty,
      filtered,
      current: native.current ?? new URL(location.href).searchParams.get('bvid'),
      account,
      canDelete: Boolean(snapshot && account && account === native.account &&
        native.deleteBlock === null),
    });
  }

  function compute() {
    filtered = snapshot ? filterVideos(snapshot.videos, settings) : empty;
    playable = filtered.filter((video) => video.playable);
    draw();
  }

  async function refresh({ force = false, probe = false } = {}) {
    const uid = native.account;
    if (!sidebar || !sameRoute() || !isId(uid) || (task && !force)) return;
    task?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    task = controller;
    checkedAt = Date.now();
    const quiet = probe && snapshot?.complete && account === uid;
    if (!quiet) showLoading('正在读取稍后再看列表…');
    try {
      if (account !== uid) {
        account = null;
        snapshot = null;
        head = null;
        settings = settingsFrom();
        compute();
        const key = settingsKey(uid);
        const stored = await readSettings(key);
        signal.throwIfAborted();
        account = uid;
        settings = settingsFrom(stored);
      }
      if (!settings.enabled) return;
      const firstPage = await readFirstPage(signal);
      const nextHead = listHead(firstPage);
      if (quiet && Date.now() - loadedAt < 600_000 && (head === nextHead ||
          (head === null && matchesSnapshotHead(firstPage, snapshot)))) {
        head = nextHead;
        error = null;
        return;
      }
      if (quiet) showLoading('检测到列表变化，正在同步…');
      const data = await readList({
        signal,
        firstPage,
        progress: (loaded, total) => {
          progress = `已核对 ${loaded} / ${total} 条…`;
          draw();
        },
      });
      signal.throwIfAborted();
      if (native.account !== uid) throw new ListError('account');
      snapshot = data;
      head = nextHead;
      loadedAt = Date.now();
      error = data.issue;
      compute();
    } catch (failure) {
      if (signal.aborted) return;
      if (failure.code === 'login' || failure.code === 'account') {
        account = null;
        settings = settingsFrom();
        random.reset();
      }
      if (!quiet || failure.code === 'login' || failure.code === 'account') snapshot = null;
      error = failure.code ?? 'response';
      compute();
    } finally {
      if (task === controller) {
        task = null;
        loading = false;
        holdQueue = false;
        progress = '';
        draw();
      }
    }
  }

  function showLoading(message) {
    holdQueue ||= queueStatusBeforeLoading();
    loading = true;
    error = null;
    note = '';
    progress = message;
    draw();
  }

  function save(next, recompute = true) {
    settings = settingsFrom(next);
    note = '';
    if (settings.mode !== 'random') random.reset();
    if (account) {
      writeSettings(settingsKey(account), settings).catch(() => {
        note = '设置保存失败，本页仍可使用。';
        draw();
      });
    }
    if (recompute) compute();
    else draw();
  }

  function scheduleSync() {
    if (!settings.enabled || !sidebar) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => refresh({ force: true, probe: true }), 750);
  }

  function selectVideo(video) {
    selected = false;
    random.reset();
    send('select', { bvid: video.bvid, aid: video.aid, type: video.type });
    return selected;
  }

  function changed(data, fromCard = false) {
    if (!settings.enabled || !sidebar) return;
    if (data.action === 'delete' && snapshot && account === native.account) {
      const matches = snapshot.videos.filter((video) => isBvid(data.bvid)
        ? video.bvid === data.bvid
        : isId(data.aid) && video.aid === data.aid);
      if (matches.length === 1) {
        const removed = matches[0];
        const allSettings = { ...settings, uploaderIds: [], title: '', duration: 'all' };
        const replacement = fromCard && data.wasCurrent === true
          ? nextAfterRemoval(filtered, filterVideos(snapshot.videos, allSettings), removed.key) : null;
        task?.abort();
        const videos = snapshot.videos.filter((video) => video !== removed).map((video) =>
          removed.nativeIndex !== null && video.nativeIndex !== null && video.nativeIndex > removed.nativeIndex
            ? { ...video, nativeIndex: video.nativeIndex - 1 }
            : video);
        snapshot = { ...snapshot, videos, total: Math.max(0, snapshot.total - 1) };
        head = null;
        if (replacement?.useAll) save(allSettings);
        else compute();
        if (replacement?.video) selectVideo(replacement.video);
      }
    }
    if (fromCard) sidebar.toast(data.nativeSynced ? '已从稍后再看删除' : '已删除，原生侧栏暂未刷新。');
    scheduleSync();
  }

  function queueStatusBeforeLoading() {
    return Boolean(snapshot?.complete && native.ready && !native.filtered && hasCustomQueue(settings));
  }

  function fromPlayer(data) {
    const reply = (action, target) => send('decision', { id: data.id, action, ...target });
    if (!isBvid(data.current) || ![-1, 1].includes(data.offset)) {
      reply('native');
      return;
    }
    if (loading && holdQueue && settings.enabled && hasCustomQueue(settings)) {
      reply('stop');
      return;
    }
    if (queueStatus() !== 'active' || data.filtered ||
        (data.total !== null && data.total !== snapshot.total)) {
      reply('native');
      return;
    }
    const ids = playable.map(({ bvid }) => bvid);
    const index = ids.indexOf(data.current);
    const next = settings.mode === 'random'
      ? (data.offset > 0 ? random.next(ids, data.current, account) : null)
      : index < 0 ? (data.offset > 0 ? ids[0] : null) : ids[index + data.offset];
    const video = playable.find(({ bvid }) => bvid === next);
    if (!video) {
      note = playable.length ? '已到增强队列边界。' : '没有可播放的筛选结果。';
      reply('stop');
      draw();
      return;
    }
    reply('play', { aid: video.aid, bvid: video.bvid, type: video.type });
  }

  // Vue can attach to existing markup without a DOM mutation. Retry only the
  // local bridge probe during startup, never the list request.
  let probeTimer;
  function retryNativeProbe(delay = 300) {
    clearTimeout(probeTimer);
    if (native.ready || delay > 4800) return;
    probeTimer = setTimeout(() => {
      if (!sidebar?.host.isConnected || !sameRoute() || native.ready) return;
      lastProbe = Date.now();
      send('probe');
      retryNativeProbe(delay * 2);
    }, delay);
  }

  function mount() {
    const routed = sameRoute();
    if (inRoute && !routed) {
      task?.abort();
      snapshot = null;
      account = null;
      settings = settingsFrom();
      nativeVisible = false;
      filtered = empty;
      playable = empty;
    }
    inRoute = routed;
    const container = routed ? document.querySelector('.action-list-container') : null;
    const header = container?.querySelector(':scope > .action-list-header');
    if (sidebar && (!header || sidebar.container !== container || !sidebar.host.isConnected)) {
      clearTimeout(probeTimer);
      sidebar.destroy();
      sidebar = null;
    }
    const mounted = header && !sidebar;
    if (mounted) {
      sidebar = new Sidebar(container, {
        update: (key, value) => save({ ...settings, [key]: value },
          key !== 'appearance' && key !== 'uploaderSort' && !cardSettingKeys.includes(key)),
        uploader: (uid, checked) => {
          const ids = new Set(settings.uploaderIds);
          if (checked) ids.add(uid);
          else ids.delete(uid);
          save({ ...settings, uploaderIds: [...ids] });
        },
        'clear-uploaders': () => save({ ...settings, uploaderIds: [] }),
        reset: () => save({ ...settings, uploaderIds: defaults.uploaderIds, title: defaults.title,
          duration: defaults.duration, sort: defaults.sort, direction: defaults.direction, mode: defaults.mode }),
        toggle: () => {
          save({ ...settings, enabled: !settings.enabled }, false);
          if (settings.enabled) refresh({ force: true });
          else {
            task?.abort();
            random.reset();
          }
        },
        refresh: () => refresh({ force: true }),
        native: () => {
          nativeVisible = !nativeVisible;
          draw();
        },
        removeUnavailable: () => {
          const message = ({
            random: '请将原生播单切回顺序模式，再从增强卡片删除。',
            filter: '请进入无筛选的原生播放全部页后再删除。',
          })[native.deleteBlock] ?? '当前无法连接原生删除，请使用原生列表。';
          sidebar?.toast(message);
        },
        copy: async (bvid) => {
          try {
            await navigator.clipboard.writeText(bvid);
            sidebar?.toast('已复制 BV 号');
          } catch {
            sidebar?.toast('复制失败，可手动选中 BV 号。');
          }
        },
        play: selectVideo,
      }, createSidebarStyle());
      draw();
    }
    if (mounted || Date.now() - lastProbe > 2000) {
      lastProbe = Date.now();
      send('probe');
    }
    if (mounted) retryNativeProbe();
    if (sidebar && !snapshot && !task && account !== native.account && native.account) refresh();
  }

  receive('state', (state) => {
    const oldTotal = native.total;
    const oldCurrent = native.current;
    const oldAccount = native.account;
    native = state;
    if (oldAccount !== state.account) {
      task?.abort();
      snapshot = null;
      account = null;
      settings = settingsFrom();
      nativeVisible = false;
      random.reset();
      compute();
      if (state.account) refresh({ force: true });
      return;
    }
    if (snapshot?.complete && !state.filtered && Number.isSafeInteger(oldTotal) &&
        Number.isSafeInteger(state.total) && oldTotal !== state.total && state.total !== snapshot.total) {
      scheduleSync();
    } else {
      if (note && state.current !== oldCurrent) note = '';
      draw();
    }
  });
  receive('changed', changed);
  receive('card-deleted', (data) => changed(data, true));
  document.addEventListener('bili-card-watch-later-change', scheduleSync);
  receive('delete-status', ({ status }) => {
    const message = ({
      failed: '删除失败，列表保持原状。',
      unsupported: '未找到该稿件的原生删除入口。',
      pending: '正在通过 B 站移除此稿件…',
      busy: '正在切换视频，请稍后再删除。',
    })[status];
    if (message) sidebar?.toast(message);
  });
  receive('playback-status', () => {
    note = 'B 站暂未加载目标稿件，可稍后再点一次。';
    sidebar?.toast(note);
    draw();
  });
  receive('selected', () => { selected = true; });
  receive('handoff', fromPlayer);

  const scheduleMount = () => {
    if (mountTimer) return;
    mountTimer = setTimeout(() => {
      mountTimer = null;
      mount();
    }, 150);
  };
  new MutationObserver(scheduleMount).observe(document.documentElement, { childList: true, subtree: true });
  window.navigation?.addEventListener('currententrychange', scheduleMount);
  window.addEventListener('popstate', scheduleMount);
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted && settings.enabled) refresh({ force: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - checkedAt > 15_000) refresh({ probe: true });
  });
  setInterval(() => {
    if (settings.enabled && !document.hidden && Date.now() - checkedAt > 90_000) refresh({ probe: true });
  }, 15_000);
  mount();
}

const nativeCss = ".bwlo-sidebar.bwlo-hide-native ~ #playlist-video-action-list-body {\n  display: none !important;\n}\n.action-list-header-folded + .bwlo-sidebar {\n  display: none;\n}";

const sidebarCss = ":host {\n  display: block;\n  color: inherit;\n  font: 13px/1.5 system-ui, sans-serif;\n}\n*, *::before, *::after { box-sizing: border-box; }\n[hidden] { display: none !important; }\nsection {\n  color: var(--text);\n  accent-color: var(--accent);\n  display: grid;\n  grid-template-rows: auto auto minmax(0, 1fr);\n  height: var(--panel-height, 0px);\n  overflow: hidden;\n  padding: 10px 12px;\n  background: var(--background);\n  border-top: 1px solid var(--line);\n}\nsection.disabled { height: auto; }\nheader, .row, .uploader-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }\nheader strong { margin-right: auto; font-size: 14px; }\nbutton, select, input[type=\"search\"] {\n  min-width: 0;\n  border: 1px solid var(--border);\n  border-radius: 6px;\n  background: var(--background);\n  color: inherit;\n  font: inherit;\n  padding: 4px 7px;\n}\nbutton, select, summary { cursor: pointer; }\nbutton:disabled { cursor: default; color: var(--muted); }\nbutton:not(:disabled):hover, summary:hover, a:hover { color: var(--accent); }\n:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }\n.status, .totals, .meta { color: var(--muted); font-size: 12px; }\n.status { margin: 4px 0; }\n.quick-notice {\n  position: fixed;\n  inset: auto auto 24px 50%;\n  z-index: 2147483647;\n  transform: translateX(-50%);\n  max-width: min(360px, calc(100vw - 30px));\n  padding: 7px 12px;\n  border-radius: 6px;\n  background: #242629;\n  color: #fff;\n  pointer-events: none;\n}\n.controls { display: flex; flex-direction: column; gap: 6px; min-height: 0; }\n.filters {\n  display: grid;\n  flex: 0 1 auto;\n  gap: 6px;\n  min-height: 0;\n  max-height: 52%;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n}\n.uploaders { border: 1px solid var(--line); border-radius: 6px; padding: 5px 7px; }\n.uploader-tools { margin: 6px 0; }\n.uploader-query { flex: 1 1 120px; }\n.uploader-list { overflow: auto; overscroll-behavior: contain; }\n.uploader-list { max-height: 170px; }\n.uploader { display: flex; gap: 5px; align-items: center; cursor: pointer; padding: 2px; }\n.uploader span { overflow-wrap: anywhere; }\n.uploader small { margin-left: auto; flex: none; color: var(--muted); }\n.results-viewport { flex: 1 1 0; min-height: 0; overflow: auto; overscroll-behavior: contain; }\n.results { margin: 0; padding: 0; list-style: none; }\n.result-sentinel { height: 1px; }\n.result { position: relative; display: flex; gap: 8px; align-items: flex-start; padding: 6px 4px; border-bottom: 1px solid var(--line); }\n.result.playable:not([aria-current=\"true\"]):hover { background: var(--hover); }\n.result[aria-current=\"true\"] { background: var(--current); box-shadow: inset 3px 0 var(--accent); }\n.cover { flex: 0 0 auto; width: 62px; aspect-ratio: 16 / 10; border-radius: 4px; object-fit: cover; }\n.result-info { min-width: 0; overflow-wrap: anywhere; }\n.result-title { font-size: 14px; line-height: 1.4; font-weight: 600; color: inherit; text-decoration: none; }\n.result-title[href]::after { position: absolute; inset: 0; content: \"\"; }\n.card-action { position: relative; z-index: 1; color: var(--accent); }\n.copy-bvid { padding: 0; border: 0; font-size: inherit; background: transparent; }\n.remove-video { flex: none; margin-left: auto; color: var(--danger); padding: 1px 5px; font-size: 12px; }\n.remove-video[aria-disabled=\"true\"] { color: var(--muted); }\n.confirm-delete { color: var(--danger); }\ndialog { color: var(--text); background: var(--background); width: min(370px, calc(100vw - 32px)); border: 1px solid var(--border); border-radius: 8px; }\ndialog::backdrop { background: #0005; }\ndialog p { overflow-wrap: anywhere; }\n.more-settings > summary { color: var(--muted); font-size: 12px; }\n.settings-content { display: grid; gap: 6px; padding-top: 6px; }\n.card-options label { display: inline-flex; align-items: center; font-size: 12px; }\n.details { font-size: 11px; }\ninput::placeholder, .theme-hint { opacity: 1; color: var(--muted); }\n.appearance { border-top: 1px solid var(--line); padding: 7px 0 2px; }\n.appearance strong { font-size: 13px; }\n.reset-colors { margin-left: auto; }\n.swatches { margin: 8px 0 3px; gap: 12px; }\n.swatches label { display: inline-flex; gap: 4px; align-items: center; cursor: pointer; }\ninput[type=\"color\"] {\n  width: 28px; height: 24px; border: 1px solid var(--border); cursor: pointer;\n  border-radius: 6px; background: var(--background); padding: 2px;\n}\ninput[type=\"color\"]::-webkit-color-swatch-wrapper { padding: 0; }\ninput[type=\"color\"]::-webkit-color-swatch { border: none; border-radius: 3px; }\nbutton:not(:disabled):hover, a:hover { text-decoration: underline; }\n@media (forced-colors: active) {\n  .result[aria-current=\"true\"] { border-left: 3px solid Highlight; }\n}";

function installPageBridge() {

(() => {
  'use strict';
  if (document.documentElement.hasAttribute('data-bwlo-userscript')) return;

  const prefix = 'bwlo:';
  const sidebarSelector = '.action-list-container';
  const bvidPattern = /^BV[0-9A-Za-z]{10}$/;
  const idPattern = /^[1-9][0-9]{0,19}$/;
  let native = null;
  let restore = null;
  let stopWatching = null;
  let stopBroadcast = null;
  let pending = false;
  let requestNumber = 0;
  let armed = false;
  let deleting = null;

  function supportedRoute() {
    return /^\/(?:list|medialist\/play)\/watchlater\/?$/.test(location.pathname);
  }

  function send(name, data) {
    document.dispatchEvent(new CustomEvent(prefix + name, { detail: JSON.stringify(data) }));
  }

  function state(vm) {
    const uid = vm?.userInfo?.isLogin === true ? vm.userInfo.mid : null;
    const account = idPattern.test(uid) && (typeof uid === 'string' || Number.isSafeInteger(uid)) ? String(uid) : null;
    const filtered = Boolean(Object.values(vm?.$store?.state?.watchlaterCfg ?? {}).some(Boolean));
    return {
      ready: Boolean(vm && typeof vm.getPrevAndNextVideo === 'function' && typeof vm.switchVideo === 'function'),
      current: bvidPattern.test(vm?.bvid) ? vm.bvid : null,
      part: Number(vm?.p) || 1,
      total: Number.isSafeInteger(vm?.listTotal) && vm.initFetched ? vm.listTotal : null,
      filtered,
      account,
      deleteBlock: !account || !deleteDefinition(vm) ? 'structure'
        : filtered ? 'filter' : vm.isRandomPlay ? 'random' : null,
    };
  }

  function parse(event) {
    if (typeof event.detail !== 'string' || event.detail.length > 1024) return null;
    try {
      return JSON.parse(event.detail);
    } catch {
      return null;
    }
  }

  function ask(vm, offset) {
    const id = ++requestNumber;
    let result = null;
    const receive = (event) => {
      const data = parse(event);
      if (data?.id === id) result = data;
    };
    document.addEventListener(prefix + 'decision', receive);
    try {
      const { current, total, filtered } = state(vm);
      send('handoff', { id, offset, current, total, filtered });
    } finally {
      document.removeEventListener(prefix + 'decision', receive);
    }
    return result;
  }

  function selectNative(vm, bvid) {
    const item = vm.validResourceList?.find((entry) => entry.bvid === bvid);
    if (!item || !idPattern.test(item.aid) || !idPattern.test(item.pages?.[0]?.cid ?? item.cid) ||
        ![2, 24].includes(item.type) || item.chargingPay) return null;
    return {
      bvid,
      aid: item.aid,
      p: 1,
      cid: item.pages?.[0]?.cid ?? item.cid,
      type: item.type,
      episodeId: item.episodeId,
      seasonId: item.seasonId,
    };
  }

  function navigate(target) {
    if (!supportedRoute() || !bvidPattern.test(target?.bvid) || !idPattern.test(target.aid)) return false;
    const url = new URL('/list/watchlater', location.origin);
    url.searchParams.set('oid', target.aid);
    url.searchParams.set('bvid', target.bvid);
    location.assign(url.href);
    return true;
  }

  function canLoadWindow(vm, target) {
    return vm?.initFetched && vm.isRandomPlay === false && !state(vm).filtered &&
      bvidPattern.test(target?.bvid) && idPattern.test(target.aid) && [2, 24].includes(target.type) &&
      typeof vm.$store?.commit === 'function' && typeof vm.loadResourceList === 'function';
  }

  async function loadTarget(vm, target, enhanced) {
    const existing = selectNative(vm, target.bvid);
    if (existing) return existing;
    if (!canLoadWindow(vm, target)) return null;
    const store = vm.$store;
    const previous = store.state;
    if (previous.listResetting || previous.resourceListLoadTs) return null;
    const { cursor, direction, resourceList, listTotal, listError } = previous;
    const startVideo = vm.bvid;
    const account = state(vm).account;
    const targetCursor = { bvid: target.bvid, oid: target.aid, otype: target.type };
    const ownsWindow = () => native === vm && supportedRoute() && state(vm).account === account &&
      store.state.cursor === targetCursor;
    let item = null;
    store.commit('setListResetting', true);
    try {
      store.commit('setCursor', targetCursor);
      store.commit('setDirection', false);
      await vm.loadResourceList();
      if (ownsWindow() && vm.bvid === startVideo && (!enhanced || armed) &&
          store.state.listError?.code === 200) {
        const found = selectNative(vm, target.bvid);
        if (String(found?.aid) === target.aid) item = found;
      }
    } catch {
      // The regular playlist URL remains the fallback for an incompatible native window.
    } finally {
      if (ownsWindow()) {
        if (!item && vm.bvid === startVideo) {
          store.commit('setResourceList', resourceList);
          store.commit('setListTotal', listTotal);
          store.commit('setListError', listError);
        }
        store.commit('setCursor', cursor);
        store.commit('setDirection', direction);
        store.commit('setListResetting', false);
      }
    }
    return item;
  }

  async function findPlaybackTarget(vm, target, enhanced = false) {
    if (pending) return {};
    pending = true;
    const startVideo = vm.bvid;
    const account = state(vm).account;
    try {
      const supported = canLoadWindow(vm, target);
      const item = await loadTarget(vm, target, enhanced);
      if (vm !== native || !supportedRoute() || vm.bvid !== startVideo || state(vm).account !== account ||
          (enhanced && !armed)) return {};
      if (item) return item;
      if (supported) send('playback-status', {});
      else navigate(target);
      return {};
    } finally {
      pending = false;
    }
  }

  function patch(vm) {
    const original = vm.getPrevAndNextVideo;
    const enhanced = async function (options) {
      if (!supportedRoute() || options?.skip || ![-1, 1].includes(options?.offset)) {
        return original.call(this, options);
      }
      const current = this.validResourceList?.find((entry) => entry.bvid === this.bvid);
      const p = Number(this.p);
      const parts = current?.pages?.length ?? 0;
      if ((options.offset === 1 && p < parts) || (options.offset === -1 && p > 1)) {
        return original.call(this, options);
      }
      const result = ask(this, options.offset);
      if (!result || result.action === 'native') return original.call(this, options);
      if (result.action !== 'play') return {};
      return findPlaybackTarget(this, result, true);
    };
    vm.getPrevAndNextVideo = enhanced;
    return () => {
      if (vm.getPrevAndNextVideo === enhanced) vm.getPrevAndNextVideo = original;
    };
  }

  function watchBroadcast(vm) {
    let owner = vm;
    while (owner && !Object.hasOwn(owner, '$broadcastWatchlater')) owner = Object.getPrototypeOf(owner);
    const original = owner?.$broadcastWatchlater;
    if (typeof original !== 'function') return null;
    const wrapper = function (data) {
      const result = original.apply(this, arguments);
      if (supportedRoute() && ['add', 'delete'].includes(data?.action)) {
        const aid = idPattern.test(data.video?.aid) ? String(data.video.aid) : null;
        if (data.action === 'delete' && aid && deleting?.aid === aid) deleting.observed = true;
        else send('changed', { action: data.action, aid });
      }
      return result;
    };
    owner.$broadcastWatchlater = wrapper;
    return () => {
      if (owner.$broadcastWatchlater === wrapper) owner.$broadcastWatchlater = original;
    };
  }

  function deleteDefinition(vm) {
    return vm?.$options?.components?.ActionListItem ??
      vm?.$children?.find((child) => child.$options?.name === 'ActionListItem')?.constructor;
  }

  function createNativeRow(vm, item) {
    const definition = deleteDefinition(vm);
    const Ctor = typeof definition === 'function' ? definition : vm.$options?._base?.extend(definition);
    if (typeof Ctor !== 'function') return null;
    return new Ctor({ parent: vm, propsData: {
      info: item, playlist: vm.playlist, isRandomPlay: vm.isRandomPlay,
    } });
  }

  function updateNativeAfterDelete(vm, bvid, nativeIndex) {
    const removed = vm.resourceList.find((entry) => entry.bvid === bvid);
    const total = vm.listTotal;
    const index = removed?.index ?? (nativeIndex === null ? null
      : vm.playReverse ? total - 1 - nativeIndex : nativeIndex);
    const remaining = vm.resourceList.filter((entry) => entry.bvid !== bvid).map((entry) =>
      index !== null && index >= 0 && entry.index > index ? { ...entry, index: entry.index - 1 } : entry);
    if (remaining.length && removed?.isHead) remaining[0] = { ...remaining[0], isHead: true };
    if (remaining.length && removed?.isTail) remaining[remaining.length - 1] = { ...remaining.at(-1), isTail: true };
    vm.setResourceList(remaining);
    if (Number.isSafeInteger(total) && total > 0) vm.setListTotal(total - 1);
  }

  async function deleteFromCard(event) {
    if (!event.isTrusted || deleting || !supportedRoute()) return;
    const [button] = event.composedPath();
    const root = button?.getRootNode?.();
    if (!root?.host?.matches('.bwlo-sidebar') || root.host.parentElement !== document.querySelector(sidebarSelector)) return;
    const confirmedButton = button.matches?.('button[data-bwlo-confirm-delete]:enabled') && button.closest('dialog')?.open;
    const directButton = button.matches?.('button.remove-video[data-bwlo-delete][data-account][aria-disabled="false"]:enabled');
    if (!confirmedButton && !directButton) return;
    event.preventDefault();
    const vm = native;
    const { bwloConfirmDelete, bwloDelete, aid, index, account } = button.dataset;
    const bvid = confirmedButton ? bwloConfirmDelete : bwloDelete;
    const status = (value) => send('delete-status', { status: value });
    const sameAccount = () => native === vm && state(vm).account === account;
    if (pending) return status('busy');
    if (state(vm).deleteBlock || !sameAccount() || !bvidPattern.test(bvid) || !idPattern.test(aid) ||
        !Array.isArray(vm.resourceList)) return status('unsupported');
    const loaded = vm.resourceList.find((entry) => entry.bvid === bvid);
    const nativeIndex = index !== undefined && Number.isSafeInteger(Number(index)) ? Number(index) : null;
    if ((loaded && String(loaded.aid) !== aid) ||
        typeof vm.setListTotal !== 'function' || typeof vm.setResourceList !== 'function') {
      return status('unsupported');
    }
    deleting = { aid, observed: false };
    status('pending');
    let confirmed = false;
    let nativeSynced = false;
    let row;
    const success = () => { confirmed = true; };
    try {
      const item = loaded ?? { bvid, aid };
      // The mounted row would also trigger the site's original next item.
      row = createNativeRow(vm, item);
      if (!row || typeof row.itemDelete !== 'function' || typeof row.$on !== 'function') return status('unsupported');
      row.$on('delete', success);
      await row.itemDelete(item, event);
      if (!confirmed) return status('failed');
      if (sameAccount()) {
        updateNativeAfterDelete(vm, bvid, nativeIndex);
        nativeSynced = true;
      }
    } catch {
      if (!confirmed) status('failed');
    } finally {
      const { observed } = deleting;
      deleting = null;
      if (sameAccount()) {
        if (confirmed) send('card-deleted', { action: 'delete', bvid, aid, nativeSynced, wasCurrent: vm.bvid === bvid });
        else if (observed) send('changed', { action: 'delete', bvid, aid });
      }
      row?.$off?.('delete', success);
      row?.$destroy?.();
    }
  }

  function findNative() {
    if (!supportedRoute()) return null;
    const root = document.querySelector(sidebarSelector);
    // Vue 2 associates a component instance with its rendered root element.
    for (let vm = root?.__vue__; vm; vm = vm.$parent) {
      if (vm.$options?.name === 'ActionList' && vm.playlist?.type === 2 && state(vm).ready) return vm;
    }
    return null;
  }

  function synchronize(reply = false) {
    const next = findNative();
    if (next !== native) {
      restore?.();
      restore = null;
      stopWatching?.();
      stopBroadcast?.();
      native = next;
      stopWatching = next?.$watch(() => JSON.stringify(state(next)), () => send('state', state(next)));
      stopBroadcast = next ? watchBroadcast(next) : null;
      reply = true;
    }
    if (native && armed && !restore) restore = patch(native);
    if (!armed && restore) {
      restore();
      restore = null;
    }
    if (reply) send('state', state(native));
  }

  document.addEventListener(prefix + 'arm', (event) => {
    armed = parse(event)?.active === true;
    if (supportedRoute()) synchronize();
  });
  document.addEventListener(prefix + 'probe', () => synchronize(true));
  document.addEventListener('click', deleteFromCard, true);
  document.addEventListener(prefix + 'select', async (event) => {
    const data = parse(event);
    if (!native || !supportedRoute() || !bvidPattern.test(data?.bvid) || !idPattern.test(data.aid)) return;
    const vm = native;
    send('selected', { bvid: data.bvid });
    const item = await findPlaybackTarget(vm, data);
    if (item.bvid && vm === native) vm.switchVideo(item);
  });
  synchronize();
})();

}

// A running RC14 extension also answers this synchronous probe. Let it own
// the sidebar and the native click handler when both packages are present.
function hasPageBridge() {
  let detected = false;
  const detect = () => { detected = true; };
  document.addEventListener('bwlo:state', detect);
  document.dispatchEvent(new CustomEvent('bwlo:probe'));
  document.removeEventListener('bwlo:state', detect);
  return detected;
}

function stylesheet(css) {
  const style = document.createElement('style');
  style.textContent = css;
  return style;
}

// Runs in the page context so that the native Vue playlist is accessible.
function startUserscript() {
  if (window.top !== window || location.origin !== 'https://www.bilibili.com' ||
      !/^\/(?:list|medialist\/play)\/watchlater\/?$/.test(location.pathname)) return;
  if (hasPageBridge() || document.querySelector('.bwlo-sidebar')) return;
  document.head.append(stylesheet(nativeCss));
  installPageBridge();
  document.documentElement.setAttribute('data-bwlo-userscript', '');
  start({
    async readSettings(key) {
      return GM_getValue(key, null);
    },
    async writeSettings(key, settings) {
      GM_setValue(key, settings);
    },
    createSidebarStyle() {
      return stylesheet(sidebarCss);
    },
  });
}

startUserscript();

})();
