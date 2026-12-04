(() => {
  'use strict';
  const playbackPath = /^\/(?:list|medialist\/play)\/watchlater\/?$/;
  if (!playbackPath.test(location.pathname)) return;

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
  import(chrome.runtime.getURL('src/controller.js')).then(({ start }) => start());
})();
