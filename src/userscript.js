// A running RC14 extension also answers this synchronous probe. Let it own
// the sidebar and the native click handler when both packages are present.
function hasPageBridge() {
  let detected = false;
  const detect = () => { detected = true; };
  document.addEventListener('bwlo:state', detect);
  document.dispatchEvent(new CustomEvent('bwlo:probe'));
  document.removeEventListener('bwlo:state', detect);
  return detected;
}

function stylesheet(css) {
  const style = document.createElement('style');
  style.textContent = css;
  return style;
}

// Runs in the page context so that the native Vue playlist is accessible.
function startUserscript() {
  if (window.top !== window || location.origin !== 'https://www.bilibili.com' ||
      !/^\/(?:list|medialist\/play)\/watchlater\/?$/.test(location.pathname)) return;
  if (hasPageBridge() || document.querySelector('.bwlo-sidebar')) return;
  document.head.append(stylesheet(nativeCss));
  installPageBridge();
  document.documentElement.setAttribute('data-bwlo-userscript', '');
  start({
    async readSettings(key) {
      return GM_getValue(key, null);
    },
    async writeSettings(key, settings) {
      GM_setValue(key, settings);
    },
    createSidebarStyle() {
      return stylesheet(sidebarCss);
    },
  });
}

startUserscript();
