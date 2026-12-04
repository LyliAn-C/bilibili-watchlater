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
| `src/queue.js` | 单个标签页随机顺序和耗尽状态 |

## T01 数据来源

公开播放页脚本中的原生 Watch Later 适配使用 `GET /x/v2/medialist/toview/web`。页模式使用 `use_pn=true`、`pn` 和 `ps=20`，返回 `data.count`、`data.has_more`、`data.list`。可见原生字段包括 `bvid`、`arc_info`、`bangumi_info`、`arc_info.pages` 和分 P 时长。匿名请求实测返回 `-101`，且允许 `https://www.bilibili.com` 使用包含浏览器会话的 CORS 请求。该观察来自 2026-12-04 的响应。 [B 站播放页脚本](https://s1.hdslb.com/bfs/static/jinkela/playlist/playlist.3964f9530ace6a294ff0ebc2a9344bd416b55996.js)

从第 1 页到终页读取，之后每批最多并发 3 页、批间隔 120 ms，始终按页序处理响应。以 BV、番剧分集或 AV 身份去重，有原生索引时也验证其不重复。终页信号、稳定总数、唯一条目数须一致。请求错误、变更和超过 100 页时保留不完整状态。原生网页脚本使用 20 条一页。匿名用 20、50、100 测得均返回 `-101`，登录后的页大小上限未知。

对 `/x/v2/history/toview/web` 的一次补充读取仅按 BV 合并可用元数据，分页清单决定成员。发布时间、加入时间、UID 和稿件时长缺失时保留空值。正时长可从全部已知分 P 时长求和。账号识别只读 B 站页面已经加载的 `userInfo.isLogin` 与 `userInfo.mid`，装载前后校验账号一致。 [公开的 Watch Later 读取实现](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/bilibili.py#L1567)

同页明确收到单条删除成功时，先按 BV 或 AV 唯一匹配，从内存列表、统计和队列中移除。原生列表更新不明、添加、返回前台及定时检查由首屏探测确认。首屏无变化时保留当前状态，静默完成。发现变化、手动刷新或快照满 10 分钟时重新全量读取。纯 DOM 无法证明加载到了未渲染分页。

## 单条移除

增强卡片的可信鼠标或键盘点击触发浏览器确认，列出标题、BV 号、影响数量和可恢复性。确认后调用站点自有 `ActionListItem.itemDelete`。原生请求栈处理登录状态、请求保护和错误提示。扩展的数据模块仍是只读 GET，页面桥接没有可由自定义 DOM 事件调用的删除入口。原生随机播单、原生筛选或缺少可验证身份时，禁用卡片删除。

成功后，原生窗口内复用 `handleAfterDelete`，窗口外利用确认前的原生位置更新当前窗口的位置和总数。增强侧栏通过原生成功通知即时收敛。失败或取消时保留卡片。合成和真实测试的边界见 [测试记录](TESTING.md)。

## T07 播放交接

公开站点脚本中，`nano.EventType.Player_Ended` 和 `Player_Handoff_Signal` 可共用 `PLAYER_HANDOFF`。`ActionList.handlePlayerHandoff` 先调用 `getPrevAndNextVideo`，再用 `switchVideo` 执行切换。扩展在 Vue 2 的原生 `ActionList` 确认存在后，仅在需要增强队列时在该方法中提供所选稿件。播放中的原生 P 页面切换和带 `skip` 的原生删除流程走原路径。重置或关闭时恢复原方法。 [B 站播放页脚本](https://s1.hdslb.com/bfs/static/jinkela/playlist/playlist.3964f9530ace6a294ff0ebc2a9344bd416b55996.js)

| 情况 | 行为 |
| --- | --- |
| 当前结果有下一条 | 已在原生窗口中时复用原生切换数据。窗口外通过原生 `/list/watchlater?oid=…&bvid=…` 入口导航 |
| 当前稿件不符合筛选 | 继续当前播放，下一次向前交接进入结果 |
| 顺序播放到末尾或零结果 | 返回空目标，使用原生的到头反馈 |
| 随机模式 | 当前结果的可尝试播放稿件按标签页随机序列访问，轮次耗尽后停止 |
| 多 P | 当前稿件内沿用原生分 P 切换，跨稿件以首 P 为起点 |
| 接口不完整、原生结构不识别、原生带筛选或总数冲突 | 降级到原生队列，完整读取前不开启增强交接 |

当前结果中的有效性结合 B 站稿件状态、标识和付费标记判断。播放器仍按 B 站权限、网络和自动连播设置执行。原生列表保留删除、更多、原生模式控件。原生处理中已经发出的请求和播放动作由站点负责。

## 权限和本地数据

- MV3 权限仅声明 `storage`，用于账号 UID 键下的筛选与设置。技术上使用对应站点的静态内容脚本访问范围。
- 数据适配发出的请求为指定 API 的 HTTPS GET。浏览器管理现有会话，代码不接触凭据。封面限制为 B 站 CDN。扩展没有服务端或遥测。
- 主世界桥接通过文档事件传递有限状态和已验证的播放标识，没有账号写操作和通用请求代理。站点版本更新会触发结构识别降级。
- 列表与视频统计只存于当前页面内存。随机跨页面保留在标签页内的种子、校验值和数值游标，不保存 BV 列表。账号设置由 Chrome 扩展本地存储隔离，卸载扩展由 Chrome 清理其存储。
- B 站用户协议限制未经书面许可的自动程序获取平台数据。已核对公开条款，候选代码和合成测试未验证发布授权。 [哔哩哔哩弹幕网用户使用协议](https://www.bilibili.com/blackboard/protocal/licence.html)
