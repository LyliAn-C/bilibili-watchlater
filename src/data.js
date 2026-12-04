import { isBvid, isId } from './model.js';

const apiOrigin = 'https://api.bilibili.com';
const listPath = '/x/v2/medialist/toview/web';
const metadataPath = '/x/v2/history/toview/web?jsonp=jsonp';
const pageSize = 20;
const maxPages = 100;

export class ListError extends Error {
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

export async function readFirstPage(signal, get = request) {
  const page = await get(pagePath(1), signal);
  validatePage(page);
  return page;
}

export function listHead(page) {
  return JSON.stringify([page.count, page.has_more, page.list.map((item) => [
    item.index, item.bvid, item.arc_info?.aid, item.bangumi_info?.ep_id, item.arc_info?.state,
  ])]);
}

export function matchesSnapshotHead(page, snapshot) {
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

export function normalizeVideo(raw, metadata, index) {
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

export async function readList({ signal, firstPage, progress = () => {}, get = request,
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
