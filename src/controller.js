import { ListError, listHead, matchesSnapshotHead, readFirstPage, readList } from './data.js';
import { cardSettingKeys, defaults, filterVideos, hasCustomQueue, isBvid, isId, nextAfterRemoval, settingsFrom } from './model.js';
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

export function start({ readSettings, writeSettings, createSidebarStyle }) {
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
