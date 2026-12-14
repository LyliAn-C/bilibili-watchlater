(() => {
  'use strict';
  const playbackPath = /^\/(?:list|medialist\/play)\/watchlater\/?$/;
  if (!playbackPath.test(location.pathname) || document.documentElement.hasAttribute('data-bwlo-userscript')) return;

  let lastEnabled;
  function reportToolbarScope(force = false) {
    const enabled = playbackPath.test(location.pathname);
    if (!force && enabled === lastEnabled) return;
    lastEnabled = enabled;
    chrome.runtime.sendMessage({ type: 'bwlo:sync-action', enabled }).catch(() => {
      // The extension may have been reloaded while this page was open.
    });
  }

  window.navigation?.addEventListener('currententrychange', () => reportToolbarScope());
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) reportToolbarScope(true);
  });
  reportToolbarScope();
  const platform = {
    async readSettings(key) {
      const stored = await chrome.storage.local.get(key);
      return stored[key];
    },
    writeSettings(key, settings) {
      return chrome.storage.local.set({ [key]: settings });
    },
    createSidebarStyle() {
      const style = document.createElement('link');
      style.rel = 'stylesheet';
      style.href = chrome.runtime.getURL('src/sidebar.css');
      return style;
    },
  };
  import(chrome.runtime.getURL('src/controller.js')).then(({ start }) => {
    if (!document.documentElement.hasAttribute('data-bwlo-userscript')) start(platform);
  });
})();
