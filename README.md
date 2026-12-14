# Bilibili 稍后再看增强插件

给 B 站「稍后再看」的播放侧栏加上搜索、筛选和排序。想先看某个 UP 主，或者挑几个短视频，可以直接在播放页里选，让符合条件的视频接着播。

有 Chrome 扩展和油猴脚本两个版本。选一个安装就好。两边的筛选条件和卡片设置各自保存。

## 油猴脚本（Firefox / Chrome）

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)。如果已经装了这个项目的 Chrome 扩展，先把它停用。
2. 用记事本打开 `bilibili-watchlater-organizer.user.js`，按 Ctrl+A、Ctrl+C 复制全文。本地构建的文件在 `dist` 里。
3. 点浏览器工具栏的 Tampermonkey 图标，选择**添加新脚本**。全选并替换编辑器里的默认内容，按 Ctrl+S 保存。更新时打开原脚本覆盖保存。
4. 登录 B 站，进入「稍后再看」，清除 B 站的列表筛选，点**播放全部**。已经开着播放页就刷新一下，右侧会出现**筛选与队列**。

Chrome 138 及以上如果提示脚本没有运行权限，右键油猴图标，点**管理扩展程序**，打开**允许用户脚本**。[查看油猴官方图解](https://www.tampermonkey.net/faq.php?locale=zh&q=Q209)

脚本只在稍后再看播放页运行。启停和管理脚本用油猴图标，页面里也能点**关闭增强**。首次使用默认开启删除确认。

## Chrome 扩展

1. 从 [Releases](https://github.com/LyliAn-C/bilibili-watchlater/releases) 下载 `bilibili-watchlater-organizer-版本号.zip` 并解压。若从本地构建，直接用 `dist` 里的 `unpacked-*` 目录。
2. 在 Chrome 116 或更新版本的地址栏输入 `chrome://extensions`，打开右上角的**开发者模式**。
3. 点击**加载已解压的扩展程序**，选择里面能直接看到 `manifest.json` 的文件夹。
4. 在 B 站登录，打开「稍后再看」，清除 B 站自己的列表筛选后点**播放全部**。如果早就开着播放页，刷新一下。右侧「稍后再看」下面会出现**筛选与队列**。

更新时，把新版文件覆盖到 Chrome 原来加载的目录，再点扩展卡片上的**重新加载**并刷新播放页。沿用原目录可以保留已有设置。

## 在播放页怎么用

- 展开**全部 UP 主**可以多选，也可以按名称或 UID 搜索。下面的搜索框只搜视频标题。
- **更多设置**里可以按时长筛选、切换排序或随机播放，也能自定义卡片信息、打开 B 站原生列表。
- 点卡片切换视频。点**当前播放**可以在筛选结果中找到正在播的那条。点 UP 主名可以打开主页，点 BV 号可以复制，这两项都能单独关闭。
- 卡片上的**删除**会把视频移出 B 站稍后再看，默认会再确认一次。可以在**更多设置**里关闭确认。只有删到正在播的那条时才会自动切换。
- 想恢复原来的播放顺序，点**重置条件**。想回到原来的侧栏，点**关闭增强**。

筛选和排序只影响播放页里的增强队列。扩展用 B 站已有的登录状态读取稍后再看，列表只放在内存里，设置按账号保存在本机。扩展不读取或保存登录凭证，也没有遥测或第三方数据上传。

当前版本是候选版。部分特殊稿件和跨设备同步仍待实测，详见 [测试记录](docs/TESTING.md)。

## English

Bilibili Watch Later Organizer adds filters, sorting and playback controls to the Watch Later sidebar. Choose either the Chrome extension or the Tampermonkey script. They keep separate preferences.

For Firefox or Chrome with Tampermonkey, create a new script, replace the entire template with the contents of `bilibili-watchlater-organizer.user.js`, save and reload the Watch Later playback page. Disable the standalone extension first.

Download the extension ZIP from [Releases](https://github.com/LyliAn-C/bilibili-watchlater/releases) and extract it. In Chrome 116+, open `chrome://extensions`, enable **Developer mode**, and select **Load unpacked**. Choose the folder containing `manifest.json`. On Bilibili, open Watch Later, clear the site's list filters, and choose **Play All**. Refresh the playback page if it's already open.

Use **更多设置** for sorting, playback and card options. **当前播放** scrolls to the playing video when it is in the results. **删除** removes an item from your Watch Later list and asks for confirmation by default. The extension keeps preferences on your device and holds the list in memory. It does not read credentials or send telemetry.

## 本地开发 · Local development

需要 Node.js 24 和 PowerShell 7。运行浏览器测试还需要 Chrome。无需安装 npm 依赖。

```powershell
node --test tests/model.test.js
node scripts/build-userscript.js
node scripts/test-chrome.js --userscript
pwsh -NoProfile -File scripts/build.ps1
node scripts/test-chrome.js
```

候选安装包和解压目录都在 `dist`。浏览器测试使用独立配置和模拟数据，如果 Chrome 装在其他位置，可以用 `BWLO_CHROME` 指定路径。详见 [开发文档](docs/DEVELOPMENT.md) 和 [版本记录](CHANGELOG.md)。
