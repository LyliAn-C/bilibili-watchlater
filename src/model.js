import { appearanceFrom } from './theme.js';

export const defaults = Object.freeze({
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

export const cardSettingKeys = Object.freeze([
  'uploaderLink', 'copyBvid', 'showUploaderUid', 'showBvid', 'showAddedDate', 'showPublishedDate', 'confirmDelete',
]);

export const durationRanges = Object.freeze({
  all: [0, Infinity],
  short: [0, 600],
  medium: [600, 1800],
  long: [1800, 3600],
  extra: [3600, Infinity],
});

export const isBvid = (value) => typeof value === 'string' && /^BV[0-9A-Za-z]{10}$/.test(value);
export const isId = (value) => /^[1-9][0-9]{0,19}$/.test(String(value)) &&
  (typeof value === 'string' || Number.isSafeInteger(value));

export function settingsFrom(value) {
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

export function groupUploaders(videos, sort, query = '') {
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

export function hasCustomQueue(settings) {
  return settings.enabled && (settings.uploaderIds.length > 0 || searchText(settings.title) !== '' ||
    settings.duration !== 'all' || settings.sort !== defaults.sort ||
    settings.direction !== defaults.direction || settings.mode !== defaults.mode);
}

export function filterVideos(videos, settings) {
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

export function summarize(videos) {
  const result = { count: videos.length, seconds: 0, missing: 0 };
  for (const { durationSec } of videos) {
    if (durationSec === null) result.missing += 1;
    else result.seconds += durationSec;
  }
  return result;
}

export function nextAfterRemoval(results, all, removedKey) {
  const position = results.findIndex((video) => video.key === removedKey);
  const available = (video) => video.playable && video.key !== removedKey;
  const next = results.slice(position + 1).find(available) ?? results.find(available);
  return next ? { video: next, useAll: false }
    : { video: all.find(available) ?? null, useAll: true };
}

