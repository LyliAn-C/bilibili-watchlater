# Bilibili 稍后再看增强插件

给 B 站「稍后再看」的播放侧栏加上搜索、筛选和排序。想先看某个 UP 主，或者挑几个短视频，可以直接在播放页里选，让符合条件的视频接着播。

| 你的浏览器 | 安装方式 |
| --- | --- |
| Firefox 或已装油猴的 Chrome | [从 Greasy Fork 安装](https://greasyfork.org/zh-CN/scripts/610814-bilibili-%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B%E5%A2%9E%E5%BC%BA) · [GitHub 备用下载](https://raw.githubusercontent.com/LyliAn-C/bilibili-watchlater/main/dist/bilibili-watchlater-organizer.user.js) |
| Chrome 116 及以上 | [下载 Chrome 扩展 ZIP](https://github.com/LyliAn-C/bilibili-watchlater/releases/download/v1.0.0-rc.16/bilibili-watchlater-organizer-1.0.0-rc.16.zip) |

**两个版本选一个就好。** 切换前先停用旧版再刷新页面。两边的筛选条件和卡片设置各自保存。[RC16 更新说明](docs/releases/rc16.md) · [反馈问题](https://github.com/LyliAn-C/bilibili-watchlater/issues)

## 安装后从哪里进入？

登录 B 站，鼠标悬停在右上角的**收藏**，选中左侧第二行**稍后再看**，点击同一菜单右下角的**播放全部**。在播放页右侧找到**筛选与队列**。

![登录 B 站，悬停收藏，选中默认收藏夹下方的稍后再看，点右下角播放全部](docs/images/quick-start.png)

## 油猴脚本（Firefox / Chrome）

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)。如果已经装了这个项目的 Chrome 扩展，先把它停用。
2. 打开 [Greasy Fork 上的「Bilibili 稍后再看增强」](https://greasyfork.org/zh-CN/scripts/610814-bilibili-%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B%E5%A2%9E%E5%BC%BA)，点击**安装此脚本**，在油猴页面确认安装。
3. 如果 Greasy Fork 打不开，可以用上面的 **GitHub 备用下载**。如果浏览器只显示代码或下载了 `.user.js`，复制代码全文，点油猴图标 → **添加新脚本**，全选替换编辑器的默认内容，按 Ctrl+S 保存。手动更新时直接覆盖原脚本。
4. 登录 B 站，进入「稍后再看」，清除 B 站的列表筛选，点**播放全部**。已经开着播放页就刷新一下，右侧会出现**筛选与队列**。

Chrome 138 及以上如果提示脚本没有运行权限，右键油猴图标，点**管理扩展程序**，打开**允许用户脚本**。[查看油猴官方图解](https://www.tampermonkey.net/faq.php?locale=zh&q=Q209)

脚本只在稍后再看播放页运行。启停和管理脚本用油猴图标，页面里也能点**关闭增强**。首次使用默认开启删除确认。

## Chrome 扩展

1. 下载上面的 ZIP 并解压。在 [Releases](https://github.com/LyliAn-C/bilibili-watchlater/releases) 里请选 `bilibili-watchlater-organizer-版本号.zip`。两个 `Source code` 压缩包是源码。
2. 在 Chrome 116 或更新版本的地址栏输入 `chrome://extensions`，打开右上角的**开发者模式**。
3. 点击**加载已解压的扩展程序**，选择里面能直接看到 `manifest.json` 的文件夹。
4. 在 B 站登录，打开「稍后再看」，清除 B 站自己的列表筛选后点**播放全部**。如果早就开着播放页，刷新一下。右侧「稍后再看」下面会出现**筛选与队列**。

更新时，把新版文件覆盖到 Chrome 原来加载的目录，再点扩展卡片上的**重新加载**并刷新播放页。沿用原目录可以保留已有设置。

## 在播放页怎么用

- 展开**全部 UP 主**可以多选，也可以按名称或 UID 搜索。下面的搜索框只搜视频标题。
- **更多设置**里可以按时长筛选、切换排序或随机播放，也能自定义卡片信息、打开 B 站原生列表。
- **更多设置 → 外观**默认跟随浏览器，也可以固定浅色或深色。点色块调整背景、文字和强调色。两套配色分别保存，显示时会自动调整对比度。「恢复配色」只还原当前主题，不会清掉筛选条件。
- 点卡片切换视频。点**当前播放**可以在筛选结果中找到正在播的那条。点 UP 主名可以打开主页，点 BV 号可以复制，这两项都能单独关闭。
- 卡片上的**删除**会把视频移出 B 站稍后再看，默认会再确认一次。可以在**更多设置**里关闭确认。只有删到正在播的那条时才会自动切换。
- 想恢复原来的播放顺序，点**重置条件**。想回到原来的侧栏，点**关闭增强**。

筛选和排序只影响播放页里的增强队列。两个版本都用已有的 B 站登录状态读取稍后再看，列表只放在页面内存里。筛选条件和偏好按账号保存在扩展或油猴中。代码不直接读取或保存登录凭证，也没有遥测或第三方数据上传。

当前版本是候选版。部分特殊稿件和跨设备同步仍待实测，详见 [测试记录](docs/TESTING.md)。

## English

Bilibili Watch Later Organizer adds filters, sorting and playback controls to the Watch Later sidebar. Choose either the Chrome extension or the Tampermonkey script. They keep separate preferences.

For Firefox or Chrome with Tampermonkey, disable the standalone extension, open [Greasy Fork](https://greasyfork.org/zh-CN/scripts/610814-bilibili-%E7%A8%8D%E5%90%8E%E5%86%8D%E7%9C%8B%E5%A2%9E%E5%BC%BA), click **Install this script** (安装此脚本), and confirm in Tampermonkey. Reload the Watch Later playback page. If Greasy Fork is unavailable, use the [GitHub download](https://raw.githubusercontent.com/LyliAn-C/bilibili-watchlater/main/dist/bilibili-watchlater-organizer.user.js). If you see plain text, copy it into a new Tampermonkey script and save.

Download the extension ZIP from [Releases](https://github.com/LyliAn-C/bilibili-watchlater/releases) and extract it. In Chrome 116+, open `chrome://extensions`, enable **Developer mode**, and select **Load unpacked**. Choose the folder containing `manifest.json`. On Bilibili, open Watch Later, clear the site's list filters, and choose **Play All**. Refresh the playback page if it's already open.

Hover over Favorites (收藏), select Watch Later (稍后再看) on the left, then click Play All (播放全部) at the bottom right of the same menu. Open **更多设置 → 外观** to follow the browser or choose light or dark mode. Each palette stores its own background, text and accent colors.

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
