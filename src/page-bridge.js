(() => {
  'use strict';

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

  function supportedRoute() {
    return /^\/(?:list|medialist\/play)\/watchlater\/?$/.test(location.pathname);
  }

  function send(name, data) {
    document.dispatchEvent(new CustomEvent(prefix + name, { detail: JSON.stringify(data) }));
  }

  function state(vm) {
    return {
      ready: Boolean(vm && typeof vm.getPrevAndNextVideo === 'function' && typeof vm.switchVideo === 'function'),
      current: bvidPattern.test(vm?.bvid) ? vm.bvid : null,
      part: Number(vm?.p) || 1,
      total: Number.isSafeInteger(vm?.listTotal) && vm.initFetched ? vm.listTotal : null,
      filtered: Boolean(Object.values(vm?.$store?.state?.watchlaterCfg ?? {}).some(Boolean)),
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
      send('handoff', { id, offset, ...state(vm) });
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
      const item = selectNative(this, result.bvid);
      if (item) return item;
      // Reset the native window around the new video when it has not been loaded by the site.
      if (!pending) {
        pending = navigate(result);
        if (pending) setTimeout(() => { pending = false; }, 2000);
      }
      return {};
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
      if (supportedRoute() && ['add', 'delete'].includes(data?.action)) send('changed', {});
      return result;
    };
    owner.$broadcastWatchlater = wrapper;
    return () => {
      if (owner.$broadcastWatchlater === wrapper) owner.$broadcastWatchlater = original;
    };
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
  document.addEventListener(prefix + 'select', (event) => {
    const data = parse(event);
    if (!native || !supportedRoute() || !bvidPattern.test(data?.bvid)) return;
    const item = selectNative(native, data.bvid);
    if (item) {
      native.switchVideo(item);
      send('selected', { bvid: data.bvid });
    }
  });
  synchronize();
})();
