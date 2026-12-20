# Next Prompt Suggestions (`codexhost-next-prompt`)

CodexHost 原生扩展插件（`manifestVersion: 2`，Web + Backend）：每当一轮 AI 回复结束且输入框为空时，自动基于近期对话上下文与工具活动在输入框上方生成 **1–3 条下一步输入建议胶囊**，直接复用你本机已登录的 CLI 工具与账号（`agy` / `claude` / `codex` / `opencode`），无需另配 API Key。

![Light Preview](assets/preview-light.png)
![Dark Preview](assets/preview-dark.png)
![Mobile Preview](assets/preview-mobile.png)

## 核心特性（v0.7.0）

- **桌面 & 移动端全端深度适配**：
  - 桌面端默认单条铺满输入框宽度（与圆角输入框左右边缘像素级对齐）+ `Tab` 键帽提示 + `‹ 1/3 ›` 切换 + `↵` 一键发送；
  - 移动端（`<= 640px` / 触屏）自动切为「上行 2 行完整可读胶囊 + 下行 30px 拇指热区控制条（含 `‹ 1/3 ›` 与带文字的 `↵ 发送` 按钮）」，支持**左右滑动手势切建议**与 `visualViewport` 软键盘自适应。
- **跨会话记忆 + 后台完成感知 + 缓存新鲜度校验**：切走不中断后台生成，切回秒显并记住 `1/3` 位置；接入 `api.threads?.watchTree` 感知后台会话完成；读取磁盘缓存时自动比对 `asOfSeq`，有新回复自动淘汰旧缓存并重新生成；支持设置 `triggerScope`（每轮完成与后台更新 / 打开任意已结束会话自动生成）与 `customGuidance` 自定义偏好提示。
- **全面支持 Antigravity (`agy`) 与主流本机 Agent CLI**：默认跟随当前会话类型自动路由（Antigravity → `agy`、Claude Code → `claude`、Codex → `codex`、OpenCode → `opencode`），非阻塞异步轮询零超时，`agy` 完成后自动清理临时会话不污染历史列表。

- **Turn 完成自动触发 + 双通道落定监听 + 投影重试**：监听 `api.session.onChange()`（`running: true → false`）及可选的 `api.conversation?.observeMessages()` 非流式落定钩子，投影滞后时自动退避重试（`180ms → 420ms → 850ms`），并兼容 pre-0.29 DOM/RPC 模式。
- **草稿保护与清空草稿自动补触发**：AI 回复结束时若输入框已有草稿，记录待补触发标记且不打扰输入；随后删空草稿时自动补生成该轮建议；发送草稿即自动清除。
- **跨刷新持久化缓存**：在 `ctx.dataDir/suggestion-cache-v1.json` 持久化最近 32 条会话的建议，刷新页面或切回历史会话秒级恢复，不重复调用 CLI。
- **精准上下文与活动摘要**：解析 `user/message`、嵌套 `assistant/message`（`data.message.content`，自动剔除 `reasoning` 思考块）、`tool/call` 文件/命令高亮与 `tool/result` 报错信号；支持 `auto` / `concise` / `detailed` 三种措辞风格。
- **离线/超时本地上下文兜底**：当所有本机 CLI 未登录或超时时，可基于最后回复、改过的文件与报错就地生成实用建议胶囊（带 `⚡` 标识与一键 `↻` 重试 AI）。
- **零抖动骨架屏 & 全套快捷键**：
  - 加载时展示与最终胶囊等高的 Shimmer 骨架屏 + 实时耗时计数。
  - **空输入框按 `Tab` / `Shift+Tab`**：`Tab` 一键采纳当前展示的建议，`Shift+Tab` 切换下一条（`1/3 → 2/3 → 3/3`）；也支持 `Option/Alt + [ / ]` 切上下条。
  - **单击胶囊**：填入输入框并聚焦光标到末尾；**`Cmd/Ctrl + 单击`** 直接发送（可在设置中互换默认行为）。
  - **`Option/Alt + 1 / 2 / 3`**：快速选用第 1–3 条（叠加 `Cmd/Ctrl` 直接发送）。
  - **`Option/Alt + R`**：重新生成；**`Option/Alt + G`** 或点击 `composer-dock` 里的紧凑 `✨` 图标：对任意历史/闲置会话按需手动生成。
- **内置 CLI 诊断设置页**：通过 `api.settings.registerPage` 提供本机 `agy` / `claude` / `codex` / `opencode` 探测状态、冷却剩余时间、缓存条数查看、一键清空缓存与一键实测生成。

## 安装方式

1. 构建安装包：
   ```bash
   npm run build
   ```
   产物位于 `dist/codexhost-next-prompt-v0.7.0.zip`。
2. 在 CodexHost 的 **插件管理 / Extensions** 中选择「从 ZIP 导入」或直接输入仓库地址 `https://github.com/ABC-xiaoxuan/codexhost-next-prompt` 并启用即可。

## 开发与测试

```bash
npm install
npm test
npm run icon
npm run screenshots
npm run build
```
