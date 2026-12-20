# Next Prompt Suggestions (`codexhost-next-prompt`)

CodexHost 原生扩展插件（`manifestVersion: 2`，Web + Backend）：每当一轮 AI 回复结束且输入框为空时，自动基于近期对话上下文与工具活动在输入框上方生成 **1–3 条下一步输入建议**，直接复用你本机已登录的 CLI 工具与账号（`agy` / `claude` / `codex` / `opencode`），无需另配 API Key。

## 效果预览

### 桌面端（浅色 / 深色）

![Light Preview](assets/preview-light.png)
![Dark Preview](assets/preview-dark.png)

### 移动端 / PWA（双行卡片 + 滑动切换）

<p align="center">
  <img src="assets/preview-mobile.png" alt="Mobile Preview" width="320" />
</p>

## 移动端与触控手势

在手机浏览器或 CodexHost PWA 窄屏（`<= 640px`）与触控设备（`pointer: coarse`）上，插件会自动切换为移动端专属交互：

- **双行高可读卡片**：上行为支持最多 2 行换行的完整建议卡片（`min-height: 36px`），375px 手机屏也能读完完整中文建议；下行为拇指友好的 `30px` 高度控制栏，包含 `‹ 1/3 ›` 切换器、带文字标识的 **`↵ 发送`** 按钮、`↻` 刷新与 `×` 隐藏。
- **左右滑动切建议（Swipe）**：
  - 在建议胶囊上**向左滑**：切换到下一条建议（`1/3 → 2/3 → 3/3`）；
  - 在建议胶囊上**向右滑**：切换到上一条建议；
  - 触发阈值为水平滑动 `≥ 36px` 且垂直偏移 `< 30px`，滑动完成后自动抑制误触点击，且不干扰页面正常的上下滚动。
- **一键填入或发送**：轻点建议卡片填入输入框以便继续编辑；轻点右下角 **`↵ 发送`** 一步填入并直接发出。
- **软键盘与触控细节**：监听 `window.visualViewport` 适配移动端软键盘弹起与横竖屏切换，自动铺满 `100%` 宽度；使用 `@media (hover: hover)` 隔离桌面悬浮态，避免 iOS / Android 点击后粘滞高亮。

## 核心特性（v0.8.0）

- **多端并发去重 + 审批弹窗自动避让 + 防连点双发**：Desktop / Web / 手机多端同时打开同一会话共享单个后台任务不重复调用 CLI（支持 2 路并发互不误杀）；出现权限审批、计划审阅或交互提问卡片时自动暂隐避让；内置 600ms 防连点双发锁，以及后台标签/锁屏自动降频轮询与前台唤醒重对齐。

- **清爽单条切换模式（默认）+ 多胶囊平铺可选**：每轮回复结束后默认展示最匹配的第 1 条完整建议（桌面端铺满输入框宽度并与圆角输入框左右边缘像素级对齐），不满意可点 `‹ 1/3 ›`、按 `Shift+Tab` 或移动端左右滑动切换全部 3 条；也可在插件设置中切回多胶囊平铺展示。
- **全面支持 Antigravity (`agy`) 与主流本机 Agent CLI**：默认跟随当前会话类型自动路由（Antigravity → `agy`、Claude Code → `claude`、Codex → `codex`、OpenCode → `opencode`），采用非阻塞异步任务协议（`startSuggest` <5ms 返回 + `pollSuggest` 轮询）零超时，`agy` 完成后自动清理临时会话不污染历史列表。
- **跨会话保活 + 后台完成感知 + 缓存新鲜度校验**：
  - 切去浏览其他会话不中断原会话后台生成，切回秒显并记住 `1/3` 位置；
  - 持久化最近 32 条会话建议至 `ctx.dataDir/suggestion-cache-v1.json`，刷新页面秒级恢复；
  - 接入 `api.threads?.watchTree` 感知后台会话完成，并在加载缓存时自动比对 `asOfSeq`，有新回复自动淘汰旧缓存并重算；
  - 支持 `triggerScope`（每轮完成与后台更新 / 打开任意已结束会话自动生成）与 `customGuidance` 自定义偏好提示。
- **精准上下文、草稿保护与本地兜底**：解析 `user/message`、嵌套 `assistant/message`（`data.message.content`，自动剔除 `reasoning` 思考块）、`tool/call` 路径/命令摘要与 `tool/result` 报错信号；输入框有草稿时不打扰，清空草稿自动补触发；CLI 离线或超时时支持本地上下文兜底（带 `⚡` 标识与一键 `↻` 重试 AI）。
- **内置 CLI 诊断设置页**：通过 `api.settings.registerPage` 实时查看 `agy` / `claude` / `codex` / `opencode` 探测路径、冷却倒计时、持久化缓存条数，并支持一键清空缓存与一键实测生成。

## 桌面端快捷操作

| 操作 / 快捷键 | 效果 |
| --- | --- |
| 单击胶囊 / 空输入框按 `Tab` | 填入当前展示的建议到输入框 |
| `Cmd/Ctrl + 单击` / 点击 `↵` | 填入并立即发送当前建议 |
| `Shift + Tab` / `Option(Alt) + [ / ]` / 点击 `‹ 1/3 ›` | 循环切换 1/3、2/3、3/3 候选 |
| `Option(Alt) + 1 / 2 / 3` | 直接选用第 1–3 条建议（叠加 `Cmd/Ctrl` 直接发送） |
| `Option(Alt) + R` / 点击 `↻` | 重新生成建议 |
| `Option(Alt) + G` / 点击底栏 `✨` | 对任意已结束会话按需手动生成 |
| `Esc` / 点击 `×` | 隐藏当前轮建议 |

## 安装方式

- **插件市场安装（推荐）**：在 CodexHost 插件中心搜索 **`Next Prompt Suggestions`** 直接安装或更新。
- **本地 ZIP / 仓库导入**：
  ```bash
  npm run build
  ```
  产物位于 `dist/codexhost-next-prompt-v0.8.0.zip`，可在 CodexHost **插件管理 / Extensions** 中选择「从 ZIP 导入」或直接填入仓库地址 `https://github.com/ABC-xiaoxuan/codexhost-next-prompt`。

## 开发与测试

```bash
npm install
npm test
npm run icon
npm run screenshots
npm run build
```
