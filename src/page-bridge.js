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
