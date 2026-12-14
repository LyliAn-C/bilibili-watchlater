# Changelog

## 1.0.0-rc.16 — 2026-12-14

- 新增跟随浏览器、浅色、深色模式。分别设置背景、文字和强调色，自动调整显示对比度。
- 增加收藏菜单「稍后再看 → 播放全部」指引图。
- Add browser-aware themes, per-mode color preferences, contrast corrections and an illustrated Watch Later guide.

## 1.0.0-rc.15 — 2026-12-14

- 新增油猴版。Firefox 和 Chrome 用户可以安装同一个脚本，已有 Chrome 扩展用户可继续使用 ZIP。两个版本各自保存设置。
- 修复播放页加载较慢时，侧栏可能停在「等待读取列表」的问题。

### English

- Detect late playlist initialization even when the native sidebar markup stays unchanged.
- Add a standalone Tampermonkey build of the RC14 playback sidebar, including filters, playback handoff, native deletion and per-account preferences.
- Run the Chrome fixture suite against both builds and check for duplicate userscript injection.

## 1.0.0-rc.14 — 2026-12-05

- Keep the sidebar usable when external layout changes displace its normal page position.
- Add a per-account deletion confirmation setting that is on by default.
- Increase title size, strengthen the current-video highlight and add a button to locate the playing video.

## 1.0.0-rc.13 — 2026-12-04

- Request supplementary Watch Later metadata only when the paginated list leaves required display or sorting fields missing. Preserve the existing fallback for missing metadata.

## 1.0.0-rc.12 — 2026-12-04

- Disable the Chrome toolbar action by default and enable it per tab only on supported Bilibili Watch Later playback routes, using the existing permissions.

## 1.0.0-rc.11 — 2026-12-04

- Add independent saved controls for showing uploader UID and the BV identifier on cards. A generic copy button remains available when the BV identifier is hidden and copying is enabled.

## 1.0.0-rc.10 — 2026-12-04

- Keep the sidebar height stable when the page scrolls. Size it from its document position and viewport height in CSS pixels, including at 125% device scaling.

## 1.0.0-rc.9 — 2026-12-04

- Add separate saved settings for displaying a video's added date and publication date.
- Hide the native list by default once the organizer has loaded, including in the all-uploaders view. Keep original playback behavior independent of list visibility.

## 1.0.0-rc.8 — 2026-12-04

- Fit the sidebar between its page position and the bottom of the visible viewport, leaving a small gap.
- Remove the manual height expansion button. Long lists continue to reveal additional results as the user scrolls.

## 1.0.0-rc.7 — 2026-12-04

- Give the results the remaining space in a taller fixed-height panel. Opening settings or changing filters preserves the panel height.
- Increase the panel height by one third with the results button and restore it with the same button. Reveal additional results by scrolling the list.

## 1.0.0-rc.6 — 2026-12-04

- Keep the uploader selector and title search visible. Group the remaining filters, playback controls, and card options in one collapsed settings section.

## 1.0.0-rc.5 — 2026-12-04

- Keep current playback and its position when a different Watch Later item is removed. Advance, wrap, or fall back to the full list only when removing the currently playing video.

## 1.0.0-rc.4 — 2026-12-04

- Allow confirmed single-item removal for identified cards while full-list pagination is unresolved. Verify an empty follow-up page when the declared total is reached but the last-page flag still says more.
- Continue from the next playable item in filtered order after a confirmed removal. Clear filters and start from the full list when the filtered queue has no playable entries.
- Show a brief clipboard notification independently of pagination or playback status.

## 1.0.0-rc.3 — 2026-12-04

- Open the single-item confirmation within the sidebar. Execute deletion on a Bilibili row component and report success, failure, or unavailable native mode.
- Use native cursor loading for out-of-window playback in the native sequence mode, keeping the current document and organizer data.
- Restore the original native window when the target lookup fails, with synthetic Chrome coverage for retained state and safe delete behavior.

## 1.0.0-rc.2 — 2026-12-04

- Added whole-card playback, optional uploader profile links, and optional BV clipboard actions.
- Added single-item removal with confirmation through the site's native action. Confirmed deletions update the organizer immediately.
- Made unchanged first-page checks silent and capped full-list pagination at three concurrent requests.
- Replaced the extension's account navigation request with the page's existing login flag and UID.

## 1.0.0-rc.1 — 2026-12-04

- Implemented the Watch Later playback sidebar with uploader UID selection, separate title and uploader search, combined duration filtering, sorting and result totals.
- Added native playlist handoff integration for ordered and shuffled playback, including multi-part handoff, empty queues and native restoration.
- Added paginated read-only loading, completeness checks and refresh on observed native list changes.
- Added account-scoped local settings, Node unit tests, an isolated Chrome smoke test and a local ZIP build.
- Recorded the remaining signed-in acceptance checks and site compatibility limits.
