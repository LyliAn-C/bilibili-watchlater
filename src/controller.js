import { ListError, listHead, readAccount, readFirstPage, readList } from './data.js';
import { defaults, filterVideos, hasCustomQueue, isBvid, settingsFrom } from './model.js';
import { RandomTraversal } from './queue.js';
import { Sidebar } from './sidebar.js';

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

export function start() {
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
    send('arm', { active: queue === 'active' || (settings.enabled && loading && holdQueue) });
    let status = '';
    if (settings.enabled) {
      status = progress || errors[error] || note || ({
        active: `增强队列已启用 · ${playable.length} 条可尝试播放`,
        native: '使用原生队列。设置筛选或排序后接管下一条。',
        unsupported: '暂未识别原生播放器，结果支持手动点播。',
        filtered: '当前原生播单已有筛选，请从稍后再看页进入无筛选的播放全部。',
        mismatch: '列表总数与原生播单不一致，请刷新后重试。',
        inactive: snapshot ? '数据尚未齐全，当前使用原生队列。' : '等待读取列表。',
      })[queue];
    }
    sidebar?.update({
      settings,
      snapshot,
      status,
      loading,
      nativeVisible: nativeVisible || queue !== 'active',
      countsAgree: native.filtered || !Number.isSafeInteger(native.total) || native.total === snapshot?.total,
      videos: snapshot?.videos ?? empty,
      filtered,
      current: native.current ?? new URL(location.href).searchParams.get('bvid'),
    });
  }

  function compute() {
    filtered = snapshot ? filterVideos(snapshot.videos, settings) : empty;
    playable = filtered.filter((video) => video.playable);
    draw();
  }

  async function refresh({ force = false, probe = false } = {}) {
    if (!sidebar || !sameRoute() || (task && !force)) return;
    task?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    task = controller;
    holdQueue ||= queueStatusBeforeLoading();
    loading = true;
    checkedAt = Date.now();
    error = null;
    note = '';
    progress = '正在确认 B 站登录状态…';
    draw();
    try {
      const uid = await readAccount(signal);
      signal.throwIfAborted();
      if (account !== uid) {
        account = null;
        snapshot = null;
        settings = settingsFrom();
        compute();
        const key = settingsKey(uid);
        const stored = await chrome.storage.local.get(key);
        signal.throwIfAborted();
        account = uid;
        settings = settingsFrom(stored[key]);
      }
      if (!settings.enabled) return;
      progress = '正在读取稍后再看列表…';
      draw();
      const firstPage = await readFirstPage(signal);
      const nextHead = listHead(firstPage);
      if (probe && snapshot?.complete && head === nextHead && Date.now() - loadedAt < 600_000) return;
      const data = await readList({
        signal,
        firstPage,
        progress: (loaded, total) => {
          progress = `已核对 ${loaded} / ${total} 条…`;
          draw();
        },
      });
      if (await readAccount(signal) !== uid) throw new ListError('account');
      signal.throwIfAborted();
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
      snapshot = null;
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

  function save(next, recompute = true) {
    settings = settingsFrom(next);
    note = '';
    if (settings.mode !== 'random') random.reset();
    if (account) {
      chrome.storage.local.set({ [settingsKey(account)]: settings }).catch(() => {
        note = '设置保存失败，本页仍可使用。';
        draw();
      });
    }
    if (recompute) compute();
    else draw();
  }

  function changed() {
    if (!settings.enabled || !sidebar) return;
    // Suspend decisions immediately when a native mutation has succeeded.
    holdQueue ||= queueStatusBeforeLoading();
    loading = true;
    progress = '原生列表已更新，正在同步…';
    draw();
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => refresh({ force: true }), 300);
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
    reply('play', { aid: video.aid, bvid: video.bvid });
  }

  function mount() {
    const routed = sameRoute();
    if (inRoute && !routed) {
      task?.abort();
      snapshot = null;
      account = null;
      settings = settingsFrom();
      filtered = empty;
      playable = empty;
    }
    inRoute = routed;
    const container = routed ? document.querySelector('.action-list-container') : null;
    const header = container?.querySelector(':scope > .action-list-header');
    if (sidebar && (!header || sidebar.container !== container || !sidebar.host.isConnected)) {
      sidebar.destroy();
      sidebar = null;
    }
    if (header && !sidebar) {
      sidebar = new Sidebar(container, {
        update: (key, value) => save({ ...settings, [key]: value }, key !== 'uploaderSort'),
        uploader: (uid, checked) => {
          const ids = new Set(settings.uploaderIds);
          if (checked) ids.add(uid);
          else ids.delete(uid);
          save({ ...settings, uploaderIds: [...ids] });
        },
        'clear-uploaders': () => save({ ...settings, uploaderIds: [] }),
        reset: () => save({ ...defaults, uploaderSort: settings.uploaderSort }),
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
        play: (video) => {
          selected = false;
          random.reset();
          send('select', { bvid: video.bvid });
          return selected;
        },
      });
      draw();
      if (!snapshot && !task) refresh();
    }
    send('probe');
  }

  receive('state', (state) => {
    const oldTotal = native.total;
    const oldCurrent = native.current;
    native = state;
    if (snapshot?.complete && !state.filtered && Number.isSafeInteger(oldTotal) &&
        Number.isSafeInteger(state.total) && oldTotal !== state.total && state.total !== snapshot.total) {
      changed();
    } else {
      if (note && state.current !== oldCurrent) note = '';
      draw();
    }
  });
  receive('changed', changed);
  document.addEventListener('bili-card-watch-later-change', changed);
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
