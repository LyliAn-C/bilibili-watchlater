const playbackOrigin = 'https://www.bilibili.com';
const playbackPath = /^\/(?:list|medialist\/play)\/watchlater\/?$/;

chrome.runtime.onMessage.addListener((message, sender) => {
  const tabId = sender.tab?.id;
  if (message?.type !== 'bwlo:sync-action' || typeof message.enabled !== 'boolean' ||
      sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
      sender.documentLifecycle !== 'active' || sender.origin !== playbackOrigin ||
      !sender.url || !Number.isInteger(tabId)) return;

  const url = new URL(sender.url);
  const enabled = message.enabled && url.origin === playbackOrigin && playbackPath.test(url.pathname);
  const update = enabled ? chrome.action.enable(tabId) : chrome.action.disable(tabId);
  update.catch(() => {
    // The tab can close while its document is reporting a route change.
  });
});
