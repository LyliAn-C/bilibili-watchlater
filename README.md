# Bilibili Watch Later Organizer

Bilibili 稍后再看增强插件 **1.0.0-rc.14**。在 B 站稍后再看播放页的原生侧栏中按 UP 主 UID、标题和时长筛选，可按加入时间、发布时间或时长排序，并将筛选结果用于增强顺序或随机播放。设置按 B 站账号保存在本机。

## 安装与使用

1. 在项目的 `dist` 中找到 `unpacked-1.0.0-rc.14`。也可以将候选 ZIP 解压到固定目录，确认该目录根部能看到 `manifest.json`。如果仍加载着旧版，请先停用或更换旧目录，避免两个版本同时生效。
2. 在 Chrome 116+ 地址栏打开 `chrome://extensions`，开启右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择第 1 步的目录。更新文件后，在扩展卡片上点击重新加载，再刷新 B 站页面。
4. 在 B 站正常登录，从稍后再看管理页选择无筛选的 **播放全部**。已打开的播放页需要刷新。侧栏标题下会出现 **筛选与队列**。
5. 展开 **全部 UP 主** 可搜索名称或 UID 并多选。另一个搜索框只搜索视频标题。排序、时长区间和播放模式在默认收起的**更多设置**内。
6. 增强列表就绪后默认隐藏原生列表。在**更多设置**中，点击**开启原生列表**或**关闭原生列表**来切换显示。**重置条件**将下一条交回原生队列，**关闭增强**恢复原生列表和播放。禁用或移除扩展后刷新已经打开的播放页。
7. 点击卡片正文、封面或空白处切换视频。**更多设置**可分别控制 UP 主主页、BV 号复制，以及卡片上的 UID、BV 号、加入日期和发布日期。两种编号和日期默认显示。BV 号隐藏且复制开启时，卡片显示**复制 BV 号**按钮。
8. 卡片的**删除**默认会弹出单条确认。在**更多设置**关闭**删除前二次确认**后，点**删除**即通过 B 站原生流程移除该视频，成功后更新两处列表。删除其它视频时继续当前播放。删除正在播放的视频时，按筛选顺序播放下一条可播视频，结果末尾回到该结果的第一条。当前筛选无可播视频时，清空视频筛选并播放全部列表的第一条可播视频。原生随机模式仍遵守 B 站删除限制。
9. 点**当前播放**可在增强列表内定位高亮的视频。如果当前视频被筛掉，侧栏会提示。滚动网页时，面板保持长度并随页面移动。展开设置时结果区使用剩余空间，滚动到结果列表底部会继续显示下一批。

顺序播放从当前稿件在结果中的位置继续。如果当前稿件不在结果里，下一次交接从第一条可播放结果开始。随机模式每轮最多访问各匹配稿件一次。空结果或队列末尾停止增强交接。多 P 的稿件内切换和播放器的自动连播开关继续由 B 站处理。

### 当前限制

- T01 的真实数量对账、T07 的真实自动和手动切换、付费或特殊稿件仍待账号验收。全量或原生交接条件不足时，界面会提示并保留原生播放。
- 字段以站点返回为准。分页接口缺少标题、UP 主、日期、时长或封面时，会尝试补充读取一次。缺 UID 的条目仍计入列表，缺时长的条目会标注。部分封面、付费稿件和番剧能否通过增强队列继续播放取决于原生授权和站点数据。
- 原生顺序播单可在同页按游标加载目标附近的窗口，增强列表和筛选予以保留。原生随机模式、带原生筛选的播单或结构不兼容时，窗口外稿件仍可能走整页导航，连续播放也受 Chrome 自动播放规则影响。
- 扩展从页面已有的原生登录状态识别账号。页面结构变化或账号切换后无法识别时，可刷新页面。其它设备的列表变化通常在返回播放页或定期检查时反映，也可手动刷新。
- 侧栏和工具栏按钮仅在支持的 B 站稍后再看播放页启用。Chrome 的扩展菜单和固定工具栏图标属于浏览器界面，在其它标签页也可能看见禁用的图标。取消固定可从工具栏移除图标，播放页侧栏照常可用。 [Chrome 扩展工具栏文档](https://developer.chrome.com/docs/extensions/reference/api/action#enabled_state)
- 这是本地候选版本。真实账号操作按平台允许的范围进行，发布前需核对授权及适用条款。 [哔哩哔哩弹幕网用户使用协议](https://www.bilibili.com/blackboard/protocal/licence.html)

验收步骤见 [测试记录](docs/TESTING.md)，实现细节见 [开发文档](docs/DEVELOPMENT.md)。

## English

Bilibili Watch Later Organizer extends the native Watch Later playlist sidebar in Chrome. It filters videos by uploader UID, title and duration, sorts by added date, publication date or duration, and uses the current result set for sequential or shuffled playback.

1. Extract the candidate ZIP or use `dist/unpacked-1.0.0-rc.14`. Disable any earlier installation first.
2. Open `chrome://extensions` in Chrome 116+, enable **Developer mode**, then choose **Load unpacked** and select the directory containing `manifest.json`.
3. Sign in to Bilibili through the site. Open **Watch Later → Play All** with the site's filters cleared, then refresh the playback tab.
4. Use the uploader and title filters below the native sidebar header. Open **更多设置** for sorting, playback, card actions, metadata visibility, and the original list toggle. Hiding the displayed BV identifier leaves a copy button when copying is enabled. The original list starts hidden after the organizer loads. Choose **关闭增强** to disable the organizer for this account.

Settings are local and scoped per Bilibili account. Video lists are held in memory. Real-account list counts, special videos and actual playback continuity still need acceptance testing. With the native sequence mode, an out-of-window switch can fetch a small window around the target and keep the organizer in the same document. Unsupported modes can still require page navigation.

Click the card to play, use the uploader name to open their profile, or click the BV identifier to copy it and show a brief confirmation. The last two actions have independent toggles under **更多设置**. The **删除** button uses Bilibili's native removal flow and asks for confirmation by default. Turn off **删除前二次确认** in **更多设置** to remove an item with one click. Playback continues if a different video is removed. If the current video is removed, the organizer advances to the next playable result, wraps to the first match, or clears the filters and starts at the first playable item in the full list when no matches remain.

Filters and results share a fixed-height panel sized to the browser viewport. Scroll the results to reveal additional batches, or choose **当前播放** to locate the highlighted video within the results.

The toolbar action is enabled only on supported Bilibili Watch Later playback pages. Chrome can still display the installed extension in its menu or pinned toolbar. [Chrome toolbar actions](https://developer.chrome.com/docs/extensions/reference/api/action#enabled_state)

## Local development

From the repository root, run these commands with Node.js 24 and PowerShell 7. No package installation is required.

```powershell
node --test tests/model.test.js
pwsh -NoProfile -File scripts/build.ps1
node scripts/test-chrome.js
```

Set `BWLO_CHROME` to an alternate path to Chrome if needed. The browser test uses an isolated, ignored profile under `tmp` with synthetic responses. The build writes an unpacked directory and a ZIP under `dist`.
