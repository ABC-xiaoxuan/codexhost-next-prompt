# Next Prompt Suggestions (`codexhost-next-prompt`)

CodexHost 原生扩展插件（`manifestVersion: 2`，Web + Backend）：每当一轮 AI 回复结束且输入框为空时，自动基于近期对话上下文与工具活动在输入框上方生成 **1–3 条下一步输入建议**。默认直接复用本机已登录的 CLI 工具与账号（`agy` / `claude` / `codex` / `opencode` / `gemini` / `cursor-agent`），无需另配 API Key；也支持配置本机 Ollama / LM Studio / OpenAI 兼容轻量 HTTP 端点实现 **1–2 秒极速生成**。

## 效果预览

### 桌面端（浅色 / 深色）

![Light Preview](assets/preview-light.png)
![Dark Preview](assets/preview-dark.png)

### 移动端 / PWA（双行卡片 + 跟手滑动切换）

<p align="center">
  <img src="assets/preview-mobile.png" alt="Mobile Preview" width="320" />
</p>

## 核心特性（v1.2.0）

- **双阶段秒出体验（Progressive Preview）**：当本机 CLI 耗时超过 ~1.2s 时，先即时呈现基于上下文与显式选项抽取的本地建议（带「AI 精炼中…」呼吸态），AI 返回后再无闪烁平滑升级；无需干等骨架屏。
- **可选极速本地 HTTP 模型端点（1–2s）**：支持在设置中切换至「本地/轻量 HTTP 模型端点」，直连本机 Ollama（`/api/chat` 或 `/v1/chat/completions`）、LM Studio 或任意 OpenAI 兼容轻量端点，大幅消除 CLI 子进程冷启动耗时。
- **三种展示模式（默认单条切换 / 多胶囊平铺 / Ghost Text）**：
  - **单条切换（默认）**：展示第 1 条完整建议，桌面端与居中圆角输入框左右边缘像素级对齐，支持 `‹ 1/3 ›` / `Shift+Tab` / 移动端跟手左右滑动切换；
  - **多胶囊平铺**：一次并排展示全部 1–3 条候选；
  - **Ghost Text 极简灰字**：键盘党无干扰模式，仅展示淡雅斜体灰字 + `Tab · ⇧Tab 1/3` 微提示。
- **更精准的上下文感知 & 本地偏好学习（v1.2.0 深度升级）**：
  - **上下文语义理解**：自动抽取 AI 回复末尾的显式候选（`方案一 / 方案二`、`Option A / B`、`1. / 2. / 3.`），精准过滤已完成改动总结列表避免误判；自动识别末尾追问句、待确认提议以及「测试已通过 / 已提交 / 已发布 / 已总结」等完成态，不再重复建议刚刚做完的事；
  - **智能跳过无效轮**：自动跳过手动中断轮与极短无实质确认轮（如单字“好的 / OK”），并传递工作区名称、分支与代码修改/测试/提交活动摘要；
  - **项目级零上传本地偏好学习**：在 `ctx.dataDir` 静默学习你常采纳的意图类型（验证测试 / 推进实现 / 提交发版 / 检查边界 / 总结文档）、字数简洁度与各项目高频措辞样例（自动剔除敏感字段），用于微调本地预览排序与 AI 生成风格；支持在设置中一键开关（`enablePreferenceLearning`）或在诊断页查看并重置。
- **全生态 CLI 与 Windows 跨平台加固**：
  - 支持 `agy`（Antigravity，用完自动清理临时会话）、`claude`、`codex`、`opencode`、`gemini`、`cursor-agent` 与 `local-http`；
  - Windows 下自动解析 npm `.cmd` shim 直接通过 `node` 启动（全程 `shell: false`）并用 `taskkill /T /F` 回收进程树，CI 覆盖 `ubuntu` / `macos` / `windows` 三平台。
- **细节与多端稳健性**：
  - **长文案完整预览**：桌面端悬停 320ms 或移动端长按自动弹出全文预览浮层，避免截断盲发；
  - **移动端跟手滑动**：`touchmove` 实时跟手位移预览 + 方向感知切入动画 + 轻触反馈；
  - **多端并发去重 & 自动避让**：多标签页/多端共享同一 `(sessionId, seq)` 后台任务，支持 2 路并发；审批/计划审查/问答弹窗出现时自动避让；600ms 防连点双发锁；后台自动降频轮询与前台唤醒校准。
- **升级版引擎诊断与测速页**：在设置页实时查看全部 7 种引擎状态与平均耗时、对任意单个引擎一键**单独测速对比**、查看累计采纳数与首条命中率，以及最近 5 条失败日志排查。

## 移动端与触控手势

在手机浏览器或 CodexHost PWA 窄屏（`<= 640px`）与触控设备（`pointer: coarse`）上，插件会自动切换为移动端专属交互：

- **双行高可读卡片**：上行为支持最多 2 行换行的完整建议卡片（`min-height: 36px`）；下行为拇指友好的 `30px` 控制栏，含 `‹ 1/3 ›`、带文字标识的 **`↵ 发送`**、`↻` 与 `×`。
- **跟手左右滑动切建议**：向左滑下一条、向右滑上一条（`≥ 36px` 触发，伴随实时阻尼位移与方向切入动画，自动抑制误触点击）。
- **长按看全文**：长按截断的长建议卡片即可弹出完整文案浮层。
- **软键盘适配**：监听 `window.visualViewport` 自动适配软键盘弹起与横竖屏切换，并用 `@media (hover: hover)` 隔离悬浮态防止粘滞高亮。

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
  产物位于 `dist/codexhost-next-prompt-v1.2.0.zip`，可在 CodexHost **插件管理 / Extensions** 中选择「从 ZIP 导入」或直接填入仓库地址 `https://github.com/ABC-xiaoxuan/codexhost-next-prompt`。

## 开发与测试

```bash
npm install
npm test
npm run icon
npm run screenshots
npm run build
```
