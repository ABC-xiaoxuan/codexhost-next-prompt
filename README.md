# Next Prompt Suggestions (`codexhost-next-prompt`)

CodexHost 原生扩展插件（`manifestVersion: 2`，Web + Backend）：每当一轮 AI 回复结束且输入框为空时，自动基于近期对话上下文与工具活动在输入框上方生成 **1–3 条下一步输入建议胶囊**，直接复用你本机已登录的 CLI 工具与账号（`claude` / `codex` / `opencode`），无需另配 API Key。

## 核心特性

- **Turn 完成自动触发 + 投影延迟重试**：监听活跃会话 `running: true → false`，若 CodexHost 投影尚未刷入最终助手消息自动退避重试（`180ms → 420ms → 850ms`），确认最新非工具消息为 AI 回复且输入框为空时触发。
- **草稿保护与延迟补触发**：AI 回复结束时若输入框已有草稿，不打扰输入；若之后清空草稿，自动补触发该轮建议；输入时自动收起，清空后自动恢复当前轮缓存。
- **完整适配真实 CodexHost 会话事件**：精准解析 `user/message`、`assistant/message`（`data.message.content`，自动剔除 `reasoning` 思考块）、`tool/call`（提取文件路径/命令摘要）与 `tool/result` 报错信号。
- **零抖动骨架屏 & 快捷交互**：
  - 加载时以等高闪烁骨架胶囊占位，结果返回无布局跳动。
  - **空输入框按 `Tab`**：一键采纳第 1 条建议（可在设置中开关）。
  - **单击胶囊**：填入输入框并聚焦光标到末尾；**`Cmd/Ctrl + 单击`** 直接发送（可在设置中互换默认行为）。
  - **`Option/Alt + 1 / 2 / 3`**：快速选用第 1–3 条（叠加 `Cmd/Ctrl` 直接发送）。
  - **`Option/Alt + R`**：重新生成；**`Option/Alt + G`** 或点击 `composer-dock` 里的紧凑 `✨` 图标：对任意历史/闲置会话按需手动生成。
- **复用本机 CLI、零会话污染与自动降级**：
  - 默认 **跟随当前会话类型**（Claude → `claude`，Codex → `codex`，OpenCode → `opencode`），未安装或未登录时自动 5 分钟冷却并无感回退至其他可用 CLI。
  - 自定义模型不可用时自动降级为 CLI 默认模型并缓存该结果。
  - 兼容 CodexHost 0.29+ 原生 `api.session` 与更早版本的 DOM/RPC 兼容模式。

## 安装方式

1. 构建安装包：
   ```bash
   npm run build
   ```
   产物位于 `dist/codexhost-next-prompt-v0.2.0.zip`。
2. 在 CodexHost 的 **插件管理 / Extensions** 中选择「从 ZIP 导入」并启用即可。

## 开发与测试

```bash
npm install
npm test
npm run icon
npm run build
```
