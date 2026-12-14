# 开发文档

## 范围与模块

目标为 V1.0 播放页侧栏增强。内容脚本只在 `/list/watchlater` 和旧播放入口 `/medialist/play/watchlater` 启动。Chrome 使用 HTTPS 站点精确主机匹配，代码另校验完整路径。

| 模块 | 职责 |
| --- | --- |
| `src/data.js` | 用站点现有登录会话做只读请求，归一化列表，判断分页是否完整 |
| `src/model.js` | 校验设置、按 UID 分组、组合过滤、稳定排序及统计 |
| `src/controller.js` | 生命周期、账号识别、缓存于内存的列表、设置、同步和队列决策 |
| `src/sidebar.js`、`src/sidebar.css` | Shadow DOM 内的侧栏，按批渲染结果和原生列表入口 |
| `src/page-bridge.js` | 页面主世界内识别原生侧栏和绑定交接方法 |
| `src/action.js` | 根据受支持播放页的范围消息更新当前标签页的工具栏按钮状态 |
| `src/queue.js` | 单个标签页随机顺序和耗尽状态 |
| `src/content.js`、`src/userscript.js` | 分别提供 Chrome 和 Tampermonkey 的入口、设置读写与侧栏样式 |

## 侧栏外观

`src/theme.js` 校验两组十六进制颜色，通过 sRGB 相对亮度为普通、悬停和当前播放三种背景计算可读前景。基于 [WCAG 对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum)。只给 Shadow DOM 内的面板设置颜色变量和 color-scheme。浏览器主题使用 matchMedia 事件，不轮询。选色时预览，确认后写入现有账号设置，不重建播放队列。切换账号或卸载时按现有生命周期更新。

## 油猴版

仓库仅跟踪 `dist` 中的 `bilibili-watchlater-organizer.user.js`，为 README 提供直接安装链接。改动源码或版本后重新构建并一同提交。ZIP、浏览器配置、测试预览和本地说明不进入 Git。

RC15 使用一次性任务从 `v1.0.0-rc.15` 构建，核对完整提交号和脚本后生成 Release。[发布记录](https://github.com/LyliAn-C/bilibili-watchlater/actions/runs/49243079896) 对应触发标签 `publish-rc15`。发布后已从主分支移除任务，后续版本不会自动发布。

运行 `node scripts/build-userscript.js` 生成 `dist/bilibili-watchlater-organizer.user.js`。版本和匹配规则取自 manifest。打包器检查具名导入和脚本语法，将共用模块、页面桥接和两份 CSS 放入一个闭包，无需远程依赖。扩展的打包清单不含油猴入口。

脚本只在主文档执行，校验域名和完整路径。使用 [Tampermonkey 的 raw 模式](https://www.tampermonkey.net/documentation.php?locale=en&q=sandbox) 连接原生 Vue 播单，脚本管理器或站点策略限制主页面访问时可能无法接管队列。启动前先探测已有桥接，Chrome 新入口也检查脚本标记。旧版本加载顺序不可控，建议只启用一个版本。

仅声明 `GM_getValue`、`GM_setValue`，用 `settings:v1:<uid>` 将筛选条件、显示及播放偏好保存在脚本管理器中。与 Chrome 扩展的存储独立。沿用普通网页请求和原生删除入口，无跨域特权或脚本后台服务。管理入口由 Tampermonkey 提供。

## T01 数据来源

公开播放页脚本中的原生 Watch Later 适配使用 `GET /x/v2/medialist/toview/web`。页模式使用 `use_pn=true`、`pn` 和 `ps=20`，返回 `data.count`、`data.has_more`、`data.list`。可见原生字段包括 `bvid`、`arc_info`、`bangumi_info`、`arc_info.pages` 和分 P 时长。匿名请求实测返回 `-101`，且允许 `https://www.bilibili.com` 使用包含浏览器会话的 CORS 请求。该观察来自 2026-12-04 的响应。 [B 站播放页脚本](https://s1.hdslb.com/bfs/static/jinkela/playlist/playlist.3964f9530ace6a294ff0ebc2a9344bd416b55996.js)

从第 1 页到终页读取，之后每批最多并发 3 页、批间隔 120 ms，始终按页序处理响应。以 BV、番剧分集或 AV 身份去重，有原生索引时也验证其不重复。终页信号、稳定总数、唯一条目数须一致。请求错误、变更和超过 100 页时保留不完整状态。原生网页脚本使用 20 条一页。匿名用 20、50、100 测得均返回 `-101`，登录后的页大小上限未知。

分页条目的卡片和排序字段齐全时，只使用原生分页接口。具有有效 BV 的条目缺字段时触发一次 `/x/v2/history/toview/web` 补充请求。补充响应只保留待补 BV 的已用字段，分页清单决定成员，已有字段优先。发布时间、加入时间、UID 和稿件时长缺失时保留空值。正时长可从全部已知分 P 时长求和。账号识别只读 B 站页面已经加载的 `userInfo.isLogin` 与 `userInfo.mid`，装载前后校验账号一致。 [公开的 Watch Later 读取实现](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/bilibili.py#L1567)

同页明确收到单条删除成功时，先按 BV 或 AV 唯一匹配，从内存列表、统计和队列中移除。原生列表更新不明、添加、返回前台及定时检查由首屏探测确认。首屏无变化时保留当前状态，静默完成。发现变化、手动刷新或快照满 10 分钟时重新全量读取。纯 DOM 无法证明加载到了未渲染分页。

## 单条移除

增强卡片的可信鼠标或键盘点击打开侧栏内的确认框，列出标题、BV 号、影响数量和可恢复性。确认后调用站点实际 `ActionListItem` 实例的 `itemDelete`。原生请求栈处理会话和错误反馈。扩展的数据模块仍是只读 GET，页面桥接仅接受侧栏确认按钮的可信点击。原生随机播单、原生筛选或缺少可验证身份时，显示对应的不可用提示。

删除以站点确认的单条 BV 和 AV 为依据，已辨识的卡片在全量分页尚不一致时仍可删除。使用未挂载的原生行组件调用已确认的删除，避免已挂载行在成功后自动进入原生队列。成功通知更新两处列表和计数，临时实例随后销毁。失败或取消时保留卡片。

二次确认默认开启，按账号保存。关闭时，只有可删除的卡片会标记原生目标，通过可信点击进入同一原生删除流程。桥接仍校验账号、稿件标识和原生状态。

删除确认成功时，桥接根据原生播放器的当前 BV 判断是否需要续播。删除其它视频只更新列表。删除当前视频时，控制器根据删除前的筛选顺序选后一条可播稿件。若仅前面还有稿件，则从筛选结果的第一条继续。如果筛选结果无可播稿件，清空 UP 主、标题和时长条件，并按当前排序播放全量中的第一条可播稿件。独立从原生侧栏删除仍使用站点的续播规则。合成和真实测试的边界见 [测试记录](TESTING.md)。

## T07 播放交接

公开站点脚本中，`nano.EventType.Player_Ended` 和 `Player_Handoff_Signal` 可共用 `PLAYER_HANDOFF`。`ActionList.handlePlayerHandoff` 先调用 `getPrevAndNextVideo`，再用 `switchVideo` 执行切换。扩展在 Vue 2 的原生 `ActionList` 确认存在后，仅在需要增强队列时在该方法中提供所选稿件。播放中的原生 P 页面切换和带 `skip` 的原生删除流程走原路径。重置或关闭时恢复原方法。 [B 站播放页脚本](https://s1.hdslb.com/bfs/static/jinkela/playlist/playlist.3964f9530ace6a294ff0ebc2a9344bd416b55996.js)

| 情况 | 行为 |
| --- | --- |
| 当前结果有下一条 | 已在原生窗口中时直接复用原生切换数据。原生顺序模式下用目标 BV、AV 和类型作游标，让原生 `loadResourceList` 加载目标窗口，再执行同页切换。游标请求失败时恢复旧窗口。原生适配不可用时经播放 URL 导航 |
| 当前稿件不符合筛选 | 继续当前播放，下一次向前交接进入结果 |
| 顺序播放到末尾或零结果 | 返回空目标，使用原生的到头反馈 |
| 随机模式 | 当前结果的可尝试播放稿件按标签页随机序列访问，轮次耗尽后停止 |
| 多 P | 当前稿件内沿用原生分 P 切换，跨稿件以首 P 为起点 |
| 接口不完整、原生结构不识别、原生带筛选或总数冲突 | 降级到原生队列，完整读取前不开启增强交接 |

当前结果中的有效性结合 B 站稿件状态、标识和付费标记判断。播放器仍按 B 站权限、网络和自动连播设置执行。原生列表保留删除、更多、原生模式控件。原生处理中已经发出的请求和播放动作由站点负责。

## 权限和本地数据

- MV3 权限仅声明 `storage`，用于账号 UID 键下的筛选与设置。技术上使用对应站点的静态内容脚本访问范围。
- 工具栏按钮默认禁用，后台只响应受支持站点主文档发出的范围消息。同页离开播放路由时主动禁用，跨文档导航由 Chrome 清除标签页的按钮状态。 [Chrome 工具栏按钮文档](https://developer.chrome.com/docs/extensions/reference/api/action#enabled_state)
- 数据适配发出的请求为指定 API 的 HTTPS GET。浏览器管理现有会话，代码不接触凭据。封面限制为 B 站 CDN。扩展没有服务端或遥测。
- 主世界桥接通过文档事件传递有限状态和已验证的播放标识，没有账号写操作和通用请求代理。站点版本更新会触发结构识别降级。
- 列表与视频统计只存于当前页面内存。随机跨页面保留在标签页内的种子、校验值和数值游标，不保存 BV 列表。账号设置由 Chrome 扩展本地存储隔离，卸载扩展由 Chrome 清理其存储。
- B 站用户协议限制未经书面许可的自动程序获取平台数据。已核对公开条款，候选代码和合成测试未验证发布授权。 [哔哩哔哩弹幕网用户使用协议](https://www.bilibili.com/blackboard/protocal/licence.html)
