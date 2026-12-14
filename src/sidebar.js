import { colorDefaults, paletteFor } from './theme.js';
import { cardSettingKeys, groupUploaders, summarize } from './model.js';

const batchSize = 40;
const viewportBottomGap = 28;
const preferredPanelMinimum = 360;
const when = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });

function duration(seconds) {
  if (seconds === null) return '时长未知';
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}

function totalText(videos) {
  const { count, seconds, missing } = summarize(videos);
  return `${count} 条 · ${duration(seconds)}${missing ? `（${missing} 条时长未知）` : ''}`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function videoUrl(video) {
  const url = new URL('https://www.bilibili.com/list/watchlater');
  url.searchParams.set('oid', video.aid);
  url.searchParams.set('bvid', video.bvid);
  return url.href;
}

function setDeleteTarget(button, video, account) {
  button.dataset.aid = video.aid;
  button.dataset.account = account;
  if (video.nativeIndex !== null) button.dataset.index = String(video.nativeIndex);
  else delete button.dataset.index;
}

function card(video, view, actions) {
  const { current, settings, canDelete } = view;
  const row = element('li', 'result');
  if (video.playable) row.classList.add('playable');
  if (video.bvid && video.bvid === current) row.setAttribute('aria-current', 'true');
  if (video.coverUrl) {
    const cover = element('img', 'cover');
    cover.src = video.coverUrl;
    cover.alt = '';
    cover.loading = 'lazy';
    cover.referrerPolicy = 'no-referrer';
    cover.addEventListener('error', () => cover.remove(), { once: true });
    row.append(cover);
  }
  const info = element('div', 'result-info');
  const title = element(video.playable ? 'a' : 'span', 'result-title', video.title);
  if (video.playable) {
    title.href = videoUrl(video);
    title.addEventListener('click', (event) => {
      if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (actions.play(video)) event.preventDefault();
    });
  }
  const byline = element('div', 'meta');
  const canLink = settings.uploaderLink && video.uploaderUid;
  const uploader = element(canLink ? 'a' : 'span', canLink ? 'card-action' : '',
    video.uploaderName || 'UP 主未知');
  if (canLink) {
    uploader.href = `https://space.bilibili.com/${video.uploaderUid}`;
    uploader.target = '_blank';
    uploader.rel = 'noopener noreferrer';
  }
  byline.append(uploader);
  const meta = [duration(video.durationSec)];
  if (video.bvid && video.bvid === current) meta.push('正在播放');
  else if (!video.playable) meta.push('请在原生列表查看');
  byline.append(' · ' + meta.join(' · '));
  info.append(title, byline);
  const details = element('div', 'meta details');
  if (video.bvid && settings.copyBvid) {
    const copy = element('button', 'card-action copy-bvid', settings.showBvid ? video.bvid : '复制 BV 号');
    copy.type = 'button';
    copy.setAttribute('aria-label', settings.showBvid ? `复制 ${video.bvid}` : '复制 BV 号');
    copy.title = '复制 BV 号';
    copy.addEventListener('click', () => actions.copy(video.bvid));
    details.append(copy);
  } else if (video.bvid && settings.showBvid) {
    details.append(video.bvid);
  }
  const metadata = [settings.showUploaderUid && video.uploaderUid && `UID ${video.uploaderUid}`,
    settings.showPublishedDate && video.publishedAt && `发布 ${when.format(video.publishedAt * 1000)}`,
    settings.showAddedDate && video.addedAt && `加入 ${when.format(video.addedAt * 1000)}`].filter(Boolean);
  if (metadata.length) details.append((details.hasChildNodes() ? ' · ' : '') + metadata.join(' · '));
  if (details.hasChildNodes()) info.append(details);
  row.append(info);
  if (video.bvid && video.aid) {
    const remove = element('button', 'card-action remove-video', '删除');
    remove.type = 'button';
    remove.setAttribute('aria-disabled', String(!canDelete));
    remove.dataset.bwloDelete = video.bvid;
    if (canDelete && !settings.confirmDelete) setDeleteTarget(remove, video, view.account);
    remove.setAttribute('aria-label', `从稍后再看删除 ${video.title}`);
    remove.title = canDelete ? '从稍后再看删除' : '当前原生模式或列表状态暂不可删除';
    remove.addEventListener('click', (event) => {
      if (event.isTrusted && !event.defaultPrevented) actions.remove(video);
    });
    row.append(remove);
  }
  return row;
}

export class Sidebar {
  constructor(container, actions, style) {
    this.actions = { ...actions, remove: (video) => this.confirmDelete(video) };
    this.container = container;
    this.host = element('div', 'bwlo-sidebar');
    this.root = this.host.attachShadow({ mode: 'open' });
    const section = element('section');
    section.setAttribute('aria-label', '稍后再看增强');
    section.innerHTML = `
      <header>
        <strong>筛选与队列</strong>
        <button type="button" class="jump-current" disabled>当前播放</button>
        <button type="button" data-action="refresh">刷新</button>
        <button type="button" data-action="toggle">关闭增强</button>
      </header>
      <div class="status" role="status"></div>
      <div class="quick-notice" role="status" hidden></div>
      <div class="controls" hidden>
        <div class="filters">
          <details class="uploaders">
            <summary>全部 UP 主</summary>
            <div class="uploader-tools">
              <input type="search" class="uploader-query" placeholder="搜索 UP 主或 UID" aria-label="搜索 UP 主或 UID" maxlength="100">
              <select data-key="uploaderSort" aria-label="UP 主排序">
                <option value="count">按数量</option><option value="name">按名称</option>
              </select>
              <button type="button" data-action="clear-uploaders">清空</button>
            </div>
            <div class="uploader-list" role="group" aria-label="筛选 UP 主"></div>
          </details>
          <input type="search" data-key="title" placeholder="仅搜索视频标题" aria-label="搜索视频标题" maxlength="200">
          <details class="more-settings">
            <summary>更多设置</summary>
            <div class="settings-content">
              <div class="row">
                <select data-key="sort" aria-label="稿件排序">
                  <option value="addedAt">加入时间</option><option value="publishedAt">发布时间</option><option value="durationSec">时长</option>
                </select>
                <select data-key="direction" aria-label="稿件排序方向">
                  <option value="desc">降序</option><option value="asc">升序</option>
                </select>
                <select data-key="duration" aria-label="时长区间">
                  <option value="all">全部时长</option><option value="short">少于 10 分钟</option>
                  <option value="medium">10–30 分钟</option><option value="long">30–60 分钟</option><option value="extra">60 分钟及以上</option>
                </select>
              </div>
              <div class="row">
                <select data-key="mode" aria-label="增强播放模式">
                  <option value="sequence">顺序播放</option><option value="random">随机播放</option>
                </select>
                <button type="button" data-action="reset">重置条件</button>
                <button type="button" data-action="native" aria-expanded="false">开启原生列表</button>
              </div>
              <div class="row card-options">
                <label><input type="checkbox" data-key="uploaderLink"> 点击 UP 主打开主页</label>
                <label><input type="checkbox" data-key="copyBvid"> 启用 BV 号复制</label>
                <label><input type="checkbox" data-key="showUploaderUid"> 显示 UID</label>
                <label><input type="checkbox" data-key="showBvid"> 显示 BV 号</label>
                <label><input type="checkbox" data-key="showAddedDate"> 显示加入日期</label>
                <label><input type="checkbox" data-key="showPublishedDate"> 显示发布日期</label>
                <label title="关闭后，点删除会立即将该视频移出稍后再看。"><input type="checkbox" data-key="confirmDelete"> 删除前二次确认</label>
              </div>
              <div class="appearance">
                <div class="row">
                  <strong>外观</strong>
                  <select class="theme-mode" aria-label="侧栏主题">
                    <option value="auto">跟随浏览器</option>
                    <option value="light">浅色</option>
                    <option value="dark">深色</option>
                  </select>
                  <button type="button" class="reset-colors">恢复配色</button>
                </div>
                <div class="row swatches">
                  <label><input type="color" data-color="background">背景</label>
                  <label><input type="color" data-color="text">文字</label>
                  <label><input type="color" data-color="accent">强调色</label>
                </div>
                <small class="theme-hint"></small>
              </div>
            </div>
          </details>
        </div>
        <div class="totals" aria-live="polite"></div>
        <div class="results-viewport" role="region" aria-label="筛选结果" tabindex="0">
          <div class="empty" hidden>没有匹配的视频。<button type="button" data-action="reset">清除条件</button></div>
          <ol class="results"></ol>
          <div class="result-sentinel" aria-hidden="true" hidden></div>
        </div>
      </div>
      <dialog aria-labelledby="bwlo-remove-title">
        <strong id="bwlo-remove-title">从稍后再看删除 1 条视频？</strong>
        <p class="remove-summary"></p>
        <p class="remove-effect"></p>
        <div class="row">
          <button type="button" class="cancel-delete" autofocus>取消</button>
          <button type="button" class="confirm-delete">确认删除</button>
        </div>
      </dialog>`;
    this.root.append(style, section);
    this.$ = (selector) => this.root.querySelector(selector);
    this.$('.jump-current').addEventListener('click', () => this.jumpToCurrent());
    const dialog = this.$('dialog');
    dialog.addEventListener('close', () => {
      if (!dialog.open) this.$('.confirm-delete').removeAttribute('data-account');
    });
    this.$('.cancel-delete').addEventListener('click', () => dialog.close());
    this.$('.confirm-delete').addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      dialog.close();
      if (!event.defaultPrevented) actions.removeUnavailable();
    });
    this.limit = batchSize;
    this.resultObserver = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || !this.view || this.limit >= this.view.filtered.length) return;
      const start = this.limit;
      this.limit += batchSize;
      this.renderRows(start);
    }, { root: this.$('.results-viewport'), rootMargin: '0px 0px 140px 0px' });
    this.$('.uploader-query').addEventListener('input', () => this.renderUploaders());
    this.root.querySelectorAll('[data-key]').forEach((field) => {
      field.addEventListener(field.type === 'search' ? 'input' : 'change', () => {
        actions.update(field.dataset.key, field.type === 'checkbox' ? field.checked : field.value);
      });
    });
    this.$('.uploader-list').addEventListener('change', ({ target }) => {
      if (target instanceof HTMLInputElement) actions.uploader(target.value, target.checked);
    });
    this.root.querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', () => actions[button.dataset.action]());
    });
    container.querySelector(':scope > .action-list-header').after(this.host);
    this.layoutEvents = new AbortController();
    this.bindAppearance(this.layoutEvents.signal);
    const scheduleFit = () => {
      if (this.fitFrame) return;
      this.fitFrame = requestAnimationFrame(() => {
        this.fitFrame = null;
        this.fitViewport();
      });
    };
    const options = { passive: true, signal: this.layoutEvents.signal };
    window.addEventListener('resize', scheduleFit, options);
    window.visualViewport?.addEventListener('resize', scheduleFit, options);
    this.layoutObserver = new ResizeObserver(scheduleFit);
    this.layoutObserver.observe(container.parentElement ?? container);
    this.layoutObserver.observe(container);
    this.fitViewport();
  }

  applyAppearance(appearance, preview = false) {
    const scheme = appearance.mode === 'auto' ? (this.darkMedia.matches ? 'dark' : 'light') : appearance.mode;
    const colors = appearance[scheme];
    const palette = paletteFor(scheme, colors);
    const section = this.$('section');
    section.style.colorScheme = scheme;
    for (const [name, value] of Object.entries(palette)) section.style.setProperty('--' + name, value);
    if (!preview) {
      this.$('.theme-mode').value = appearance.mode;
      for (const field of this.root.querySelectorAll('[data-color]')) field.value = colors[field.dataset.color];
    }
    const adjusted = Object.keys(colors).some((key) => colors[key] !== palette[key]);
    this.$('.theme-hint').textContent = (scheme === 'dark' ? '深色' : '浅色') +
      (adjusted ? ' · 已自动调整显示对比度' : ' · 浅色和深色分别保存配色');
    this.scheme = scheme;
  }

  bindAppearance(signal) {
    this.darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
    this.darkMedia.addEventListener('change', () => {
      if (this.view?.settings.appearance.mode === 'auto') this.applyAppearance(this.view.settings.appearance);
    }, { signal });
    const update = (value) => this.actions.update('appearance', value);
    this.$('.theme-mode').addEventListener('change', ({ target }) =>
      update({ ...this.view.settings.appearance, mode: target.value }));
    this.$('.reset-colors').addEventListener('click', () =>
      update({ ...this.view.settings.appearance, [this.scheme]: colorDefaults[this.scheme] }));
    for (const field of this.root.querySelectorAll('[data-color]')) {
      const selection = () => {
        const appearance = this.view.settings.appearance;
        return { ...appearance, [this.scheme]: { ...appearance[this.scheme], [field.dataset.color]: field.value } };
      };
      field.addEventListener('input', () => this.applyAppearance(selection(), true));
      field.addEventListener('change', () => update(selection()));
    }
  }

  fitViewport() {
    const section = this.$('section');
    const viewport = window.visualViewport;
    const viewportHeight = viewport?.height ?? document.documentElement.clientHeight;
    const bounds = section.getBoundingClientRect();
    if (!bounds.width || !viewportHeight) return;
    const available = Math.max(0, viewportHeight - viewportBottomGap);
    const minimum = Math.min(preferredPanelMinimum, available * 0.6);
    const documentTop = Math.max(0, bounds.top + window.scrollY);
    // Keep the last usable page position across external layout shifts.
    const visibleTop = Math.max(0, bounds.top - (viewport?.offsetTop ?? 0));
    const panelTop = available - documentTop >= minimum ? documentTop : this.panelTop ?? visibleTop;
    this.panelTop = panelTop;
    const height = Math.floor(Math.max(minimum, available - panelTop));
    const value = `${height}px`;
    if (section.style.getPropertyValue('--panel-height') !== value) {
      section.style.setProperty('--panel-height', value);
    }
  }

  renderUploaders() {
    const { videos, settings } = this.view;
    const groups = groupUploaders(videos, settings.uploaderSort, this.$('.uploader-query').value);
    const selected = new Set(settings.uploaderIds);
    const focus = this.root.activeElement?.value;
    const list = this.$('.uploader-list');
    const scroll = list.scrollTop;
    const fragment = document.createDocumentFragment();
    let restoreFocus;
    for (const { uid, name, count } of groups) {
      const label = element('label', 'uploader');
      const box = element('input');
      box.type = 'checkbox';
      box.value = uid;
      box.checked = selected.has(uid);
      if (focus === uid) restoreFocus = box;
      const display = element('span', '', name || 'UP 主未知');
      label.append(box, display, element('small', '', `${count} 条 · UID ${uid}`));
      fragment.append(label);
    }
    if (!groups.length) fragment.append(element('div', 'meta', '未找到有 UID 的 UP 主'));
    list.replaceChildren(fragment);
    list.scrollTop = scroll;
    restoreFocus?.focus({ preventScroll: true });
    this.$('summary').textContent = selected.size ? `已选 ${selected.size} 位 UP 主` : '全部 UP 主';
  }

  renderRows(start = 0) {
    const results = this.$('.results');
    const { filtered } = this.view;
    const fragment = document.createDocumentFragment();
    for (const video of filtered.slice(start, this.limit)) fragment.append(card(video, this.view, this.actions));
    if (start) results.append(fragment);
    else results.replaceChildren(fragment);
    const sentinel = this.$('.result-sentinel');
    this.resultObserver.unobserve(sentinel);
    sentinel.hidden = this.limit >= filtered.length;
    if (!sentinel.hidden) this.resultObserver.observe(sentinel);
  }

  confirmDelete(video) {
    if (!this.view.canDelete || !this.view.settings.confirmDelete) return this.actions.removeUnavailable();
    const dialog = this.$('dialog');
    if (dialog.open) return;
    const button = this.$('.confirm-delete');
    button.dataset.bwloConfirmDelete = video.bvid;
    setDeleteTarget(button, video, this.view.account);
    this.$('.remove-summary').textContent = `${video.title}（${video.bvid}）`;
    this.$('.remove-effect').textContent = '只有删除正在播放的视频才会切换。重新添加时，原加入时间和位置可能改变。';
    dialog.showModal();
  }

  jumpToCurrent() {
    const { filtered, current } = this.view;
    const index = filtered.findIndex((video) => video.bvid === current);
    if (index < 0) return this.toast('当前视频不在筛选结果中');
    if (index >= this.limit) {
      const start = this.limit;
      this.limit = Math.ceil((index + 1) / batchSize) * batchSize;
      this.renderRows(start);
    }
    const viewport = this.$('.results-viewport');
    const row = this.$('.results').children[index];
    viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  }

  toast(message) {
    const notice = this.$('.quick-notice');
    clearTimeout(this.noticeTimer);
    notice.textContent = message;
    notice.hidden = false;
    this.noticeTimer = setTimeout(() => { notice.hidden = true; }, message.length <= 12 ? 1500 : 2800);
  }

  update(view) {
    const previous = this.view;
    this.view = view;
    if (previous?.account !== view.account && this.$('dialog').open) this.$('dialog').close();
    const { settings, snapshot, status, nativeVisible, countsAgree } = view;
    const section = this.$('section');
    if (previous?.settings.appearance !== settings.appearance) this.applyAppearance(settings.appearance);
    section.classList.toggle('disabled', !settings.enabled);
    this.$('.status').textContent = status;
    this.$('[data-action="toggle"]').textContent = settings.enabled ? '关闭增强' : '开启增强';
    this.$('[data-action="refresh"]').disabled = !settings.enabled || view.loading;
    this.$('.jump-current').disabled = !settings.enabled || !snapshot || !view.current;
    this.$('.controls').hidden = !settings.enabled || !snapshot;
    this.host.classList.toggle('bwlo-hide-native', Boolean(snapshot && settings.enabled && !nativeVisible));
    if (!settings.enabled || !snapshot) return;
    this.root.querySelectorAll('[data-key]').forEach((field) => {
      const value = settings[field.dataset.key];
      if (field.type === 'checkbox') field.checked = value;
      else if (field.value !== value) field.value = value;
    });
    const nativeToggle = this.$('[data-action="native"]');
    nativeToggle.textContent = nativeVisible ? '关闭原生列表' : '开启原生列表';
    nativeToggle.setAttribute('aria-expanded', String(nativeVisible));
    if (previous?.videos !== view.videos || previous.settings.uploaderIds !== settings.uploaderIds ||
        previous.settings.uploaderSort !== settings.uploaderSort) this.renderUploaders();
    if (previous?.snapshot !== snapshot || previous.filtered !== view.filtered || previous.countsAgree !== countsAgree) {
      const unknownUploader = view.videos.filter((video) => !video.uploaderUid).length;
      const uploaderNote = unknownUploader ? ` · ${unknownUploader} 条无 UP 主 UID` : '';
      const scope = snapshot.complete && countsAgree ? '全量' : '已加载';
      this.$('.totals').textContent = `${scope} ${totalText(view.videos)}｜结果 ${totalText(view.filtered)}${uploaderNote}`;
    }
    this.$('.empty').hidden = view.filtered.length !== 0;
    if (previous?.filtered !== view.filtered) {
      const results = this.$('.results-viewport');
      const preserve = previous?.snapshot !== snapshot;
      if (!preserve) this.limit = batchSize;
      const scroll = preserve ? results.scrollTop : 0;
      this.renderRows();
      results.scrollTop = scroll;
    } else if (previous?.current !== view.current || previous.canDelete !== view.canDelete ||
        cardSettingKeys.some((key) => previous.settings[key] !== settings[key])) {
      this.renderRows();
    }
  }

  destroy() {
    clearTimeout(this.noticeTimer);
    cancelAnimationFrame(this.fitFrame);
    this.layoutObserver.disconnect();
    this.layoutEvents.abort();
    this.resultObserver.disconnect();
    this.host.remove();
  }
}
