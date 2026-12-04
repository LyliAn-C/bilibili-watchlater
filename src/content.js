(() => {
  'use strict';
  if (!/^\/(?:list|medialist\/play)\/watchlater\/?$/.test(location.pathname)) return;
  import(chrome.runtime.getURL('src/controller.js')).then(({ start }) => start());
})();
