const DEFAULT_SETTINGS = {
  enabled: true,
  triggerScope: "turn-and-updated",
  provider: "follow",
  displayMode: "switcher",
  suggestionCount: "3",
  replyStyle: "auto",
  placement: "above",
  clickAction: "fill",
  tabAcceptFirst: true,
  showManualTrigger: true,
  progressivePreview: true,
  fallbackToHeuristics: true,
  enablePreferenceLearning: true,
  lazyBackgroundTrigger: false,
  pinnedPrompts: "",
  customGuidance: "",
  modelOverride: "",
  localEndpointUrl: "",
  localEndpointModel: "",
  localEndpointApiKey: "",
  contextMessages: "8",
  timeoutSec: "30",
};

const VALID_TRIGGER_SCOPES = new Set(["turn-and-updated", "any-finished"]);
const VALID_PROVIDERS = new Set([
  "follow",
  "local-http",
  "agy",
  "claude",
  "codex",
  "opencode",
  "gemini",
  "cursor-agent",
]);
const VALID_DISPLAY_MODES = new Set(["switcher", "list", "ghost"]);
const VALID_COUNTS = new Set(["1", "2", "3"]);
const VALID_REPLY_STYLES = new Set(["auto", "concise", "detailed"]);
const VALID_PLACEMENTS = new Set(["above", "below"]);
const VALID_CLICK_ACTIONS = new Set(["fill", "send"]);
const VALID_CONTEXT_MESSAGES = new Set(["4", "8", "12"]);
const VALID_TIMEOUTS = new Set(["15", "30", "45"]);

const PROJECTION_RETRY_DELAYS_MS = [180, 420, 850, 1400];
const PROGRESSIVE_PREVIEW_DELAY_MS = 1200;
const JOB_POLL_INTERVAL_MS = 350;
const JOB_POLL_HIDDEN_INTERVAL_MS = 1500;
const SEND_GUARD_MS = 600;
const FILL_SETTLE_GUARD_MS = 180;
const SWITCH_OBSERVE_QUIET_MS = 1000;
const DOM_OBSERVER_THROTTLE_MS = 80;
const COMPAT_POLL_INTERVAL_MS = 2500;
const MAX_CACHE_ENTRIES = 64;
const MAX_HISTORY_TEXT_CHARS = 2400;
const MAX_TOOL_HINT_CHARS = 140;
const SVG_NS = "http://www.w3.org/2000/svg";
const ALL_DIAG_PROVIDERS = ["agy", "claude", "codex", "opencode", "gemini", "cursor-agent", "local-http"];

const COPY = {
  en: {
    regionLabel: "Next prompt suggestions",
    generating: "Generating next replies…",
    refresh: "Regenerate suggestions (Alt+R · Right-click/hover for focus)",
    retryAi: "Retry with AI CLI (Alt+R)",
    dismiss: "Dismiss (Esc · Right-click to mute this thread)",
    retry: "Retry",
    manualTrigger: "Suggest next replies (Alt+G · Right-click for pinned)",
    manualTriggerDraft: "Complete/refine current draft with context (Alt+G)",
    manualTriggerMuted: "Auto-suggest muted for this thread · Click to unmute & suggest",
    draftBadge: "Complete",
    selectionBadge: "Excerpt",
    selectionFab: "Ask",
    selectionFabTitle: "Suggest follow-ups for this highlighted excerpt (Alt+G)",
    prevBatch: "Previous batch (Alt+Z)",
    appendNow: "Append to input (Shift+Click)",
    pinsTitle: "Pinned prompts & project rules",
    pinCurrent: "☆ Pin globally",
    unpinCurrent: "★ Pinned globally (remove)",
    pinProject: (ws) => `☆ Pin for ${ws}`,
    unpinProject: (ws) => `★ Pinned in ${ws} (remove)`,
    pinsSectionProject: (ws) => `Project · ${ws}`,
    pinsSectionGlobal: "Global",
    projectGuidanceLabel: (ws) => `Project preference hint (${ws})`,
    projectGuidancePlaceholder: "e.g. Concise Chinese; prioritize tests or Notion sync…",
    projectGuidanceSave: "Save",
    pinsEmpty: "No pinned prompts yet — star a suggestion or add in settings.",
    muteThread: "Mute auto-suggest for this thread",
    unmuteThread: "Resume auto-suggest for this thread",
    focusMenuTitle: "Regenerate with focus",
    focusVerify: "🧪 Verify & Test",
    focusCommit: "🚀 Commit & Wrap-up",
    focusReview: "🔍 Deep Review",
    focusDeepDive: "🔎 Dig Deeper",
    focusAlternatives: "💡 Alternative Angles",
    focusNextAction: "🧭 Converge & Next Steps",
    steerPlaceholder: "Custom direction (e.g. performance / English)…",
    steerSubmit: "Go",
    diagClearMuted: "Unmute all",
    diagMutedLabel: (n) => `Muted threads: ${n}`,
    prevSuggestion: "Previous suggestion (Alt+[)",
    nextSuggestion: "Next suggestion (Shift+Tab / Alt+])",
    cycleCounterTip: "Click to switch to next suggestion (Shift+Tab)",
    sendNow: "Fill and send immediately",
    sendShort: "Send",
    swipeHint: "Swipe left/right to switch",
    fillHint: "Click to fill · Cmd/Ctrl+Click to send",
    sendHint: "Click to send · Alt/Shift+Click to fill only",
    tabHint: "Tab to fill · Shift+Tab to switch",
    refining: "Refining with AI…",
    localBadge: "Local fallback",
    localNote: "Local heuristic fallback (click ↻ to retry AI CLI)",
    viaProvider: (p, sec) => (sec ? `via ${p} · ${sec}s` : `via ${p}`),
    failedPrefix: "Suggestion unavailable",
    noProvider: "No authenticated local CLI found (agy / claude / codex / opencode / gemini / cursor-agent)",
    timeout: "Suggestion timed out",
    diagTitle: "Next Prompt Engine Diagnostics & Benchmark",
    diagSubtitle: "Inspect local CLIs & HTTP endpoint, benchmark individual engines side-by-side, and review recent failures.",
    diagRefresh: "Refresh status",
    diagTest: "Run active engine test",
    diagTestOne: "Test",
    diagTesting: "Testing…",
    diagClearCache: "Clear cache",
    diagClearStats: "Reset stats",
    diagResetCooldown: "Reset cooldowns",
    diagInstalled: "Installed",
    diagConfigured: "Configured",
    diagMissing: "Not found",
    diagUnconfigured: "Not set",
    diagCooldown: (s) => `Cooldown ${s}s`,
    diagCacheLabel: (n) => `Persisted cache: ${n} session(s)`,
    diagStatsLabel: (acc, rate) => `Accepted: ${acc} · Top-1 pick rate: ${rate}%`,
    diagLearnedPrefix: "Learned profile",
    diagBrevityShort: "concise",
    diagBrevityDetailed: "detailed",
    diagBrevityBalanced: "balanced",
    diagIntentLabels: {
      verify: "Verify/Test",
      implement: "Implement",
      commit_release: "Commit/Release",
      review_edge: "Review/Edge Cases",
      explain_doc: "Explain/Docs",
      select_choice: "Pick Option",
    },
    diagAvgLatency: (sec) => `avg ${sec}s`,
    diagSuccessRate: (pct) => `${pct}% ok`,
    diagTodayCalls: (n) => `Today's calls: ${n}`,
    diagSceneTitle: "Scene hit rates",
    diagSceneLabels: {
      code_change: "Code",
      error_debug: "Debug",
      decision: "Decision",
      planning_design: "Design",
      docs_summary: "Docs",
      general_qa: "Q&A",
    },
    diagRecentErrors: "Recent engine failures",
    diagNoErrors: "No recent failures recorded.",
    diagTestFailed: "Live test failed",
  },
  zh: {
    regionLabel: "下一步输入建议",
    generating: "正在生成下一步建议…",
    refresh: "重新生成 (⌥R · 悬停/右键可定向换一批)",
    retryAi: "重新用本机 AI 生成 (⌥R / Alt+R)",
    dismiss: "隐藏建议 (Esc · 右键可静音本会话)",
    retry: "重试",
    manualTrigger: "生成下一步建议 (⌥G · 右键打开常用收藏)",
    manualTriggerDraft: "结合上下文补全/润色当前草稿 (⌥G)",
    manualTriggerMuted: "本会话已静音 · 点击恢复自动并立即生成（右键常用收藏）",
    draftBadge: "续写",
    selectionBadge: "划词",
    selectionFab: "追问",
    selectionFabTitle: "围绕选中片段生成定向追问建议 (⌥G)",
    prevBatch: "回到上一批建议 (⌥Z)",
    appendNow: "追加拼接到输入框 (Shift+单击)",
    pinsTitle: "常用固定指令与项目规则",
    pinCurrent: "☆ 收藏到全局",
    unpinCurrent: "★ 已全局收藏（点此取消）",
    pinProject: (ws) => `☆ 收藏到「${ws}」`,
    unpinProject: (ws) => `★ 已在「${ws}」收藏（取消）`,
    pinsSectionProject: (ws) => `当前项目 · ${ws}`,
    pinsSectionGlobal: "全局通用",
    projectGuidanceLabel: (ws) => `本项目专属偏好（${ws}）`,
    projectGuidancePlaceholder: "如：偏简短中文，改完优先跑测试或同步日报…",
    projectGuidanceSave: "保存",
    pinsEmpty: "暂无固定指令，可点上方收藏或在设置中添加。",
    muteThread: "🔕 本会话静音（暂停自动生成）",
    unmuteThread: "🔔 恢复本会话自动生成",
    focusMenuTitle: "定向换一批",
    focusVerify: "🧪 偏向测试验证",
    focusCommit: "🚀 偏向提交收尾",
    focusReview: "🔍 偏向边界深挖",
    focusDeepDive: "🔎 深挖细节与原理",
    focusAlternatives: "💡 换个思路/替代方案",
    focusNextAction: "🧭 收敛定稿与落地",
    steerPlaceholder: "临时一句话方向，如：偏性能 / 用英文…",
    steerSubmit: "生成",
    diagClearMuted: "全部取消静音",
    diagMutedLabel: (n) => `已静音会话：${n} 个`,
    prevSuggestion: "上一条建议 (⌥[ / Alt+[)",
    nextSuggestion: "下一条建议 (Shift+Tab / ⌥])",
    cycleCounterTip: "点击切换到下一条建议 (Shift+Tab)",
    sendNow: "填入并立即发送",
    sendShort: "发送",
    swipeHint: "左右滑动可切换建议",
    fillHint: "单击填入 · Cmd/Ctrl+单击直接发送",
    sendHint: "单击直接发送 · Alt/Shift+单击仅填入",
    tabHint: "Tab 采纳 · Shift+Tab 切换",
    refining: "AI 精炼中…",
    localBadge: "本地兜底",
    localNote: "CLI 不可用或超时，已切换本地上下文兜底（点 ↻ 重试 AI）",
    viaProvider: (p, sec) => (sec ? `由 ${p} 生成 · ${sec}s` : `由 ${p} 生成`),
    failedPrefix: "建议生成失败",
    noProvider: "未检测到已登录的本机 CLI（agy / claude / codex / opencode / gemini / cursor-agent）",
    timeout: "建议生成超时",
    diagTitle: "下一步建议 · 引擎诊断与测速",
    diagSubtitle: "查看本机 CLI 与轻量 HTTP 端点状态、逐个引擎测速对比，并排查最近失败日志。",
    diagRefresh: "刷新状态",
    diagTest: "测试当前引擎",
    diagTestOne: "测速",
    diagTesting: "测试中…",
    diagClearCache: "清空缓存",
    diagClearStats: "重置统计",
    diagResetCooldown: "重置冷却",
    diagInstalled: "已安装",
    diagConfigured: "已配置",
    diagMissing: "未检测到",
    diagUnconfigured: "未配置",
    diagCooldown: (s) => `冷却中 ${s}s`,
    diagCacheLabel: (n) => `已持久化缓存：${n} 条会话`,
    diagStatsLabel: (acc, rate) => `累计采纳：${acc} 次 · 首条命中率：${rate}%`,
    diagLearnedPrefix: "已学习偏好",
    diagBrevityShort: "偏简洁短句",
    diagBrevityDetailed: "偏具体工程指令",
    diagBrevityBalanced: "长度均衡",
    diagIntentLabels: {
      verify: "验证/测试",
      implement: "推进/实现",
      commit_release: "提交/发版",
      review_edge: "检查/边界",
      explain_doc: "总结/文档",
      select_choice: "选择方案",
    },
    diagAvgLatency: (sec) => `均耗 ${sec}s`,
    diagSuccessRate: (pct) => `成功率 ${pct}%`,
    diagTodayCalls: (n) => `今日调用：${n} 次`,
    diagSceneTitle: "各场景命中率",
    diagSceneLabels: {
      code_change: "代码修改",
      error_debug: "报错排查",
      decision: "方案拍板",
      planning_design: "架构规划",
      docs_summary: "文档整理",
      general_qa: "日常问答",
    },
    diagRecentErrors: "最近失败记录",
    diagNoErrors: "暂无失败记录。",
    diagTestFailed: "测试生成失败",
  },
};

function getCopy() {
  const lang = (
    (typeof document !== "undefined" ? document.documentElement?.lang : "") ||
    (typeof navigator !== "undefined" ? navigator.language : "") ||
    "en"
  ).toLowerCase();
  return lang.startsWith("zh") ? COPY.zh : COPY.en;
}

function getUiLocale() {
  const lang = (
    (typeof document !== "undefined" ? document.documentElement?.lang : "") ||
    (typeof navigator !== "undefined" ? navigator.language : "") ||
    "en"
  ).trim();
  return lang || "en";
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const enabled = typeof src.enabled === "boolean" ? src.enabled : DEFAULT_SETTINGS.enabled;
  const triggerScope =
    typeof src.triggerScope === "string" && VALID_TRIGGER_SCOPES.has(src.triggerScope)
      ? src.triggerScope
      : DEFAULT_SETTINGS.triggerScope;
  const provider =
    typeof src.provider === "string" && VALID_PROVIDERS.has(src.provider)
      ? src.provider
      : DEFAULT_SETTINGS.provider;
  const displayMode =
    typeof src.displayMode === "string" && VALID_DISPLAY_MODES.has(src.displayMode)
      ? src.displayMode
      : DEFAULT_SETTINGS.displayMode;
  const suggestionCount =
    typeof src.suggestionCount === "string" && VALID_COUNTS.has(src.suggestionCount)
      ? src.suggestionCount
      : DEFAULT_SETTINGS.suggestionCount;
  const replyStyle =
    typeof src.replyStyle === "string" && VALID_REPLY_STYLES.has(src.replyStyle)
      ? src.replyStyle
      : DEFAULT_SETTINGS.replyStyle;
  const placement =
    typeof src.placement === "string" && VALID_PLACEMENTS.has(src.placement)
      ? src.placement
      : DEFAULT_SETTINGS.placement;
  const clickAction =
    typeof src.clickAction === "string" && VALID_CLICK_ACTIONS.has(src.clickAction)
      ? src.clickAction
      : DEFAULT_SETTINGS.clickAction;
  const tabAcceptFirst =
    typeof src.tabAcceptFirst === "boolean" ? src.tabAcceptFirst : DEFAULT_SETTINGS.tabAcceptFirst;
  const showManualTrigger =
    typeof src.showManualTrigger === "boolean"
      ? src.showManualTrigger
      : DEFAULT_SETTINGS.showManualTrigger;
  const progressivePreview =
    typeof src.progressivePreview === "boolean"
      ? src.progressivePreview
      : DEFAULT_SETTINGS.progressivePreview;
  const fallbackToHeuristics =
    typeof src.fallbackToHeuristics === "boolean"
      ? src.fallbackToHeuristics
      : DEFAULT_SETTINGS.fallbackToHeuristics;
  const enablePreferenceLearning =
    typeof src.enablePreferenceLearning === "boolean"
      ? src.enablePreferenceLearning
      : DEFAULT_SETTINGS.enablePreferenceLearning;
  const lazyBackgroundTrigger =
    typeof src.lazyBackgroundTrigger === "boolean"
      ? src.lazyBackgroundTrigger
      : DEFAULT_SETTINGS.lazyBackgroundTrigger;
  const pinnedPrompts =
    typeof src.pinnedPrompts === "string" ? src.pinnedPrompts.trim().slice(0, 1200) : "";
  const customGuidance =
    typeof src.customGuidance === "string" ? src.customGuidance.trim().slice(0, 240) : "";
  const modelOverride = typeof src.modelOverride === "string" ? src.modelOverride.trim() : "";
  const localEndpointUrl =
    typeof src.localEndpointUrl === "string" ? src.localEndpointUrl.trim().slice(0, 240) : "";
  const localEndpointModel =
    typeof src.localEndpointModel === "string" ? src.localEndpointModel.trim().slice(0, 120) : "";
  const localEndpointApiKey =
    typeof src.localEndpointApiKey === "string" ? src.localEndpointApiKey.trim().slice(0, 240) : "";
  const contextMessages =
    typeof src.contextMessages === "string" && VALID_CONTEXT_MESSAGES.has(src.contextMessages)
      ? src.contextMessages
      : DEFAULT_SETTINGS.contextMessages;
  const timeoutSec =
    typeof src.timeoutSec === "string" && VALID_TIMEOUTS.has(src.timeoutSec)
      ? src.timeoutSec
      : DEFAULT_SETTINGS.timeoutSec;

  return {
    enabled,
    triggerScope,
    provider,
    displayMode,
    suggestionCount,
    replyStyle,
    placement,
    clickAction,
    tabAcceptFirst,
    showManualTrigger,
    progressivePreview,
    fallbackToHeuristics,
    enablePreferenceLearning,
    lazyBackgroundTrigger,
    pinnedPrompts,
    customGuidance,
    modelOverride,
    localEndpointUrl,
    localEndpointModel,
    localEndpointApiKey,
    contextMessages,
    timeoutSec,
  };
}

function extractTextFromBlocks(blocks, { skipReasoning = true, skipToolCalls = true } = {}) {
  if (typeof blocks === "string") return blocks;
  if (!Array.isArray(blocks)) return "";
  const parts = [];
  for (const block of blocks) {
    if (typeof block === "string") {
      if (block.trim()) parts.push(block);
      continue;
    }
    if (!block || typeof block !== "object") continue;
    const blockType = typeof block.type === "string" ? block.type : "";
    if (skipReasoning && (blockType === "reasoning" || blockType === "thinking")) continue;
    if (skipToolCalls && (blockType === "tool-call" || blockType === "tool_use")) continue;

    if (typeof block.text === "string" && block.text.trim()) {
      parts.push(block.text);
    } else if (typeof block.content === "string" && block.content.trim()) {
      parts.push(block.content);
    } else if (blockType === "image" || blockType === "file") {
      parts.push(`[${blockType}]`);
    }
  }
  return parts.join("\n").trim();
}

function summarizeToolArguments(rawArgs) {
  if (!rawArgs) return "";
  let parsed = null;
  if (typeof rawArgs === "string") {
    try {
      parsed = JSON.parse(rawArgs);
    } catch {
      const compact = rawArgs.replace(/\s+/g, " ").trim();
      return compact.length > MAX_TOOL_HINT_CHARS
        ? `${compact.slice(0, MAX_TOOL_HINT_CHARS)}…`
        : compact;
    }
  } else if (typeof rawArgs === "object") {
    parsed = rawArgs;
  }
  if (!parsed || typeof parsed !== "object") return "";

  const priorityKeys = [
    "path",
    "Path",
    "file_path",
    "filePath",
    "target_file",
    "command",
    "CommandLine",
    "cmd",
    "query",
    "pattern",
    "url",
  ];
  for (const key of priorityKeys) {
    const val = parsed[key];
    if (typeof val === "string" && val.trim()) {
      const compact = val.replace(/\s+/g, " ").trim();
      return compact.length > MAX_TOOL_HINT_CHARS
        ? `${compact.slice(0, MAX_TOOL_HINT_CHARS)}…`
        : compact;
    }
  }
  return "";
}

function fnv1aHexPair(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function fingerprintTextSample(raw, edgeLen) {
  const norm = String(raw || "").replace(/\s+/g, " ").trim();
  if (!norm) return "";
  if (norm.length <= edgeLen * 2) return `${norm.length}:${norm}`;
  return `${norm.length}:${norm.slice(0, edgeLen)}|${norm.slice(-edgeLen)}`;
}

/**
 * Deterministic content fingerprint matching backend's `computeTurnFingerprint` so
 * cache invalidation does not break when CodexHost resets ephemeral `seq` coordinates to 2^40.
 */
export function computeTurnFingerprint(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return "";
  let lastAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "assistant" && typeof messages[i].text === "string" && messages[i].text.trim()) {
      lastAssistantIdx = i;
      break;
    }
  }
  if (lastAssistantIdx < 0) return "";
  let lastUserText = "";
  for (let i = lastAssistantIdx - 1; i >= 0; i--) {
    if (messages[i]?.role === "user" && typeof messages[i].text === "string" && messages[i].text.trim()) {
      lastUserText = messages[i].text;
      break;
    }
  }
  const aSample = fingerprintTextSample(messages[lastAssistantIdx].text, 300);
  const uSample = fingerprintTextSample(lastUserText, 200);
  return fnv1aHexPair(`u=${uSample}\na=${aSample}`);
}

/**
 * Normalize CodexHost's `api.threads.watchTree` snapshot (whose `nodes` is a Record<threadId, node>
 * with `status: "running" | "waiting" | "idle" | "unknown"` and `updatedAtMs`) as well as
 * legacy array snapshots.
 */
export function extractTreeRunningStates(snapshot) {
  const out = [];
  if (!snapshot || typeof snapshot !== "object") return out;

  if (snapshot.nodes && typeof snapshot.nodes === "object" && !Array.isArray(snapshot.nodes)) {
    for (const [id, node] of Object.entries(snapshot.nodes)) {
      if (!id || !node || typeof node !== "object") continue;
      let running = null;
      if (typeof node.status === "string") {
        running = node.status === "running";
      } else if (typeof node.running === "boolean") {
        running = node.running;
      }
      if (running === null) continue;
      const updatedAtMs =
        typeof node.updatedAtMs === "number" && Number.isFinite(node.updatedAtMs)
          ? node.updatedAtMs
          : 0;
      out.push({ id, running, updatedAtMs });
    }
    return out;
  }

  const rows = Array.isArray(snapshot)
    ? snapshot
    : Array.isArray(snapshot.nodes)
      ? snapshot.nodes
      : Array.isArray(snapshot.threads)
        ? snapshot.threads
        : Array.isArray(snapshot.items)
          ? snapshot.items
          : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const id =
      (typeof row.id === "string" && row.id) ||
      (typeof row.sessionId === "string" && row.sessionId) ||
      "";
    if (!id) continue;
    let running = null;
    if (typeof row.running === "boolean") {
      running = row.running;
    } else if (typeof row.status === "string") {
      running = row.status === "running";
    }
    if (running === null) continue;
    const updatedAtMs =
      typeof row.updatedAtMs === "number" && Number.isFinite(row.updatedAtMs) ? row.updatedAtMs : 0;
    out.push({ id, running, updatedAtMs });
  }
  return out;
}

export function normalizeHistoryRecord(record, toolNameByCallId = null) {
  if (!record || typeof record !== "object" || record.type !== "event") return null;
  const event = record.event;
  if (!event || typeof event !== "object") return null;
  const type = typeof event.type === "string" ? event.type : "";
  const data = event.data && typeof event.data === "object" ? event.data : {};
  const seq = typeof event.seq === "number" && Number.isFinite(event.seq) ? event.seq : 0;
  const turn = typeof data.turn === "number" && Number.isFinite(data.turn) && data.turn > 0
    ? Math.trunc(data.turn)
    : 0;

  let role = null;
  let text = "";
  let interrupted = false;

  if (type === "user/message" || type === "message/user" || data.role === "user") {
    // Skip CodexHost synthetic UI-card events injected as user/message JSON payloads.
    if (data.source && typeof data.source === "object" && data.source.kind === "codexhost-ui-card") {
      return null;
    }
    role = "user";
    const msgObj = data.message && typeof data.message === "object" ? data.message : data;
    text =
      extractTextFromBlocks(msgObj.content ?? msgObj.parts ?? msgObj.blocks, {
        skipReasoning: true,
        skipToolCalls: true,
      }) ||
      (typeof msgObj.text === "string" ? msgObj.text : "") ||
      (typeof msgObj.prompt === "string" ? msgObj.prompt : "") ||
      (typeof data.text === "string" ? data.text : "") ||
      (typeof data.prompt === "string" ? data.prompt : "");
  } else if (
    type === "assistant/message" ||
    type === "message/assistant" ||
    data.role === "assistant"
  ) {
    role = "assistant";
    const msgObj = data.message && typeof data.message === "object" ? data.message : data;
    const stopReason = String(
      msgObj.stopReason ?? msgObj.stop_reason ?? data.stopReason ?? data.stop_reason ?? "",
    ).toLowerCase();
    interrupted = Boolean(
      data.interrupted ||
        data.aborted ||
        msgObj.interrupted ||
        msgObj.aborted ||
        stopReason === "cancelled" ||
        stopReason === "aborted" ||
        stopReason === "interrupted",
    );
    text =
      extractTextFromBlocks(msgObj.content ?? msgObj.parts ?? msgObj.blocks, {
        skipReasoning: true,
        skipToolCalls: true,
      }) ||
      (typeof msgObj.text === "string" ? msgObj.text : "") ||
      (typeof data.text === "string" ? data.text : "");
  } else if (type === "tool/call" || type === "tool/use") {
    role = "tool";
    const name =
      (typeof data.name === "string" ? data.name : "") ||
      (typeof data.toolName === "string" ? data.toolName : "") ||
      (typeof data.tool === "string" ? data.tool : "");
    const hint = summarizeToolArguments(data.arguments ?? data.args ?? data.input);
    text = name ? (hint ? `${name} (${hint})` : name) : hint || "Tool call";
  } else if (type === "tool/result") {
    const msgObj = data.message && typeof data.message === "object" ? data.message : data;
    if (msgObj.isError !== true && data.isError !== true) return null;
    role = "tool_error";
    const callId =
      (typeof msgObj.toolCallId === "string" && msgObj.toolCallId) ||
      (typeof msgObj.source?.callId === "string" && msgObj.source.callId) ||
      (typeof data.callId === "string" && data.callId) ||
      "";
    const name =
      (typeof msgObj.source?.name === "string" ? msgObj.source.name : "") ||
      (toolNameByCallId && callId ? toolNameByCallId.get(callId) || "" : "") ||
      (typeof data.name === "string" ? data.name : "") ||
      "tool";
    const snippet = extractTextFromBlocks(msgObj.content ?? msgObj.text ?? "", {
      skipReasoning: true,
      skipToolCalls: true,
    });
    text = snippet ? `${name}: ${snippet.slice(0, 360)}` : `${name} failed`;
  } else {
    return null;
  }

  const trimmed = text.trim();
  if (!trimmed) return null;
  const recordOut = {
    seq,
    role,
    text:
      trimmed.length > MAX_HISTORY_TEXT_CHARS
        ? `${trimmed.slice(0, MAX_HISTORY_TEXT_CHARS)}…`
        : trimmed,
  };
  if (turn > 0) recordOut.turn = turn;
  if (interrupted) recordOut.interrupted = true;
  return recordOut;
}

export function shouldSkipAutoTurn(context) {
  if (!context || typeof context !== "object") return true;
  if (context.lastAssistantInterrupted) return true;
  const lastText = typeof context.lastAssistantText === "string" ? context.lastAssistantText.trim() : "";
  if (!lastText) return true;
  // Skip trivial ultra-short acknowledgements (e.g. "好的" / "OK") when there was no recent tool activity or question.
  if (
    !context.hasToolActivity &&
    lastText.length <= 4 &&
    !/[?？]/.test(lastText) &&
    /^(ok|done|yes|no|sure|好的|收到|明白|行|嗯|好)[。.!！]?$/i.test(lastText)
  ) {
    return true;
  }
  return false;
}

let rpcCounter = 0;

async function callSessionRpc(method, args, signal, fetcher = globalThis.fetch) {
  if (typeof fetcher !== "function") {
    throw new Error("fetch unavailable");
  }
  const rpcId = `next-prompt-${Date.now()}-${++rpcCounter}`;
  const url = new URL(`api/${method}`, document.baseURI || window.location.href).href;
  const response = await fetcher(url, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "client-request",
      rpcId,
      method,
      payload: { args },
    }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    throw new Error(`${method}: HTTP ${response.status}`);
  }
  const envelope = await response.json();
  if (
    !envelope ||
    typeof envelope !== "object" ||
    envelope.type !== "server-response" ||
    envelope.rpcId !== rpcId ||
    !envelope.result?.ok
  ) {
    throw new Error(`${method}: RPC rejected`);
  }
  return envelope.result.value;
}

export function getFocusMenuOptions(scene = "", copy = getCopy()) {
  const isNonCodeScene =
    scene === "planning_design" ||
    scene === "docs_summary" ||
    scene === "decision" ||
    scene === "general_qa";
  if (isNonCodeScene) {
    return [
      ["deep_dive", copy.focusDeepDive],
      ["alternatives", copy.focusAlternatives],
      ["next_action", copy.focusNextAction],
      ["review_edge", copy.focusReview],
    ];
  }
  return [
    ["verify", copy.focusVerify],
    ["review_edge", copy.focusReview],
    ["commit_release", copy.focusCommit],
    ["alternatives", copy.focusAlternatives],
  ];
}

function isTransientProgressNarration(text) {
  const s = String(text || "").trim();
  if (!s || s.length > 140) return false;
  return /^(?:正在|我先|让我先|稍等|稍候|马上|这就|先帮你看|好的，我先|let me |i'll |checking |running |fetching |looking into |working on )/i.test(
    s,
  );
}

export function selectLayeredMessages(normalized, maxMessages = 8) {
  if (!Array.isArray(normalized) || normalized.length === 0) return [];
  // Drop short mid-turn progress narrations ("正在拉取…稍候片刻") when followed by another
  // assistant message in the same turn so they do not consume dialogue context slots.
  const cleaned = [];
  for (let i = 0; i < normalized.length; i++) {
    const item = normalized[i];
    if (item?.role === "assistant" && isTransientProgressNarration(item.text)) {
      let hasLaterSameTurnAssistant = false;
      for (let j = i + 1; j < normalized.length; j++) {
        if (normalized[j]?.role === "user") break;
        if (normalized[j]?.role === "assistant") {
          hasLaterSameTurnAssistant = true;
          break;
        }
      }
      if (hasLaterSameTurnAssistant) continue;
    }
    cleaned.push(item);
  }
  const source = cleaned.length > 0 ? cleaned : normalized;
  const dialogLimit = Math.max(4, Number(maxMessages) || 8);
  const dialogIndices = [];
  for (let i = 0; i < source.length; i++) {
    const role = source[i]?.role;
    if (role === "user" || role === "assistant") {
      dialogIndices.push(i);
    }
  }
  if (dialogIndices.length === 0) {
    return source.slice(-dialogLimit);
  }
  const keepDialog = new Set(dialogIndices.slice(-dialogLimit));
  const earliestIdx = dialogIndices[Math.max(0, dialogIndices.length - dialogLimit)];
  const toolIndices = [];
  const seenTool = new Set();
  for (let i = source.length - 1; i >= earliestIdx; i--) {
    const item = source[i];
    if (!item || (item.role !== "tool" && item.role !== "tool_error")) continue;
    const key = `${item.role}:${String(item.text || "").slice(0, 80).toLowerCase()}`;
    if (seenTool.has(key)) continue;
    seenTool.add(key);
    toolIndices.push(i);
    if (toolIndices.length >= 6) break;
  }
  const keepAll = new Set([...keepDialog, ...toolIndices]);
  return source.filter((_, idx) => keepAll.has(idx));
}

export async function fetchSessionContext(
  sessionId,
  { maxMessages = 8, fallbackCwd = "", signal, fetcher } = {},
) {
  const projections = await callSessionRpc("session/projections", { sessionId }, signal, fetcher);
  const throughSeq =
    typeof projections?.asOfSeq === "number" &&
    Number.isSafeInteger(projections.asOfSeq) &&
    projections.asOfSeq >= 0
      ? projections.asOfSeq
      : 0;

  const values =
    projections?.values && typeof projections.values === "object" ? projections.values : {};
  const harnessIdentity =
    values.harnessIdentity && typeof values.harnessIdentity === "object"
      ? values.harnessIdentity
      : null;
  const harnessId =
    (typeof harnessIdentity?.id === "string" && harnessIdentity.id.trim()) ||
    (typeof harnessIdentity?.name === "string" && harnessIdentity.name.trim()) ||
    "";
  const title = typeof values.title === "string" ? values.title.trim() : "";
  const rawCwd =
    (typeof values.cwd === "string" && values.cwd.trim()) ||
    (typeof values.workspacePath === "string" && values.workspacePath.trim()) ||
    (typeof fallbackCwd === "string" && fallbackCwd.trim()) ||
    "";
  const workspaceName = rawCwd ? rawCwd.split(/[\\/]/).filter(Boolean).pop() || "" : "";
  const worktreeBranch =
    values.worktreeInfo && typeof values.worktreeInfo === "object" && typeof values.worktreeInfo.branch === "string"
      ? values.worktreeInfo.branch.trim()
      : "";
  const gitBranch =
    (typeof values.gitBranch === "string" && values.gitBranch.trim()) ||
    (typeof values.branch === "string" && values.branch.trim()) ||
    worktreeBranch ||
    "";
  const workspaceContext =
    workspaceName || gitBranch || rawCwd ? { workspaceName, gitBranch, cwd: rawCwd } : null;

  const page = await callSessionRpc(
    "session/page",
    {
      address: { sessionId },
      throughSeq,
      maxMessages: Math.min(60, Math.max(24, maxMessages * 5)),
    },
    signal,
    fetcher,
  );

  const records = Array.isArray(page?.records) ? page.records : [];
  const toolNameByCallId = new Map();
  let lastTurnAborted = false;
  let lastTurnEndSeq = 0;
  const normalized = [];
  for (const record of records) {
    const evt = record?.type === "event" ? record.event : null;
    if (evt && typeof evt === "object") {
      if ((evt.type === "tool/call" || evt.type === "tool/use") && evt.data && typeof evt.data === "object") {
        const cid = typeof evt.data.callId === "string" ? evt.data.callId : "";
        const cname =
          (typeof evt.data.name === "string" && evt.data.name) ||
          (typeof evt.data.toolName === "string" && evt.data.toolName) ||
          "";
        if (cid && cname) toolNameByCallId.set(cid, cname);
      } else if (evt.type === "turn/end" && evt.data && typeof evt.data === "object") {
        const kind = String(evt.data.reason?.kind || "").toLowerCase();
        lastTurnAborted = kind === "aborted" || kind === "interrupted" || kind === "cancelled";
        lastTurnEndSeq = typeof evt.seq === "number" && Number.isFinite(evt.seq) ? evt.seq : lastTurnEndSeq;
      }
    }
    const item = normalizeHistoryRecord(record, toolNameByCallId);
    if (item) normalized.push(item);
  }

  let lastAssistantSeq = 0;
  let lastNonToolRole = null;
  let lastAssistantInterrupted = false;
  let lastAssistantText = "";
  let hasToolActivity = false;
  for (let i = normalized.length - 1; i >= 0; i--) {
    if (normalized[i].role === "tool" || normalized[i].role === "tool_error") {
      hasToolActivity = true;
      continue;
    }
    if (lastNonToolRole === null) {
      lastNonToolRole = normalized[i].role;
      if (normalized[i].role === "assistant") {
        lastAssistantSeq = normalized[i].seq || throughSeq;
        lastAssistantInterrupted =
          Boolean(normalized[i].interrupted) ||
          (lastTurnAborted && (lastTurnEndSeq === 0 || lastTurnEndSeq >= lastAssistantSeq));
        lastAssistantText = normalized[i].text;
      }
      break;
    }
  }

  const messages = selectLayeredMessages(normalized, maxMessages);
  const turnFingerprint = computeTurnFingerprint(messages);

  return {
    throughSeq,
    lastAssistantSeq,
    turnFingerprint,
    lastNonToolRole,
    lastAssistantInterrupted,
    lastAssistantText,
    hasToolActivity,
    harnessId,
    title,
    workspaceContext,
    messages,
  };
}

function findMainConversationElement() {
  const region = document.querySelector('[data-cx-region="conversation"]');
  const scope =
    region ?? (document.querySelector('[data-cx-region="app"]') === null ? document : null);
  if (!scope) return null;
  const candidates = scope.querySelectorAll("[data-conversation-session]");
  for (const el of candidates) {
    if (el.parentElement?.closest("[data-conversation-session]")) continue;
    return el;
  }
  return region ?? null;
}

function readDomConversationSessionId() {
  const host = findMainConversationElement();
  const raw = host?.getAttribute?.("data-conversation-session");
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

function isInsideOwnMount(el) {
  return Boolean(
    el?.closest?.(
      '[data-cx-web-ext-mount="next-prompt"], .cx-np-root, .cx-np-dock-trigger, .cx-np-diag, .cx-np-selection-fab',
    ),
  );
}

function isNestedConversationElement(el) {
  const owner = el?.closest?.("[data-conversation-session]");
  return Boolean(owner && owner.parentElement?.closest("[data-conversation-session]"));
}

function findComposerSeat() {
  const region = document.querySelector('[data-cx-region="conversation"]');
  const scope =
    region ?? (document.querySelector('[data-cx-region="app"]') === null ? document : null);
  if (!scope) return null;

  const seats = scope.querySelectorAll("[data-composer-seat]");
  for (const seat of seats) {
    if (isNestedConversationElement(seat)) continue;
    return seat;
  }
  return seats[0] ?? null;
}

function hasActiveInteractivePrompt() {
  const seat = findComposerSeat();
  if (!seat) return false;
  return Boolean(
    seat.querySelector("[data-approval-key], [data-plan-review-key], [data-question-key]"),
  );
}

function findComposerDockElement() {
  const region = document.querySelector('[data-cx-region="conversation"]');
  const scope =
    region ?? (document.querySelector('[data-cx-region="app"]') === null ? document : null);
  if (!scope) return null;
  const docks = scope.querySelectorAll('[data-cx-region="composer-dock"], [data-composer-dock]');
  for (const dock of docks) {
    if (isNestedConversationElement(dock)) continue;
    return dock;
  }
  return docks[0] ?? null;
}

export function findComposerInput() {
  const seat = findComposerSeat();
  const scopes = [seat, findMainConversationElement()].filter(Boolean);
  const selector = [
    "textarea:not([disabled]):not([readonly])",
    '[contenteditable="true"]:not([aria-disabled="true"])',
    '[role="textbox"][contenteditable]:not([contenteditable="false"]):not([aria-disabled="true"])',
  ].join(", ");

  for (const scope of scopes) {
    const candidates = scope.querySelectorAll(selector);
    for (const el of candidates) {
      if (isInsideOwnMount(el)) continue;
      if (isNestedConversationElement(el)) continue;
      if (el.getAttribute("aria-hidden") === "true") continue;
      return el;
    }
  }
  return null;
}

export function readComposerText(el) {
  if (!el) return "";
  if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
    return typeof el.value === "string" ? el.value : "";
  }
  const raw = typeof el.innerText === "string" ? el.innerText : el.textContent || "";
  return raw.replace(/\u200B/g, "");
}

export function isComposerEmpty(el = findComposerInput()) {
  if (!el) return false;
  return readComposerText(el).trim().length === 0;
}

function isElementFocused(el) {
  if (!el || !document.activeElement) return false;
  return document.activeElement === el || el.contains(document.activeElement);
}

function dispatchInputEvents(el, text) {
  try {
    if (typeof InputEvent === "function") {
      el.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          cancelable: false,
          inputType: "insertText",
          data: text,
        }),
      );
    } else {
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  } catch {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function dispatchSyntheticPaste(el, text) {
  try {
    if (typeof ClipboardEvent === "function" && typeof DataTransfer === "function") {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      const evt = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      el.dispatchEvent(evt);
      return Boolean(evt.defaultPrevented);
    }
  } catch {
    // Fall through to duck-typed Event("paste") for environments restricting ClipboardEvent init.
  }

  try {
    const evt = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(evt, "clipboardData", {
      value: {
        files: [],
        items: [],
        types: ["text/plain"],
        getData: (type) => (type === "text/plain" || type === "text" ? text : ""),
      },
    });
    el.dispatchEvent(evt);
    return Boolean(evt.defaultPrevented);
  } catch {
    return false;
  }
}

export function parsePinnedPrompts(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const seen = new Set();
  const out = [];
  for (const part of raw.split(/\r?\n|\||;;/)) {
    const text = part.replace(/\s+/g, " ").trim().slice(0, 160);
    if (text.length < 2) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= 12) break;
  }
  return out;
}

export function joinAppendedPrompt(existing, addition) {
  const prev = String(existing || "").trim();
  const next = String(addition || "").trim();
  if (!prev) return next;
  if (!next) return prev;
  const cleanPrev = prev.replace(/[，,；;。.\s]+$/, "");
  const isZh = /[\u4e00-\u9fff]/.test(cleanPrev) || /[\u4e00-\u9fff]/.test(next);
  return isZh ? `${cleanPrev}，然后${next}` : `${cleanPrev}, then ${next}`;
}

function buildAppendSuffix(existing, addition) {
  const prev = String(existing || "").trimEnd();
  const next = String(addition || "").trim();
  if (!prev) return next;
  const endsWithPause = /[，,；;]\s*$/.test(prev);
  const isZh = /[\u4e00-\u9fff]/.test(prev) || /[\u4e00-\u9fff]/.test(next);
  if (isZh) {
    return endsWithPause ? `然后${next}` : `，然后${next}`;
  }
  return endsWithPause ? ` then ${next}` : `, then ${next}`;
}

export function fillComposerInput(el, text, { mode = "replace" } = {}) {
  if (!el || typeof text !== "string") return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    try {
      el.focus();
    } catch {
      // ignore
    }
  }

  const existing = readComposerText(el);
  const isAppend = mode === "append" && existing.trim().length > 0;

  if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
    const finalText = isAppend ? joinAppendedPrompt(existing, text) : text;
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement?.prototype
        : window.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, finalText);
    } else {
      el.value = finalText;
    }
    dispatchInputEvents(el, finalText);
    try {
      if (typeof el.setSelectionRange === "function") {
        el.setSelectionRange(finalText.length, finalText.length);
      }
    } catch {
      // ignore
    }
    return true;
  }

  const payloadText = isAppend ? buildAppendSuffix(existing, text) : text;

  // Ensure a valid DOM selection exists inside the contenteditable root before inserting,
  // and emit selectionchange so Lexical syncs its internal $getSelection() before paste runs.
  try {
    const selection = window.getSelection?.();
    if (selection && typeof document.createRange === "function") {
      const range = document.createRange();
      if (isAppend) {
        range.selectNodeContents(el);
        range.collapse(false);
      } else if (existing.trim().length > 0) {
        range.selectNodeContents(el);
      } else {
        const target = el.firstChild ?? el;
        range.setStart(target, 0);
        range.collapse(true);
      }
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    }
  } catch {
    // ignore
  }

  // 1. Primary path for Lexical / rich composers (CodexHost's native PASTE_COMMAND handles text/plain
  // cleanly in a single editor transaction without double insertion or DOM corruption).
  if (dispatchSyntheticPaste(el, payloadText)) {
    return true;
  }

  // 2. Secondary path for other contenteditable editors: track beforeinput preventDefault so we NEVER
  // fall through to direct DOM mutation when an editor intercepts beforeinput asynchronously.
  let beforeInputHandled = false;
  let insertedViaExec = false;
  const onBeforeInput = (evt) => {
    if (evt.defaultPrevented) beforeInputHandled = true;
  };
  el.addEventListener("beforeinput", onBeforeInput, false);
  try {
    if (typeof document.execCommand === "function") {
      insertedViaExec = Boolean(document.execCommand("insertText", false, payloadText));
    }
  } catch {
    insertedViaExec = false;
  } finally {
    el.removeEventListener("beforeinput", onBeforeInput, false);
  }

  if (beforeInputHandled || insertedViaExec) {
    return true;
  }

  // 3. Last-resort fallback for plain contenteditable nodes (e.g. JSDOM / simple hosts).
  const fallbackText = isAppend ? joinAppendedPrompt(existing, text) : text;
  el.textContent = fallbackText;
  dispatchInputEvents(el, fallbackText);

  try {
    const selection = window.getSelection?.();
    if (selection && typeof document.createRange === "function") {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  } catch {
    // ignore
  }
  return true;
}

export function triggerComposerSend(inputEl, { buttonOnly = false } = {}) {
  if (!inputEl) return false;
  const scopes = [
    inputEl.closest?.("form"),
    findComposerSeat(),
    inputEl.parentElement?.parentElement,
  ].filter(Boolean);

  const buttonSelector = [
    "button[data-composer-send]:not([disabled])",
    'button[type="submit"]:not([disabled])',
    'button[aria-label*="send" i]:not([disabled])',
    'button[aria-label*="发送"]:not([disabled])',
  ].join(", ");

  for (const scope of scopes) {
    const buttons = scope.querySelectorAll(buttonSelector);
    for (const btn of buttons) {
      if (isInsideOwnMount(btn)) continue;
      if (btn.getAttribute("aria-disabled") === "true") continue;
      btn.click();
      return true;
    }
  }

  if (buttonOnly) return false;

  const isCoarse = Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const keyEvent = new KeyboardEvent("keydown", {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
    ctrlKey: isCoarse,
    bubbles: true,
    cancelable: true,
  });
  inputEl.dispatchEvent(keyEvent);
  return true;
}

function findComposerCardRect(seat, inputEl) {
  if (!inputEl || typeof inputEl.getBoundingClientRect !== "function") return null;
  const inputRect = inputEl.getBoundingClientRect();
  if (inputRect.width <= 40) return null;

  // Walk up from the actual text input to find its enclosing rounded composer card.
  // Stop as soon as an ancestor jumps significantly further left or right than the input
  // (which indicates we crossed out of the centered composer card into a full-width wrapper).
  let bestRect = inputRect;
  let node = inputEl.parentElement;
  let depth = 0;
  while (node && node !== seat && node !== document.body && depth < 8) {
    if (seat && !seat.contains(node)) break;
    if (typeof node.getBoundingClientRect === "function") {
      const rect = node.getBoundingClientRect();
      const leftJump = inputRect.left - rect.left;
      const rightJump = rect.right - inputRect.right;
      if (leftJump > 72 || rightJump > 180) {
        break;
      }
      if (rect.width >= inputRect.width && leftJump >= -2 && rightJump >= -2) {
        bestRect = rect;
      }
    }
    node = node.parentElement;
    depth += 1;
  }
  return bestRect;
}

function findCenteredComposerColumn(seat, inputEl) {
  if (!seat || !inputEl) return null;
  let node = inputEl;
  while (node && node.parentElement && node.parentElement !== seat) {
    node = node.parentElement;
  }
  if (!node || node === seat || node === inputEl) return null;
  if (
    node.querySelector?.('[data-cx-region="composer-dock"], [data-composer-dock]') ||
    (node.tagName !== "FORM" && node.querySelector?.("form"))
  ) {
    return node;
  }
  return null;
}

function syncMountAlignment(mountContainer, placement) {
  if (!mountContainer || placement !== "above") return;
  const root = mountContainer.querySelector?.(".cx-np-root") ?? mountContainer;
  const seat = findComposerSeat();
  const inputEl = findComposerInput();
  if (!inputEl || typeof mountContainer.getBoundingClientRect !== "function") return;

  const mountRect = mountContainer.getBoundingClientRect();
  // On mobile / narrow viewports, always span 100% cleanly without horizontal offset math.
  if (mountRect.width <= 120) {
    root.style.removeProperty("width");
    root.style.removeProperty("max-width");
    root.style.removeProperty("margin-left");
    return;
  }
  if (mountRect.width <= 520) {
    root.style.marginLeft = "0px";
    root.style.width = "100%";
    root.style.maxWidth = "100%";
    return;
  }

  const cardRect = findComposerCardRect(seat, inputEl);
  if (!cardRect) {
    root.style.removeProperty("width");
    root.style.removeProperty("max-width");
    root.style.removeProperty("margin-left");
    return;
  }

  const deltaLeft = Math.max(0, Math.round(cardRect.left - mountRect.left));
  const targetWidth = Math.round(cardRect.width);
  if (deltaLeft > 2 || targetWidth < mountRect.width - 4) {
    root.style.marginLeft = `${deltaLeft}px`;
    root.style.width = `${targetWidth}px`;
    root.style.maxWidth = `calc(100% - ${deltaLeft}px)`;
  } else {
    root.style.marginLeft = "0px";
    root.style.width = "100%";
    root.style.maxWidth = "100%";
  }
}

function mountSuggestionHost(api, placement) {
  if (placement === "above") {
    const seat = findComposerSeat();
    const inputEl = findComposerInput();
    const centeredColumn = findCenteredComposerColumn(seat, inputEl);
    if (centeredColumn) {
      const mounted = api.dom.mount(centeredColumn, "prepend");
      if (mounted) return { mount: mounted, actualPlacement: "above" };
    }
    if (seat) {
      const mounted = api.dom.mount(seat, "prepend");
      if (mounted) return { mount: mounted, actualPlacement: "above" };
    }
    const formOrBox = inputEl?.closest?.("form") ?? inputEl?.parentElement ?? null;
    if (formOrBox?.parentElement) {
      const mounted = api.dom.mount(formOrBox.parentElement, "prepend");
      if (mounted) return { mount: mounted, actualPlacement: "above" };
    }
  }

  const byRegion = api.dom.mount("composer-dock", "prepend");
  if (byRegion) return { mount: byRegion, actualPlacement: "below" };

  const dock = findComposerDockElement();
  if (dock) {
    const mounted = api.dom.mount(dock, "prepend");
    if (mounted) return { mount: mounted, actualPlacement: "below" };
  }
  return null;
}

function mountDockTriggerHost(api) {
  const byRegion = api.dom.mount("composer-dock", "append");
  if (byRegion) return byRegion;
  const dock = findComposerDockElement();
  if (dock) return api.dom.mount(dock, "append");
  return null;
}

function createCompatSessionSource(signal) {
  const listeners = new Set();
  let current = null;
  let pollTimer = null;
  let disposed = false;

  const notify = (next) => {
    const same =
      current?.id === next?.id &&
      Boolean(current?.running) === Boolean(next?.running) &&
      Boolean(current?.isBlank) === Boolean(next?.isBlank);
    current = next;
    if (!same) {
      for (const fn of listeners) fn(current);
    }
  };

  const poll = async () => {
    if (disposed || signal?.aborted) return;
    const domId = readDomConversationSessionId();
    if (!domId) {
      notify(null);
      return;
    }
    try {
      const result = await callSessionRpc("session/list", { request: { sessionId: domId } }, signal);
      const items = Array.isArray(result?.items) ? result.items : [];
      const row = items.find((item) => item?.sessionId === domId) ?? null;
      if (!row) {
        notify({ id: domId, title: "", isBlank: domId.startsWith("draft-"), running: false });
        return;
      }
      notify({
        id: domId,
        title: typeof row.projections?.values?.title === "string" ? row.projections.values.title : "",
        cwd: typeof row.cwd === "string" ? row.cwd : null,
        isBlank: Boolean(row.blank) || domId.startsWith("draft-"),
        running: Boolean(row.running),
      });
    } catch {
      // Keep last known state on transient failure.
    }
  };

  pollTimer = window.setInterval(() => {
    if (document.visibilityState !== "hidden") void poll();
  }, COMPAT_POLL_INTERVAL_MS);

  void poll();

  return {
    getActive: () => current,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    resync: () => void poll(),
    dispose() {
      disposed = true;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      listeners.clear();
    },
  };
}

function createSparkleIcon(size = 13) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("cx-np-icon");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    "M8 1.6L9.45 5.65L13.5 7.1L9.45 8.55L8 12.6L6.55 8.55L2.5 7.1L6.55 5.65L8 1.6Z",
  );
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createBoltIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("cx-np-icon");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M9.2 1.8L3.8 8.8H7.8L6.8 14.2L12.2 7.2H8.2L9.2 1.8Z");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createRefreshIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M13 8a5 5 0 1 1-1.35-3.42M13 3.2v2.4h-2.4");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createChevronIcon(direction = "right") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "11");
  svg.setAttribute("height", "11");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", direction === "left" ? "M9.8 3.6L5.4 8l4.4 4.4" : "M6.2 3.6L10.6 8l-4.4 4.4");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createSendIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M12.5 3.8v4.4a1.5 1.5 0 0 1-1.5 1.5H4.2M6.8 7.1L4.1 9.7l2.7 2.6");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createCloseIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M4.5 4.5l7 7M11.5 4.5l-7 7");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);
  return svg;
}

function createUndoIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M5.5 4.2L2.8 6.8l2.7 2.6M3.2 6.8h6.1a3.2 3.2 0 1 1 0 6.4H6.8");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createPlusIcon() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M8 3.5v9M3.5 8h9");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);
  return svg;
}

function createStarIcon(filled = false) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", filled ? "currentColor" : "none");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    "M8 2.1l1.75 3.55 3.92.57-2.84 2.76.67 3.9L8 11.04 4.5 12.88l.67-3.9L2.33 6.22l3.92-.57L8 2.1Z",
  );
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.25");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function sleepPollInterval(isCancelled) {
  const delay =
    document.visibilityState === "hidden" ? JOB_POLL_HIDDEN_INTERVAL_MS : JOB_POLL_INTERVAL_MS;
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
      resolve();
    };
    const onVis = () => {
      if (document.visibilityState !== "hidden" || isCancelled()) done();
    };
    const timer = window.setTimeout(done, delay);
    document.addEventListener("visibilitychange", onVis);
  });
}

async function runAsyncBackendJob(
  api,
  startMethod,
  params,
  { isCancelled, onProgress, onPreview, onFallback, onPartial, onScene, maxWaitMs = 65_000 },
) {
  const started = await api.backend.invoke(startMethod, params);
  if (isCancelled()) return { ok: false, reason: "cancelled" };

  // Backwards-compatible fallback if a host/mock returned the direct suggestion result object.
  if (started && typeof started === "object" && Object.hasOwn(started, "ok")) {
    return started;
  }
  if (started?.status === "done") {
    return started.result;
  }

  const jobId = typeof started?.jobId === "string" ? started.jobId : "";
  if (!jobId) {
    return { ok: false, reason: "invalid-job", message: "Backend did not return a job ID" };
  }

  if (typeof started.scene === "string" && started.scene) {
    onScene?.(started.scene);
  }
  if (Array.isArray(started.fallbackSuggestions) && started.fallbackSuggestions.length > 0) {
    onFallback?.(started.fallbackSuggestions);
  }
  if (Array.isArray(started.heuristicPreview) && started.heuristicPreview.length > 0) {
    onPreview?.(started.heuristicPreview);
  }
  if (started.activeProvider) onProgress?.(started.activeProvider);
  const deadline = Date.now() + maxWaitMs;
  let lastPartialKey = "";
  let consecutivePollErrors = 0;

  while (!isCancelled() && Date.now() < deadline) {
    await sleepPollInterval(isCancelled);
    if (isCancelled()) return { ok: false, reason: "cancelled" };

    let polled;
    try {
      polled = await api.backend.invoke("pollSuggest", { jobId });
      consecutivePollErrors = 0;
    } catch (pollErr) {
      consecutivePollErrors += 1;
      if (isCancelled()) return { ok: false, reason: "cancelled" };
      if (consecutivePollErrors >= 3) {
        throw pollErr;
      }
      continue;
    }
    if (isCancelled()) return { ok: false, reason: "cancelled" };
    if (!polled || polled.status === "missing") {
      return { ok: false, reason: "cancelled", message: "Suggestion job expired" };
    }
    if (polled.status === "done") {
      return polled.result;
    }
    if (polled.activeProvider) {
      onProgress?.(polled.activeProvider);
    }
    if (Array.isArray(polled.partialSuggestions) && polled.partialSuggestions.length > 0) {
      const partialKey = polled.partialSuggestions.join("\n");
      if (partialKey !== lastPartialKey) {
        lastPartialKey = partialKey;
        onPartial?.(polled.partialSuggestions);
      }
    }
  }

  if (!isCancelled() && api.backend && typeof api.backend.invoke === "function") {
    void api.backend.invoke("cancel", { jobId }).catch(() => undefined);
  }
  return { ok: false, reason: "timeout", message: "Suggestion timed out" };
}

function renderDiagnosticsSettingsPage(container, signal, api, getSettings, onCacheCleared) {
  let pageDisposed = false;
  const copy = getCopy();

  const root = document.createElement("div");
  root.className = "cx-np-diag";

  const header = document.createElement("div");
  header.className = "cx-np-diag-header";
  const titleEl = document.createElement("div");
  titleEl.className = "cx-np-diag-title";
  titleEl.textContent = copy.diagTitle;
  const subEl = document.createElement("div");
  subEl.className = "cx-np-diag-sub";
  subEl.textContent = copy.diagSubtitle;
  header.append(titleEl, subEl);
  root.appendChild(header);

  const listEl = document.createElement("div");
  listEl.className = "cx-np-diag-list";
  root.appendChild(listEl);

  const metaEl = document.createElement("div");
  metaEl.className = "cx-np-diag-meta";
  root.appendChild(metaEl);

  const scenesEl = document.createElement("div");
  scenesEl.className = "cx-np-diag-scenes";
  root.appendChild(scenesEl);

  const btnRow = document.createElement("div");
  btnRow.className = "cx-np-diag-actions";

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "cx-np-diag-btn";
  refreshBtn.textContent = copy.diagRefresh;

  const testBtn = document.createElement("button");
  testBtn.type = "button";
  testBtn.className = "cx-np-diag-btn cx-np-diag-btn--primary";
  testBtn.textContent = copy.diagTest;

  const clearCacheBtn = document.createElement("button");
  clearCacheBtn.type = "button";
  clearCacheBtn.className = "cx-np-diag-btn";
  clearCacheBtn.textContent = copy.diagClearCache;

  const clearStatsBtn = document.createElement("button");
  clearStatsBtn.type = "button";
  clearStatsBtn.className = "cx-np-diag-btn";
  clearStatsBtn.textContent = copy.diagClearStats;

  const clearMutedBtn = document.createElement("button");
  clearMutedBtn.type = "button";
  clearMutedBtn.className = "cx-np-diag-btn";
  clearMutedBtn.textContent = copy.diagClearMuted;

  const resetCooldownBtn = document.createElement("button");
  resetCooldownBtn.type = "button";
  resetCooldownBtn.className = "cx-np-diag-btn";
  resetCooldownBtn.textContent = copy.diagResetCooldown;

  btnRow.append(testBtn, refreshBtn, resetCooldownBtn, clearCacheBtn, clearStatsBtn, clearMutedBtn);
  root.appendChild(btnRow);

  const testOutputEl = document.createElement("div");
  testOutputEl.className = "cx-np-diag-output";
  root.appendChild(testOutputEl);

  const errorsBoxEl = document.createElement("div");
  errorsBoxEl.className = "cx-np-diag-errors";
  root.appendChild(errorsBoxEl);

  container.textContent = "";
  container.appendChild(root);

  const runLiveTest = async (overrideProvider = "", triggerBtn = testBtn) => {
    if (!api.backend?.invoke || triggerBtn.disabled) return;
    const origText = triggerBtn.textContent;
    triggerBtn.disabled = true;
    triggerBtn.textContent = copy.diagTesting;
    testOutputEl.textContent = "";
    try {
      const currentSettings = getSettings();
      const timeoutSec = Number(currentSettings.timeoutSec) || 30;
      const res = await runAsyncBackendJob(
        api,
        "startTestSuggest",
        {
          provider: overrideProvider || currentSettings.provider,
          modelOverride: currentSettings.modelOverride,
          localEndpointUrl: currentSettings.localEndpointUrl,
          localEndpointModel: currentSettings.localEndpointModel,
          localEndpointApiKey: currentSettings.localEndpointApiKey,
          replyStyle: currentSettings.replyStyle,
          customGuidance: currentSettings.customGuidance,
          timeoutSec,
          locale: getUiLocale(),
        },
        {
          isCancelled: () => pageDisposed || Boolean(signal?.aborted),
          maxWaitMs: (timeoutSec + 10) * 1000,
        },
      );
      if (pageDisposed || signal?.aborted) return;
      if (res?.ok && Array.isArray(res.suggestions)) {
        const sec = res.elapsedMs ? (res.elapsedMs / 1000).toFixed(1) : "";
        const heading = document.createElement("div");
        heading.className = "cx-np-diag-out-head";
        heading.textContent = copy.viaProvider(res.provider || overrideProvider || "cli", sec);
        testOutputEl.appendChild(heading);

        const pillsWrap = document.createElement("div");
        pillsWrap.className = "cx-np-diag-pills";
        for (const text of res.suggestions) {
          const pill = document.createElement("span");
          pill.className = "cx-np-diag-pill";
          pill.textContent = text;
          pillsWrap.appendChild(pill);
        }
        testOutputEl.appendChild(pillsWrap);
      } else {
        testOutputEl.textContent = `${copy.diagTestFailed}${overrideProvider ? ` (${overrideProvider})` : ""}: ${res?.message || res?.reason || "unknown"}`;
      }
      await refresh();
    } catch (error) {
      if (!pageDisposed && !signal?.aborted) {
        testOutputEl.textContent = `${copy.diagTestFailed}: ${error instanceof Error ? error.message : String(error)}`;
      }
    } finally {
      if (!pageDisposed && !signal?.aborted) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    }
  };

  const refresh = async () => {
    if (pageDisposed || signal?.aborted || !api.backend?.invoke) return;
    try {
      const currentSettings = getSettings();
      const probe = await api.backend.invoke("probeProviders", {
        localEndpointUrl: currentSettings.localEndpointUrl,
      });
      if (pageDisposed || signal?.aborted) return;
      listEl.textContent = "";
      const providers = probe?.providers && typeof probe.providers === "object" ? probe.providers : {};
      const providerMetrics = probe?.stats?.providerMetrics || {};

      for (const name of ALL_DIAG_PROVIDERS) {
        const info = providers[name] || {};
        const metrics = providerMetrics[name] || null;
        const row = document.createElement("div");
        row.className = "cx-np-diag-row";

        const left = document.createElement("div");
        left.className = "cx-np-diag-provider";
        const nameSpan = document.createElement("span");
        nameSpan.className = "cx-np-diag-name";
        const metricParts = [name];
        if (metrics?.avgLatencyMs > 0) {
          metricParts.push(copy.diagAvgLatency((metrics.avgLatencyMs / 1000).toFixed(1)));
        }
        if (metrics && (metrics.okCount > 0 || metrics.failCount > 0)) {
          const total = (Number(metrics.okCount) || 0) + (Number(metrics.failCount) || 0);
          const rate =
            typeof metrics.successRate === "number"
              ? metrics.successRate
              : total > 0
                ? Math.round(((Number(metrics.okCount) || 0) / total) * 100)
                : 0;
          metricParts.push(copy.diagSuccessRate(rate));
        }
        nameSpan.textContent = metricParts.join(" · ");
        const pathSpan = document.createElement("span");
        pathSpan.className = "cx-np-diag-path";
        pathSpan.textContent = info.binary || "—";
        left.append(nameSpan, pathSpan);

        const right = document.createElement("div");
        right.className = "cx-np-diag-row-right";

        const badge = document.createElement("span");
        badge.className = "cx-np-diag-badge";
        const cdSec = Math.ceil((Number(info.cooldownMsRemaining) || 0) / 1000);
        if (name === "local-http") {
          badge.dataset.tone = info.configured ? "ok" : "muted";
          badge.textContent = info.configured ? copy.diagConfigured : copy.diagUnconfigured;
        } else if (!info.installed) {
          badge.dataset.tone = "muted";
          badge.textContent = copy.diagMissing;
        } else if (cdSec > 0) {
          badge.dataset.tone = "warn";
          badge.textContent = copy.diagCooldown(cdSec);
        } else {
          badge.dataset.tone = "ok";
          badge.textContent = copy.diagInstalled;
        }
        right.appendChild(badge);

        if (info.installed || name === "local-http") {
          const oneBtn = document.createElement("button");
          oneBtn.type = "button";
          oneBtn.className = "cx-np-diag-mini-btn";
          oneBtn.dataset.provider = name;
          oneBtn.textContent = copy.diagTestOne;
          oneBtn.addEventListener("click", () => void runLiveTest(name, oneBtn));
          right.appendChild(oneBtn);
        }

        row.append(left, right);
        listEl.appendChild(row);
      }

      const metaParts = [copy.diagCacheLabel(Number(probe?.cacheEntries) || 0)];
      if (probe?.stats && Number(probe.stats.todayCalls) > 0) {
        metaParts.push(copy.diagTodayCalls(Number(probe.stats.todayCalls)));
      }
      if (probe?.stats && Number(probe.stats.acceptedCount) > 0) {
        metaParts.push(
          copy.diagStatsLabel(
            Number(probe.stats.acceptedCount) || 0,
            Number(probe.stats.firstPickRate) || 0,
          ),
        );
      }
      if (probe?.stats) {
        const topIntents = Array.isArray(probe.stats.topIntents) ? probe.stats.topIntents : [];
        const brevity = probe.stats.learnedBrevity || "balanced";
        if (topIntents.length > 0 || brevity !== "balanced") {
          const brevityLabel =
            brevity === "short"
              ? copy.diagBrevityShort
              : brevity === "detailed"
                ? copy.diagBrevityDetailed
                : copy.diagBrevityBalanced;
          const intentNames = topIntents.map((k) => copy.diagIntentLabels?.[k] || k).join(" / ");
          metaParts.push(
            `${copy.diagLearnedPrefix}：${brevityLabel}${intentNames ? ` · ${intentNames}` : ""}`,
          );
        }
      }
      if (Number(probe?.mutedCount) > 0) {
        metaParts.push(copy.diagMutedLabel(Number(probe.mutedCount)));
      }
      metaEl.textContent = metaParts.join(" · ");

      scenesEl.textContent = "";
      const sceneMetrics = probe?.stats?.sceneMetrics && typeof probe.stats.sceneMetrics === "object"
        ? probe.stats.sceneMetrics
        : {};
      const sceneEntries = Object.entries(sceneMetrics).filter(([, m]) => Number(m?.accepted) > 0);
      if (sceneEntries.length > 0) {
        const scTitle = document.createElement("span");
        scTitle.className = "cx-np-diag-scene-label";
        scTitle.textContent = `${copy.diagSceneTitle}：`;
        scenesEl.appendChild(scTitle);
        for (const [sceneKey, m] of sceneEntries) {
          const chip = document.createElement("span");
          chip.className = "cx-np-diag-scene-chip";
          const label = copy.diagSceneLabels?.[sceneKey] || sceneKey;
          chip.textContent = `${label} ${m.accepted} · Top1 ${m.firstPickRate}%`;
          scenesEl.appendChild(chip);
        }
      }

      errorsBoxEl.textContent = "";
      const recentErrors = Array.isArray(probe?.stats?.recentErrors) ? probe.stats.recentErrors : [];
      if (recentErrors.length > 0) {
        const errTitle = document.createElement("div");
        errTitle.className = "cx-np-diag-err-title";
        errTitle.textContent = copy.diagRecentErrors;
        errorsBoxEl.appendChild(errTitle);
        for (const err of recentErrors) {
          const item = document.createElement("div");
          item.className = "cx-np-diag-err-item";
          item.textContent = `[${err.provider}] ${err.reason}${err.message ? `: ${err.message}` : ""}`;
          errorsBoxEl.appendChild(item);
        }
      }
    } catch {
      // ignore transient probe errors
    }
  };

  refreshBtn.addEventListener("click", () => void refresh());
  clearCacheBtn.addEventListener("click", async () => {
    if (!api.backend?.invoke) return;
    await api.backend.invoke("clearCache", {}).catch(() => undefined);
    onCacheCleared?.();
    await refresh();
  });
  clearStatsBtn.addEventListener("click", async () => {
    if (!api.backend?.invoke) return;
    await api.backend.invoke("clearStats", {}).catch(() => undefined);
    await refresh();
  });
  clearMutedBtn.addEventListener("click", async () => {
    if (!api.backend?.invoke) return;
    await api.backend.invoke("clearMutedSessions", {}).catch(() => undefined);
    onCacheCleared?.({ unmutedAll: true });
    await refresh();
  });
  resetCooldownBtn.addEventListener("click", async () => {
    if (!api.backend?.invoke) return;
    await api.backend.invoke("resetCooldowns", {}).catch(() => undefined);
    await refresh();
  });
  testBtn.addEventListener("click", () => void runLiveTest("", testBtn));

  void refresh();

  const dispose = () => {
    pageDisposed = true;
    container.textContent = "";
  };
  signal?.addEventListener?.("abort", dispose, { once: true });
  return dispose;
}

export function activate(api) {
  let settings = normalizeSettings(null);
  let disposed = false;
  let activeMount = null;
  let mountedPlacement = null;
  let triggerMount = null;
  let domThrottleTimer = null;
  let settleTimer = null;
  let postSwitchRenderTimer = null;
  let loadingTickTimer = null;
  let progressivePreviewTimer = null;
  let popoverTimer = null;
  let activeFetchController = null;
  let requestToken = 0;

  const hasNativeSession = Boolean(api.session && typeof api.session.getActive === "function");
  const compatSession = hasNativeSession ? null : createCompatSessionSource(api.signal);
  const sessionSource = hasNativeSession ? api.session : compatSession;

  let currentSession = sessionSource?.getActive?.() ?? null;
  const sessionRunningState = new Map();
  const lastTreeUpdatedAtBySession = new Map();
  const lastSeenSeqBySession = new Map();
  const lastSeenFingerprintBySession = new Map();
  const seenObservedKeysBySession = new Map();
  const maxObservedTurnBySession = new Map();
  // Tracks in-flight background jobs by sessionId so switching away does NOT cancel them.
  const pendingJobsBySession = new Map();
  // Sessions whose in-flight generation was superseded by another session while user was away.
  const needsResumeSessions = new Set();
  let deferredTurnSessionId = null;
  let lazyPendingSessionId = null;
  let sessionSwitchedAt = Date.now();
  let lastSendAt = 0;
  let justFilledUntil = 0;
  let isTouchSwiping = false;
  let deferredAiUpgrade = null;
  let activePopoverCleanup = null;
  let appendModeSessionId = null;
  let suppressOwnInputEvent = false;
  let openMenuType = null; // null | "focus" | "pins"
  let activeMenuCleanup = null;
  let persistedPins = [];
  let workspacePinsMap = {}; // workspaceName -> string[]
  let workspaceGuidanceMap = {}; // workspaceName -> string
  const mutedSessions = new Set();
  // Session-level batch history for zero-cost undo after clicking ↻ refresh
  const batchHistoryBySession = new Map(); // sessionId -> { items: Batch[], cursor: number }
  let selectionFabEl = null;
  let selectionTimer = null;
  let activeSelectionText = "";
  let cachedWorkspaceNameBySession = new Map();

  function getActiveWorkspaceName() {
    const rawCwd = typeof currentSession?.cwd === "string" ? currentSession.cwd.trim() : "";
    if (rawCwd) {
      const name = rawCwd.split(/[\\/]/).filter(Boolean).pop() || "";
      if (name) return name;
    }
    return (currentSession?.id && cachedWorkspaceNameBySession.get(currentSession.id)) || "";
  }

  function getProjectPins(ws = getActiveWorkspaceName()) {
    if (!ws || !workspacePinsMap || typeof workspacePinsMap !== "object") return [];
    const list = workspacePinsMap[ws];
    return Array.isArray(list) ? list : [];
  }

  function getMergedPinnedPrompts() {
    const seen = new Set();
    const out = [];
    const ws = getActiveWorkspaceName();
    for (const text of getProjectPins(ws)) {
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text, persisted: true, scope: "workspace", workspaceName: ws });
    }
    for (const text of [...persistedPins, ...parsePinnedPrompts(settings.pinnedPrompts)]) {
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        text,
        persisted: persistedPins.some((p) => p.toLowerCase() === key),
        scope: "global",
        workspaceName: "",
      });
    }
    return out;
  }

  function isTextPinned(text, { scope = "any" } = {}) {
    if (!text) return false;
    const key = text.trim().toLowerCase();
    const inGlobal = persistedPins.some((p) => p.toLowerCase() === key);
    const inProject = getProjectPins().some((p) => p.toLowerCase() === key);
    if (scope === "global") return inGlobal;
    if (scope === "workspace") return inProject;
    return inGlobal || inProject;
  }

  function syncPrefsFromResponse(res) {
    if (!res || typeof res !== "object") return;
    if (Array.isArray(res.pinnedPrompts)) persistedPins = res.pinnedPrompts;
    if (res.workspacePins && typeof res.workspacePins === "object") workspacePinsMap = res.workspacePins;
    if (res.workspaceGuidance && typeof res.workspaceGuidance === "object") {
      workspaceGuidanceMap = res.workspaceGuidance;
    }
    if (Array.isArray(res.mutedSessions)) {
      mutedSessions.clear();
      for (const id of res.mutedSessions) mutedSessions.add(id);
    }
  }

  async function togglePinPrompt(text, workspaceName = "") {
    if (!text || !api.backend?.invoke) return;
    try {
      const res = await api.backend.invoke("togglePin", { text, workspaceName });
      syncPrefsFromResponse(res);
      render();
    } catch {
      // ignore
    }
  }

  async function saveWorkspaceGuidance(workspaceName, guidance) {
    if (!workspaceName || !api.backend?.invoke) return;
    try {
      const res = await api.backend.invoke("setWorkspaceGuidance", { workspaceName, guidance });
      syncPrefsFromResponse(res);
    } catch {
      // ignore
    }
  }

  function pushBatchHistory(sessionId, batch) {
    if (!sessionId || !batch || !Array.isArray(batch.suggestions) || batch.suggestions.length === 0) return;
    const record = batchHistoryBySession.get(sessionId) || { items: [], cursor: -1 };
    const sig = batch.suggestions.join("\n");
    const current = record.cursor >= 0 ? record.items[record.cursor] : null;
    if (current && current.suggestions.join("\n") === sig) return;
    // Truncate forward tail if user navigated back then generated a new batch
    if (record.cursor >= 0 && record.cursor < record.items.length - 1) {
      record.items = record.items.slice(0, record.cursor + 1);
    }
    record.items.push({
      suggestions: [...batch.suggestions],
      provider: batch.provider || "",
      scene: batch.scene || "",
      elapsedMs: Number(batch.elapsedMs) || 0,
      fallback: Boolean(batch.fallback),
      seq: Number(batch.seq) || 0,
    });
    if (record.items.length > 3) {
      record.items.splice(0, record.items.length - 3);
    }
    record.cursor = record.items.length - 1;
    batchHistoryBySession.set(sessionId, record);
  }

  function canRestorePrevBatch(sessionId) {
    if (!sessionId) return false;
    const record = batchHistoryBySession.get(sessionId);
    return Boolean(record && record.cursor > 0 && record.items.length > 1);
  }

  function restorePrevBatch() {
    const sid = currentSession?.id;
    if (!sid || !canRestorePrevBatch(sid)) return false;
    const record = batchHistoryBySession.get(sid);
    record.cursor -= 1;
    const prev = record.items[record.cursor];
    if (!prev || !prev.suggestions?.length) return false;
    uiState = createUiState({
      sessionId: sid,
      status: "ready",
      suggestions: [...prev.suggestions],
      activeIndex: 0,
      provider: prev.provider,
      scene: prev.scene,
      elapsedMs: prev.elapsedMs,
      fallback: prev.fallback,
      seq: prev.seq,
    });
    setCacheEntry(sid, {
      seq: prev.seq,
      suggestions: [...prev.suggestions],
      activeIndex: 0,
      provider: prev.provider,
      scene: prev.scene,
      elapsedMs: prev.elapsedMs,
      fallback: prev.fallback,
      dismissed: false,
    });
    render();
    return true;
  }

  function hideSelectionFab() {
    if (selectionTimer !== null) {
      window.clearTimeout(selectionTimer);
      selectionTimer = null;
    }
    if (selectionFabEl) {
      selectionFabEl.remove();
      selectionFabEl = null;
    }
  }

  function readValidConversationSelection() {
    if (typeof window.getSelection !== "function") return null;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const text = String(sel.toString() || "").replace(/\s+/g, " ").trim();
    if (text.length < 4 || text.length > 800) return null;
    const anchorEl =
      sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement || null;
    const focusEl =
      sel.focusNode?.nodeType === 1 ? sel.focusNode : sel.focusNode?.parentElement || null;
    if (!anchorEl || !focusEl) return null;
    if (isInsideOwnMount(anchorEl) || isInsideOwnMount(focusEl)) return null;
    const seat = findComposerSeat();
    if (seat && (seat.contains(anchorEl) || seat.contains(focusEl))) return null;
    const conv = findMainConversationElement();
    if (conv && !conv.contains(anchorEl) && !conv.contains(focusEl)) return null;
    let rect = null;
    try {
      const range = sel.getRangeAt(0);
      const r = range.getBoundingClientRect?.();
      if (r && (r.width > 0 || r.height > 0)) rect = r;
    } catch {
      rect = null;
    }
    return { text, rect };
  }

  function refreshSelectionFab() {
    selectionTimer = null;
    if (disposed || api.signal?.aborted) {
      hideSelectionFab();
      return;
    }
    if (!currentSession?.id || currentSession.isBlank || currentSession.running || hasActiveInteractivePrompt()) {
      activeSelectionText = "";
      hideSelectionFab();
      return;
    }
    const info = readValidConversationSelection();
    if (!info) {
      activeSelectionText = "";
      hideSelectionFab();
      return;
    }
    activeSelectionText = info.text;
    hideSelectionFab();

    const copy = getCopy();
    const fab = document.createElement("button");
    fab.type = "button";
    fab.className = "cx-np-selection-fab";
    fab.title = copy.selectionFabTitle;
    fab.setAttribute("aria-label", copy.selectionFabTitle);
    fab.appendChild(createSparkleIcon(11));
    const lbl = document.createElement("span");
    lbl.textContent = copy.selectionFab;
    fab.appendChild(lbl);

    if (info.rect) {
      const top = Math.max(8, Math.round(info.rect.top - 32));
      const left = Math.max(8, Math.min(window.innerWidth - 96, Math.round(info.rect.right - 24)));
      fab.style.top = `${top}px`;
      fab.style.left = `${left}px`;
    } else {
      fab.style.bottom = "84px";
      fab.style.right = "24px";
    }

    fab.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    fab.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const excerpt = activeSelectionText;
      hideSelectionFab();
      if (!excerpt) return;
      void generateSuggestionsForActive({
        forceRefresh: true,
        manual: true,
        selectedText: excerpt,
      });
    });

    document.body.appendChild(fab);
    selectionFabEl = fab;
  }

  function scheduleSelectionCheck() {
    if (disposed || api.signal?.aborted) return;
    if (selectionTimer !== null) window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(refreshSelectionFab, 80);
  }

  async function setSessionMutedState(sessionId, muted) {
    if (!sessionId) return;
    if (muted) mutedSessions.add(sessionId);
    else mutedSessions.delete(sessionId);
    if (api.backend?.invoke) {
      try {
        const res = await api.backend.invoke("setSessionMuted", { sessionId, muted });
        if (Array.isArray(res?.mutedSessions)) {
          mutedSessions.clear();
          for (const id of res.mutedSessions) mutedSessions.add(id);
        }
      } catch {
        // ignore
      }
    }
    if (muted && uiState.sessionId === sessionId) {
      dismissActiveBar({ focusComposer: false });
    } else {
      unmountManualTrigger();
      render();
    }
  }

  async function loadPersistedPrefs() {
    if (!api.backend?.invoke) return;
    try {
      const res = await api.backend.invoke("getPrefs", {});
      if (disposed || api.signal?.aborted) return;
      syncPrefsFromResponse(res);
      unmountManualTrigger();
      render();
    } catch {
      // ignore
    }
  }

  function closeFloatingMenus() {
    openMenuType = null;
    if (typeof activeMenuCleanup === "function") {
      const fn = activeMenuCleanup;
      activeMenuCleanup = null;
      try {
        fn();
      } catch {
        // ignore
      }
    }
  }

  if (currentSession?.id) {
    sessionRunningState.set(currentSession.id, Boolean(currentSession.running));
  }

  // LRU-bounded cache: sessionId -> { seq, suggestions, activeIndex, provider, scene, elapsedMs, fallback, dismissed }
  const suggestionCache = new Map();
  // Session-level anti-repetition memory: sessionId -> string[] (recently shown/dismissed prompts)
  const recentExcludedBySession = new Map();

  function rememberExcludedSuggestions(sessionId, items) {
    if (!sessionId || !Array.isArray(items) || items.length === 0) return;
    const existing = recentExcludedBySession.get(sessionId) || [];
    const seen = new Set(existing.map((s) => s.toLowerCase()));
    for (const raw of items) {
      if (typeof raw !== "string") continue;
      const text = raw.trim();
      if (text.length < 2) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      existing.push(text);
    }
    if (existing.length > 8) {
      existing.splice(0, existing.length - 8);
    }
    recentExcludedBySession.set(sessionId, existing);
  }

  function buildExcludeList(sessionId, { includeCurrent = false, maxItems = 6 } = {}) {
    const out = [];
    const seen = new Set();
    const add = (text) => {
      if (typeof text !== "string") return;
      const cleaned = text.trim();
      if (cleaned.length < 2) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(cleaned);
    };
    if (includeCurrent && uiState.sessionId === sessionId && Array.isArray(uiState.suggestions)) {
      for (const s of uiState.suggestions) add(s);
    }
    const recent = recentExcludedBySession.get(sessionId) || [];
    for (let i = recent.length - 1; i >= 0 && out.length < maxItems; i--) {
      add(recent[i]);
    }
    return out.slice(0, maxItems);
  }

  function createUiState(overrides = {}) {
    return {
      sessionId: currentSession?.id ?? null,
      status: "idle", // "idle" | "loading" | "ready" | "error"
      suggestions: [],
      activeIndex: 0,
      provider: "",
      activeProvider: "",
      scene: "",
      draftMode: false,
      draftSource: "",
      selectionMode: false,
      selectionSource: "",
      elapsedMs: 0,
      fallback: false,
      refining: false,
      slideDir: "",
      loadingStartedAt: 0,
      seq: 0,
      turnFingerprint: "",
      errorReason: "",
      errorMessage: "",
      errorSummary: "",
      dismissed: false,
      ...overrides,
    };
  }

  let uiState = createUiState();

  function isDraftModeAligned(inputEl = findComposerInput()) {
    if (!uiState.draftMode || !uiState.draftSource) return false;
    return readComposerText(inputEl).trim() === uiState.draftSource;
  }

  function dismissActiveBar({ focusComposer = false } = {}) {
    if (uiState.status === "ready" && uiState.suggestions.length > 0) {
      const idx = Math.max(0, Math.min(uiState.suggestions.length - 1, uiState.activeIndex || 0));
      recordUserFeedback("dismiss", uiState.suggestions[idx] || "", idx);
      if (uiState.sessionId && !uiState.draftMode) {
        rememberExcludedSuggestions(uiState.sessionId, uiState.suggestions);
      }
    }
    const sid = uiState.sessionId;
    const inFlight = sid ? pendingJobsBySession.get(sid) : null;
    if (inFlight && (uiState.status === "loading" || uiState.refining)) {
      inFlight.aborted = true;
      clearPendingWork({ cancelBackend: true, sessionId: sid });
    }
    uiState.dismissed = true;
    uiState.refining = false;
    uiState.draftMode = false;
    uiState.draftSource = "";
    uiState.selectionMode = false;
    uiState.selectionSource = "";
    appendModeSessionId = null;
    closeFloatingMenus();
    deferredTurnSessionId = null;
    deferredAiUpgrade = null;
    if (sid && suggestionCache.has(sid)) {
      suggestionCache.get(sid).dismissed = true;
    }
    render();
    if (focusComposer) {
      findComposerInput()?.focus?.();
    }
  }

  function recordUserFeedback(action, text = "", index = 0) {
    if (!settings.enablePreferenceLearning) return;
    if (!api.backend || typeof api.backend.invoke !== "function") return;
    const workspaceName = getActiveWorkspaceName();
    void api.backend
      .invoke("recordFeedback", {
        enabled: settings.enablePreferenceLearning,
        action,
        index,
        text: typeof text === "string" ? text.slice(0, 80) : "",
        textLength: typeof text === "string" ? text.length : 0,
        workspaceName,
        scene: uiState.scene || "",
        provider: uiState.provider || "",
        fallback: Boolean(uiState.fallback),
      })
      .catch(() => undefined);
  }

  function cycleSuggestion(delta = 1, { animate = true } = {}) {
    if (uiState.status !== "ready" || uiState.suggestions.length <= 1) return false;
    const len = uiState.suggestions.length;
    uiState.activeIndex = ((uiState.activeIndex % len) + len + delta) % len;
    uiState.slideDir = animate ? (delta > 0 ? "next" : "prev") : "";
    if (uiState.sessionId && suggestionCache.has(uiState.sessionId)) {
      suggestionCache.get(uiState.sessionId).activeIndex = uiState.activeIndex;
    }
    render();
    return true;
  }

  function setCacheEntry(sessionId, entry) {
    if (!sessionId) return;
    if (suggestionCache.has(sessionId)) suggestionCache.delete(sessionId);
    suggestionCache.set(sessionId, entry);
    while (suggestionCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = suggestionCache.keys().next().value;
      suggestionCache.delete(oldestKey);
    }
  }

  function stopLoadingTimer() {
    if (loadingTickTimer !== null) {
      window.clearInterval(loadingTickTimer);
      loadingTickTimer = null;
    }
  }

  function stopPreviewAndPopoverTimers() {
    if (progressivePreviewTimer !== null) {
      window.clearTimeout(progressivePreviewTimer);
      progressivePreviewTimer = null;
    }
    if (popoverTimer !== null) {
      window.clearTimeout(popoverTimer);
      popoverTimer = null;
    }
    if (typeof activePopoverCleanup === "function") {
      try {
        activePopoverCleanup();
      } catch {
        // ignore
      }
      activePopoverCleanup = null;
    }
  }

  function clearPendingWork({ cancelBackend = false, sessionId = null } = {}) {
    requestToken += 1;
    stopLoadingTimer();
    stopPreviewAndPopoverTimers();
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (postSwitchRenderTimer !== null) {
      window.clearTimeout(postSwitchRenderTimer);
      postSwitchRenderTimer = null;
    }
    if (activeFetchController) {
      try {
        activeFetchController.abort();
      } catch {
        // ignore
      }
      activeFetchController = null;
    }
    if (cancelBackend) {
      if (sessionId) {
        pendingJobsBySession.delete(sessionId);
      } else {
        pendingJobsBySession.clear();
      }
      if (api.backend && typeof api.backend.invoke === "function") {
        void api.backend
          .invoke("cancel", sessionId ? { sessionId } : {})
          .catch(() => undefined);
      }
    }
  }

  function unmountBar() {
    stopLoadingTimer();
    closeFloatingMenus();
    if (typeof activePopoverCleanup === "function") {
      try {
        activePopoverCleanup();
      } catch {
        // ignore
      }
      activePopoverCleanup = null;
    }
    isTouchSwiping = false;
    if (activeMount) {
      try {
        activeMount.dispose();
      } catch {
        // ignore
      }
      activeMount = null;
      mountedPlacement = null;
    }
  }

  function unmountManualTrigger() {
    if (triggerMount) {
      try {
        triggerMount.dispose();
      } catch {
        // ignore
      }
      triggerMount = null;
    }
  }

  function shouldShowBar() {
    if (disposed || api.signal?.aborted) return false;
    if (Date.now() < justFilledUntil && appendModeSessionId !== currentSession?.id) return false;
    if (!currentSession || !currentSession.id || currentSession.isBlank || currentSession.running) {
      return false;
    }
    if (uiState.sessionId !== currentSession.id) return false;
    if (uiState.dismissed) return false;
    if (uiState.status === "idle") return false;
    if (hasActiveInteractivePrompt()) return false;
    const inAppendMode = appendModeSessionId === currentSession.id;
    const inDraftMode = isDraftModeAligned();
    if (!inAppendMode && !inDraftMode && !isComposerEmpty()) return false;
    return true;
  }

  function shouldShowManualTrigger() {
    if (disposed || api.signal?.aborted) return false;
    if (Date.now() < justFilledUntil) return false;
    if (!settings.showManualTrigger) return false;
    if (!currentSession || !currentSession.id || currentSession.isBlank || currentSession.running) {
      return false;
    }
    if (shouldShowBar()) return false;
    if (hasActiveInteractivePrompt()) return false;
    const inputEl = findComposerInput();
    if (!inputEl) return false;
    const draftLen = readComposerText(inputEl).trim().length;
    return draftLen === 0 || draftLen >= 2;
  }

  function renderManualTrigger() {
    if (!shouldShowManualTrigger()) {
      unmountManualTrigger();
      return;
    }
    const inputEl = findComposerInput();
    const draftText = readComposerText(inputEl).trim();
    const isDraftTrigger = draftText.length >= 2;
    const isMuted = Boolean(currentSession?.id && mutedSessions.has(currentSession.id));
    if (
      triggerMount &&
      triggerMount.container?.isConnected &&
      triggerMount.container.dataset.cxNpMuted === String(isMuted) &&
      triggerMount.container.dataset.cxNpDraft === String(isDraftTrigger)
    ) {
      return;
    }
    unmountManualTrigger();

    const mounted = mountDockTriggerHost(api);
    if (!mounted) return;
    triggerMount = mounted;
    triggerMount.container.dataset.cxNpRole = "trigger";
    triggerMount.container.dataset.cxNpMuted = String(isMuted);
    triggerMount.container.dataset.cxNpDraft = String(isDraftTrigger);

    const copy = getCopy();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = isDraftTrigger
      ? "cx-np-dock-trigger cx-np-dock-trigger--draft"
      : isMuted
        ? "cx-np-dock-trigger cx-np-dock-trigger--muted"
        : "cx-np-dock-trigger";
    const label = isDraftTrigger
      ? copy.manualTriggerDraft
      : isMuted
        ? copy.manualTriggerMuted
        : copy.manualTrigger;
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.appendChild(createSparkleIcon(12));
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeFloatingMenus();
      const liveDraft = readComposerText(findComposerInput()).trim();
      if (!liveDraft && currentSession?.id && mutedSessions.has(currentSession.id)) {
        void setSessionMutedState(currentSession.id, false);
      }
      void generateSuggestionsForActive({
        forceRefresh: Boolean(liveDraft),
        manual: true,
        draftText: liveDraft,
      });
    });
    btn.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openDockPinsMenu(triggerMount.container);
    });

    triggerMount.container.textContent = "";
    triggerMount.container.appendChild(btn);
  }

  function buildPinsMenuElement({ includeActivePin = false } = {}) {
    const copy = getCopy();
    const ws = getActiveWorkspaceName();
    const menu = document.createElement("div");
    menu.className = "cx-np-menu cx-np-menu--pins";
    menu.setAttribute("role", "menu");

    const header = document.createElement("div");
    header.className = "cx-np-menu-title";
    header.textContent = copy.pinsTitle;
    menu.appendChild(header);

    if (includeActivePin && uiState.status === "ready" && uiState.suggestions.length > 0) {
      const activeIdx = Math.max(0, Math.min(uiState.suggestions.length - 1, uiState.activeIndex || 0));
      const activeText = uiState.suggestions[activeIdx];
      if (ws) {
        const pinnedInWs = isTextPinned(activeText, { scope: "workspace" });
        const wsPinBtn = document.createElement("button");
        wsPinBtn.type = "button";
        wsPinBtn.className = "cx-np-menu-item cx-np-menu-item--accent";
        wsPinBtn.dataset.pinScope = "workspace";
        wsPinBtn.textContent = pinnedInWs ? copy.unpinProject(ws) : copy.pinProject(ws);
        wsPinBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeFloatingMenus();
          void togglePinPrompt(activeText, ws);
        });
        menu.appendChild(wsPinBtn);
      }

      const alreadyPinnedGlobal = isTextPinned(activeText, { scope: "global" });
      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = ws ? "cx-np-menu-item" : "cx-np-menu-item cx-np-menu-item--accent";
      pinBtn.dataset.pinScope = "global";
      pinBtn.textContent = alreadyPinnedGlobal ? copy.unpinCurrent : copy.pinCurrent;
      pinBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeFloatingMenus();
        void togglePinPrompt(activeText, "");
      });
      menu.appendChild(pinBtn);
    }

    const pins = getMergedPinnedPrompts();
    const projectPins = pins.filter((p) => p.scope === "workspace");
    const globalPins = pins.filter((p) => p.scope !== "workspace");

    const renderPinRows = (items) => {
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "cx-np-pin-row";

        const pickBtn = document.createElement("button");
        pickBtn.type = "button";
        pickBtn.className = "cx-np-pin-pick";
        pickBtn.title = item.text;
        pickBtn.textContent = item.text;
        pickBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeFloatingMenus();
          const append = Boolean(event.shiftKey);
          const send = !append && Boolean(event.metaKey || event.ctrlKey);
          applySuggestion(item.text, { send, append, index: 0 });
        });
        row.appendChild(pickBtn);

        const appendBtn = document.createElement("button");
        appendBtn.type = "button";
        appendBtn.className = "cx-np-pin-mini";
        appendBtn.title = copy.appendNow;
        appendBtn.textContent = "+";
        appendBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeFloatingMenus();
          applySuggestion(item.text, { append: true, index: 0 });
        });
        row.appendChild(appendBtn);

        if (item.persisted) {
          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "cx-np-pin-mini";
          removeBtn.title = copy.unpinCurrent;
          removeBtn.textContent = "×";
          removeBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            void togglePinPrompt(item.text, item.scope === "workspace" ? item.workspaceName : "");
          });
          row.appendChild(removeBtn);
        }

        menu.appendChild(row);
      }
    };

    if (pins.length === 0) {
      const empty = document.createElement("div");
      empty.className = "cx-np-menu-empty";
      empty.textContent = copy.pinsEmpty;
      menu.appendChild(empty);
    } else {
      if (projectPins.length > 0 && ws) {
        const sec = document.createElement("div");
        sec.className = "cx-np-menu-section";
        sec.textContent = copy.pinsSectionProject(ws);
        menu.appendChild(sec);
        renderPinRows(projectPins);
      }
      if (globalPins.length > 0) {
        if (projectPins.length > 0) {
          const sec = document.createElement("div");
          sec.className = "cx-np-menu-section";
          sec.textContent = copy.pinsSectionGlobal;
          menu.appendChild(sec);
        }
        renderPinRows(globalPins);
      }
    }

    if (ws) {
      const guideWrap = document.createElement("form");
      guideWrap.className = "cx-np-project-guidance";
      const guideLabel = document.createElement("div");
      guideLabel.className = "cx-np-menu-section";
      guideLabel.textContent = copy.projectGuidanceLabel(ws);
      const guideRow = document.createElement("div");
      guideRow.className = "cx-np-steer-row";
      const guideInput = document.createElement("input");
      guideInput.type = "text";
      guideInput.className = "cx-np-steer-input cx-np-project-guidance-input";
      guideInput.maxLength = 240;
      guideInput.placeholder = copy.projectGuidancePlaceholder;
      guideInput.value = workspaceGuidanceMap[ws] || "";
      const guideSave = document.createElement("button");
      guideSave.type = "submit";
      guideSave.className = "cx-np-steer-btn";
      guideSave.textContent = copy.projectGuidanceSave;
      guideRow.append(guideInput, guideSave);
      guideWrap.append(guideLabel, guideRow);
      guideWrap.addEventListener("submit", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void saveWorkspaceGuidance(ws, guideInput.value.trim());
        closeFloatingMenus();
      });
      menu.appendChild(guideWrap);
    }

    if (currentSession?.id) {
      const sid = currentSession.id;
      const isMuted = mutedSessions.has(sid);
      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "cx-np-menu-item cx-np-menu-item--footer";
      muteBtn.textContent = isMuted ? copy.unmuteThread : copy.muteThread;
      muteBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeFloatingMenus();
        void setSessionMutedState(sid, !isMuted);
      });
      menu.appendChild(muteBtn);
    }

    return menu;
  }

  function openDockPinsMenu(anchorContainer) {
    if (!anchorContainer || !anchorContainer.isConnected) return;
    closeFloatingMenus();
    const menu = buildPinsMenuElement({ includeActivePin: false });
    menu.classList.add("cx-np-menu--dock");
    anchorContainer.appendChild(menu);
    const onOutside = (evt) => {
      if (menu.contains(evt.target)) return;
      closeFloatingMenus();
    };
    window.setTimeout(() => {
      document.addEventListener("pointerdown", onOutside, true);
    }, 0);
    activeMenuCleanup = () => {
      document.removeEventListener("pointerdown", onOutside, true);
      menu.remove();
    };
  }

  function applySuggestion(text, { send = false, append = false, index = uiState.activeIndex } = {}) {
    const now = Date.now();
    if (!append && now < justFilledUntil) return;
    if (send) {
      if (now - lastSendAt < SEND_GUARD_MS) return;
      lastSendAt = now;
    }
    const inputEl = findComposerInput();
    if (!inputEl) return;

    const wasRefining = uiState.refining;
    const activeSid = uiState.sessionId;
    if (wasRefining && activeSid) {
      const inFlight = pendingJobsBySession.get(activeSid);
      if (inFlight) inFlight.aborted = true;
      clearPendingWork({ cancelBackend: true, sessionId: activeSid });
    }

    const isNativeTextControl = inputEl.tagName === "TEXTAREA" || inputEl.tagName === "INPUT";
    justFilledUntil = isNativeTextControl ? 0 : now + FILL_SETTLE_GUARD_MS;
    suppressOwnInputEvent = true;
    let filled = false;
    try {
      filled = fillComposerInput(inputEl, text, { mode: append ? "append" : "replace" });
    } finally {
      suppressOwnInputEvent = false;
    }
    if (!filled) {
      justFilledUntil = 0;
      return;
    }

    recordUserFeedback(send ? "send" : "accept", text, index);

    deferredAiUpgrade = null;
    closeFloatingMenus();

    if (append && !send) {
      appendModeSessionId = currentSession?.id ?? null;
      if (wasRefining) {
        uiState.refining = false;
      }
      // Advance switcher to the next suggestion automatically so the user can chain a 2nd suggestion effortlessly!
      if (
        (settings.displayMode === "switcher" || settings.displayMode === "ghost") &&
        uiState.suggestions.length > 1
      ) {
        cycleSuggestion(1, { animate: true });
      } else {
        render();
      }
      return;
    }

    appendModeSessionId = null;
    if (send || wasRefining || uiState.draftMode) {
      uiState.status = "idle";
      uiState.refining = false;
      uiState.draftMode = false;
      uiState.draftSource = "";
      uiState.selectionMode = false;
      uiState.selectionSource = "";
      deferredTurnSessionId = null;
    }
    stopPreviewAndPopoverTimers();
    unmountBar();
    unmountManualTrigger();

    if (send) {
      const schedule =
        typeof window.requestAnimationFrame === "function"
          ? (fn) => window.requestAnimationFrame(() => window.setTimeout(fn, 16))
          : (fn) => window.setTimeout(fn, 24);
      schedule(() => {
        if (disposed || api.signal?.aborted) return;
        if (triggerComposerSend(inputEl, { buttonOnly: true })) return;
        window.setTimeout(() => {
          if (disposed || api.signal?.aborted) return;
          triggerComposerSend(inputEl, { buttonOnly: false });
        }, 60);
      });
    }
  }

  function render() {
    if (!shouldShowBar()) {
      unmountBar();
      renderManualTrigger();
      return;
    }

    unmountManualTrigger();

    if (
      !activeMount ||
      !activeMount.container?.isConnected ||
      mountedPlacement !== settings.placement
    ) {
      unmountBar();
      const mounted = mountSuggestionHost(api, settings.placement);
      if (!mounted) return;
      activeMount = mounted.mount;
      mountedPlacement = settings.placement;
      activeMount.container.dataset.cxNpPlacement = mounted.actualPlacement;
    }

    const copy = getCopy();
    const container = activeMount.container;
    container.textContent = "";

    const root = document.createElement("div");
    root.className = "cx-np-root";
    root.dataset.placement = activeMount.container.dataset.cxNpPlacement || settings.placement;
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", copy.regionLabel);

    const iconWrap = document.createElement("span");
    iconWrap.className = "cx-np-lead";
    if (uiState.status === "ready" && uiState.fallback && !uiState.refining) {
      iconWrap.classList.add("cx-np-lead--fallback");
      iconWrap.title = copy.localNote;
      iconWrap.appendChild(createBoltIcon());
    } else {
      iconWrap.appendChild(createSparkleIcon(13));
    }
    root.appendChild(iconWrap);

    if (uiState.draftMode) {
      root.dataset.draft = "true";
      const draftTag = document.createElement("span");
      draftTag.className = "cx-np-draft-tag";
      draftTag.textContent = copy.draftBadge;
      root.appendChild(draftTag);
    } else if (uiState.selectionMode) {
      root.dataset.selection = "true";
      const selTag = document.createElement("span");
      selTag.className = "cx-np-draft-tag cx-np-selection-tag";
      selTag.textContent = copy.selectionBadge;
      root.appendChild(selTag);
    }

    stopLoadingTimer();
    if (popoverTimer !== null) {
      window.clearTimeout(popoverTimer);
      popoverTimer = null;
    }

    let popoverEl = null;
    let popoverAutoHideTimer = null;
    const hidePopover = () => {
      if (popoverTimer !== null) {
        window.clearTimeout(popoverTimer);
        popoverTimer = null;
      }
      if (popoverAutoHideTimer !== null) {
        window.clearTimeout(popoverAutoHideTimer);
        popoverAutoHideTimer = null;
      }
      if (typeof activePopoverCleanup === "function") {
        const fn = activePopoverCleanup;
        activePopoverCleanup = null;
        fn();
      }
      if (popoverEl) {
        popoverEl.remove();
        popoverEl = null;
      }
    };
    const showPopover = (fullText, { autoDismiss = false } = {}) => {
      if (!fullText || !root.isConnected) return;
      hidePopover();
      const pop = document.createElement("div");
      pop.className = "cx-np-popover";
      pop.setAttribute("role", "tooltip");
      pop.textContent = fullText;
      root.appendChild(pop);
      popoverEl = pop;
      if (autoDismiss) {
        const onOutside = () => hidePopover();
        document.addEventListener("pointerdown", onOutside, { capture: true, once: true });
        window.addEventListener("scroll", onOutside, { capture: true, once: true, passive: true });
        activePopoverCleanup = () => {
          document.removeEventListener("pointerdown", onOutside, { capture: true });
          window.removeEventListener("scroll", onOutside, { capture: true });
        };
        popoverAutoHideTimer = window.setTimeout(hidePopover, 5000);
      }
    };
    const keepDesktopComposerFocus = (btnEl) => {
      btnEl.addEventListener("mousedown", (event) => {
        if (!window.matchMedia?.("(pointer: coarse)")?.matches) {
          event.preventDefault();
        }
      });
    };

    const attachFullTextPreview = (btnEl, labelEl, fullText) => {
      keepDesktopComposerFocus(btnEl);
      const needsPreview = () =>
        fullText.length >= 36 ||
        (labelEl && labelEl.scrollWidth > labelEl.clientWidth + 2);
      btnEl.addEventListener("mouseenter", () => {
        if (!needsPreview()) return;
        hidePopover();
        popoverTimer = window.setTimeout(() => showPopover(fullText), 320);
      });
      btnEl.addEventListener("mouseleave", hidePopover);
      btnEl.addEventListener("blur", hidePopover);
    };

    if (uiState.status === "loading") {
      root.dataset.state = "loading";
      root.dataset.mode = settings.displayMode;
      const list = document.createElement("div");
      list.className = "cx-np-list cx-np-list--skeleton";
      list.setAttribute("aria-label", copy.generating);

      const isSingleStyle = settings.displayMode === "switcher" || settings.displayMode === "ghost";
      const skeletonCount = isSingleStyle
        ? 1
        : Math.max(1, Math.min(3, Number(settings.suggestionCount) || 3));
      const widths = isSingleStyle ? ["240px"] : ["148px", "186px", "132px"];
      for (let i = 0; i < skeletonCount; i++) {
        const skel = document.createElement("span");
        skel.className = "cx-np-skeleton";
        skel.style.width = widths[i % widths.length];
        list.appendChild(skel);
      }
      root.appendChild(list);

      const timerEl = document.createElement("span");
      timerEl.className = "cx-np-timer";
      const updateElapsed = () => {
        const secs = Math.max(0, Math.floor((Date.now() - (uiState.loadingStartedAt || Date.now())) / 1000));
        const prov = uiState.activeProvider ? `${uiState.activeProvider}` : "";
        if (prov && secs > 0) timerEl.textContent = `${prov} · ${secs}s`;
        else if (prov) timerEl.textContent = prov;
        else timerEl.textContent = secs > 0 ? `${secs}s` : "";
      };
      updateElapsed();
      root.appendChild(timerEl);
      loadingTickTimer = window.setInterval(() => {
        if (disposed || uiState.status !== "loading" || !timerEl.isConnected) {
          stopLoadingTimer();
          return;
        }
        updateElapsed();
      }, 1000);
    } else if (uiState.status === "ready") {
      root.dataset.state = "ready";
      root.dataset.mode = settings.displayMode;
      if (uiState.fallback) root.dataset.fallback = "true";
      if (uiState.refining) root.dataset.refining = "true";

      const actionHint = settings.clickAction === "send" ? copy.sendHint : copy.fillHint;
      const elapsedSec = uiState.elapsedMs > 0 ? (uiState.elapsedMs / 1000).toFixed(1) : "";
      const providerNote = uiState.refining
        ? ` · ${copy.refining}`
        : uiState.fallback
          ? ` · ${copy.localNote}`
          : uiState.provider
            ? ` · ${copy.viaProvider(uiState.provider, elapsedSec)}`
            : "";

      const total = uiState.suggestions.length;
      const safeIndex = total > 0 ? Math.max(0, Math.min(total - 1, uiState.activeIndex || 0)) : 0;
      uiState.activeIndex = safeIndex;
      const slideDir = uiState.slideDir || "";
      uiState.slideDir = "";

      const attachFluidSwipe = (targetBtn, fullText) => {
        let swipeStartX = 0;
        let swipeStartY = 0;
        let swipeDragging = false;
        let longPressTimer = null;
        let suppressNextClick = false;

        const clearLongPress = () => {
          if (longPressTimer !== null) {
            window.clearTimeout(longPressTimer);
            longPressTimer = null;
          }
        };

        targetBtn.addEventListener(
          "touchstart",
          (event) => {
            const touch = event.touches?.[0];
            if (!touch) return;
            swipeStartX = touch.clientX;
            swipeStartY = touch.clientY;
            swipeDragging = false;
            suppressNextClick = false;
            clearLongPress();
            if (fullText.length >= 36) {
              longPressTimer = window.setTimeout(() => {
                longPressTimer = null;
                suppressNextClick = true;
                showPopover(fullText, { autoDismiss: true });
              }, 440);
            }
          },
          { passive: true },
        );

        targetBtn.addEventListener(
          "touchmove",
          (event) => {
            const touch = event.touches?.[0];
            if (!touch) return;
            const dx = touch.clientX - swipeStartX;
            const dy = touch.clientY - swipeStartY;
            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearLongPress();
            if (total > 1 && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
              swipeDragging = true;
              isTouchSwiping = true;
              const damped = Math.max(-44, Math.min(44, dx * 0.45));
              targetBtn.style.transition = "none";
              targetBtn.style.transform = `translateX(${damped.toFixed(1)}px)`;
              targetBtn.style.opacity = String(Math.max(0.55, 1 - Math.abs(damped) / 110));
            }
          },
          { passive: true },
        );

        const resetDragVisual = () => {
          clearLongPress();
          if (swipeDragging) {
            targetBtn.style.removeProperty("transition");
            targetBtn.style.removeProperty("transform");
            targetBtn.style.removeProperty("opacity");
            swipeDragging = false;
            isTouchSwiping = false;
            if (typeof deferredAiUpgrade === "function") {
              const runUpgrade = deferredAiUpgrade;
              deferredAiUpgrade = null;
              window.setTimeout(runUpgrade, 140);
            }
          }
        };

        targetBtn.addEventListener("touchcancel", resetDragVisual, { passive: true });
        targetBtn.addEventListener(
          "touchend",
          (event) => {
            resetDragVisual();
            const touch = event.changedTouches?.[0];
            if (!touch || total <= 1) return;
            const dx = touch.clientX - swipeStartX;
            const dy = Math.abs(touch.clientY - swipeStartY);
            if (Math.abs(dx) >= 36 && dy < 36) {
              suppressNextClick = true;
              try {
                navigator.vibrate?.(10);
              } catch {
                // ignore
              }
              cycleSuggestion(dx < 0 ? 1 : -1, { animate: true });
            }
          },
          { passive: true },
        );

        return () => {
          if (suppressNextClick) {
            suppressNextClick = false;
            return true;
          }
          return false;
        };
      };

      if (settings.displayMode === "ghost" && total > 0) {
        const activeText = uiState.suggestions[safeIndex];
        const stage = document.createElement("div");
        stage.className = "cx-np-stage cx-np-stage--ghost";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cx-np-ghost";
        if (slideDir === "next") btn.classList.add("cx-np-pill--slide-next");
        else if (slideDir === "prev") btn.classList.add("cx-np-pill--slide-prev");
        btn.dataset.index = String(safeIndex);
        const tabNote = settings.tabAcceptFirst ? ` · ${copy.tabHint}` : "";
        btn.title = `${activeText}\n${actionHint}${tabNote}${providerNote}`;

        const label = document.createElement("span");
        label.className = "cx-np-label cx-np-ghost-text";
        label.textContent = activeText;
        btn.appendChild(label);

        if (settings.tabAcceptFirst) {
          const hint = document.createElement("span");
          hint.className = "cx-np-ghost-hint";
          hint.textContent = total > 1 ? `Tab · ⇧Tab ${safeIndex + 1}/${total}` : "Tab";
          btn.appendChild(hint);
        }

        attachFullTextPreview(btn, label, activeText);
        const shouldSuppress = attachFluidSwipe(btn, activeText);

        btn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          hidePopover();
          if (shouldSuppress()) return;
          if (event.shiftKey) {
            applySuggestion(activeText, { append: true, index: safeIndex });
            return;
          }
          const send =
            settings.clickAction === "send"
              ? !event.altKey
              : Boolean(event.metaKey || event.ctrlKey);
          applySuggestion(activeText, { send, index: safeIndex });
        });

        btn.addEventListener("keydown", (event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            cycleSuggestion(1);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            cycleSuggestion(-1);
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.stopPropagation();
            applySuggestion(activeText, { send: true, index: safeIndex });
          }
        });

        stage.appendChild(btn);

        if (uiState.refining) {
          const refiningTag = document.createElement("span");
          refiningTag.className = "cx-np-refining";
          refiningTag.textContent = copy.refining;
          stage.appendChild(refiningTag);
        }

        root.appendChild(stage);
      } else if (settings.displayMode === "switcher" && total > 0) {
        const activeText = uiState.suggestions[safeIndex];
        const stage = document.createElement("div");
        stage.className = "cx-np-stage";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cx-np-pill cx-np-pill--single";
        if (slideDir === "next") btn.classList.add("cx-np-pill--slide-next");
        else if (slideDir === "prev") btn.classList.add("cx-np-pill--slide-prev");
        btn.dataset.index = String(safeIndex);
        const tabNote = settings.tabAcceptFirst ? ` · ${copy.tabHint}` : "";
        btn.title = `${activeText}\n${actionHint}${tabNote}${providerNote}`;

        const label = document.createElement("span");
        label.className = "cx-np-label";
        label.textContent = activeText;
        btn.appendChild(label);

        if (settings.tabAcceptFirst) {
          const tabCap = document.createElement("kbd");
          tabCap.className = "cx-np-kbd";
          tabCap.textContent = "Tab";
          btn.appendChild(tabCap);
        }

        attachFullTextPreview(btn, label, activeText);
        const shouldSuppress = attachFluidSwipe(btn, activeText);

        btn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          hidePopover();
          if (shouldSuppress()) return;
          if (event.shiftKey) {
            applySuggestion(activeText, { append: true, index: safeIndex });
            return;
          }
          const send =
            settings.clickAction === "send"
              ? !event.altKey
              : Boolean(event.metaKey || event.ctrlKey);
          applySuggestion(activeText, { send, index: safeIndex });
        });

        btn.addEventListener("keydown", (event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            cycleSuggestion(1);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            cycleSuggestion(-1);
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.stopPropagation();
            applySuggestion(activeText, { send: true, index: safeIndex });
          }
        });

        stage.appendChild(btn);

        if (uiState.refining) {
          const refiningTag = document.createElement("span");
          refiningTag.className = "cx-np-refining";
          refiningTag.textContent = copy.refining;
          stage.appendChild(refiningTag);
        }

        if (total > 1) {
          const switcher = document.createElement("div");
          switcher.className = "cx-np-switcher";

          const prevBtn = document.createElement("button");
          prevBtn.type = "button";
          prevBtn.className = "cx-np-switch-btn";
          prevBtn.title = copy.prevSuggestion;
          prevBtn.setAttribute("aria-label", copy.prevSuggestion);
          prevBtn.appendChild(createChevronIcon("left"));
          prevBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            cycleSuggestion(-1);
          });

          const countBtn = document.createElement("button");
          countBtn.type = "button";
          countBtn.className = "cx-np-switch-count";
          countBtn.title = copy.cycleCounterTip;
          countBtn.textContent = `${safeIndex + 1}/${total}`;
          countBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            cycleSuggestion(1);
          });

          const nextBtn = document.createElement("button");
          nextBtn.type = "button";
          nextBtn.className = "cx-np-switch-btn";
          nextBtn.title = copy.nextSuggestion;
          nextBtn.setAttribute("aria-label", copy.nextSuggestion);
          nextBtn.appendChild(createChevronIcon("right"));
          nextBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            cycleSuggestion(1);
          });

          switcher.append(prevBtn, countBtn, nextBtn);
          stage.appendChild(switcher);
        }

        root.appendChild(stage);
      } else {
        const list = document.createElement("div");
        list.className = "cx-np-list";

        uiState.suggestions.forEach((text, index) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cx-np-pill";
          btn.dataset.index = String(index);
          const firstTabNote = index === 0 && settings.tabAcceptFirst ? ` · ${copy.tabHint}` : "";
          btn.title = `${text}\n${actionHint}${firstTabNote}${providerNote}`;

          const kbd = document.createElement("span");
          kbd.className = "cx-np-index";
          kbd.textContent = String(index + 1);
          btn.appendChild(kbd);

          const label = document.createElement("span");
          label.className = "cx-np-label";
          label.textContent = text;
          btn.appendChild(label);

          attachFullTextPreview(btn, label, text);

          btn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            hidePopover();
            if (event.shiftKey) {
              applySuggestion(text, { append: true, index });
              return;
            }
            const send =
              settings.clickAction === "send"
                ? !event.altKey
                : Boolean(event.metaKey || event.ctrlKey);
            applySuggestion(text, { send, index });
          });

          btn.addEventListener("keydown", (event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              const pills = [...list.querySelectorAll(".cx-np-pill")];
              if (pills.length <= 1) return;
              const delta = event.key === "ArrowRight" ? 1 : -1;
              const nextIdx = (index + delta + pills.length) % pills.length;
              pills[nextIdx]?.focus?.();
            } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              event.stopPropagation();
              applySuggestion(text, { send: true, index });
            }
          });

          list.appendChild(btn);
        });

        if (uiState.refining) {
          const refiningTag = document.createElement("span");
          refiningTag.className = "cx-np-refining";
          refiningTag.textContent = copy.refining;
          list.appendChild(refiningTag);
        }

        root.appendChild(list);
      }
    } else if (uiState.status === "error") {
      root.dataset.state = "error";
      const errText = document.createElement("span");
      errText.className = "cx-np-error";
      if (uiState.errorReason === "no_credential" || uiState.errorReason === "not-installed") {
        errText.textContent = copy.noProvider;
      } else if (uiState.errorReason === "timeout") {
        errText.textContent = copy.timeout;
      } else {
        errText.textContent = uiState.errorMessage
          ? `${copy.failedPrefix}: ${uiState.errorMessage}`
          : copy.failedPrefix;
      }
      if (uiState.errorSummary || uiState.errorMessage) {
        errText.title = uiState.errorSummary || uiState.errorMessage;
      }
      root.appendChild(errText);

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "cx-np-retry";
      retryBtn.textContent = copy.retry;
      retryBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void generateSuggestionsForActive({
          forceRefresh: true,
          manual: true,
          draftText: uiState.draftMode ? uiState.draftSource : "",
          selectedText: uiState.selectionMode ? uiState.selectionSource : "",
        });
      });
      root.appendChild(retryBtn);
    }

    const actions = document.createElement("div");
    actions.className = "cx-np-actions";

    const openBarMenu = (type) => {
      if (openMenuType === type) {
        closeFloatingMenus();
        return;
      }
      closeFloatingMenus();
      openMenuType = type;

      let menu;
      if (type === "focus") {
        menu = document.createElement("div");
        menu.className = "cx-np-menu cx-np-menu--focus";
        menu.setAttribute("role", "menu");
        const title = document.createElement("div");
        title.className = "cx-np-menu-title";
        title.textContent = copy.focusMenuTitle;
        menu.appendChild(title);

        for (const [intentKey, label] of getFocusMenuOptions(uiState.scene, copy)) {
          const item = document.createElement("button");
          item.type = "button";
          item.className = "cx-np-menu-item";
          item.dataset.focusIntent = intentKey;
          item.textContent = label;
          item.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeFloatingMenus();
            void generateSuggestionsForActive({
              forceRefresh: true,
              manual: true,
              focusIntent: intentKey,
              draftText: uiState.draftMode ? uiState.draftSource : "",
              selectedText: uiState.selectionMode ? uiState.selectionSource : "",
            });
          });
          menu.appendChild(item);
        }

        const steerForm = document.createElement("form");
        steerForm.className = "cx-np-steer-form";
        const steerRow = document.createElement("div");
        steerRow.className = "cx-np-steer-row";
        const steerInput = document.createElement("input");
        steerInput.type = "text";
        steerInput.className = "cx-np-steer-input";
        steerInput.maxLength = 120;
        steerInput.placeholder = copy.steerPlaceholder;
        const steerBtn = document.createElement("button");
        steerBtn.type = "submit";
        steerBtn.className = "cx-np-steer-btn";
        steerBtn.textContent = copy.steerSubmit;
        steerRow.append(steerInput, steerBtn);
        steerForm.appendChild(steerRow);
        steerForm.addEventListener("submit", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const customSteer = steerInput.value.trim();
          if (!customSteer) return;
          closeFloatingMenus();
          void generateSuggestionsForActive({
            forceRefresh: true,
            manual: true,
            customSteer,
            draftText: uiState.draftMode ? uiState.draftSource : "",
            selectedText: uiState.selectionMode ? uiState.selectionSource : "",
          });
        });
        menu.appendChild(steerForm);
      } else {
        menu = buildPinsMenuElement({ includeActivePin: true });
      }

      root.appendChild(menu);
      const onOutside = (evt) => {
        if (menu.contains(evt.target) || actions.contains(evt.target)) return;
        closeFloatingMenus();
      };
      window.setTimeout(() => {
        document.addEventListener("pointerdown", onOutside, true);
      }, 0);
      activeMenuCleanup = () => {
        document.removeEventListener("pointerdown", onOutside, true);
        menu.remove();
      };
    };

    if (uiState.status === "ready") {
      if ((settings.displayMode === "switcher" || settings.displayMode === "ghost") && uiState.suggestions.length > 0) {
        const activeIdx = Math.max(0, Math.min(uiState.suggestions.length - 1, uiState.activeIndex || 0));
        const activeText = uiState.suggestions[activeIdx];

        const appendBtn = document.createElement("button");
        appendBtn.type = "button";
        appendBtn.className = "cx-np-action cx-np-action--append";
        appendBtn.title = copy.appendNow;
        appendBtn.setAttribute("aria-label", copy.appendNow);
        appendBtn.appendChild(createPlusIcon());
        keepDesktopComposerFocus(appendBtn);
        appendBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          applySuggestion(activeText, { append: true, index: activeIdx });
        });
        actions.appendChild(appendBtn);

        const sendBtn = document.createElement("button");
        sendBtn.type = "button";
        sendBtn.className = "cx-np-action cx-np-action--send";
        sendBtn.title = copy.sendNow;
        sendBtn.setAttribute("aria-label", copy.sendNow);
        sendBtn.appendChild(createSendIcon());
        const sendLabel = document.createElement("span");
        sendLabel.className = "cx-np-send-label";
        sendLabel.textContent = copy.sendShort;
        sendBtn.appendChild(sendLabel);
        keepDesktopComposerFocus(sendBtn);
        sendBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          applySuggestion(activeText, { send: true, index: activeIdx });
        });
        actions.appendChild(sendBtn);
      }

      const activeForPin =
        uiState.suggestions[Math.max(0, Math.min(uiState.suggestions.length - 1, uiState.activeIndex || 0))] || "";
      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = isTextPinned(activeForPin)
        ? "cx-np-action cx-np-action--pin cx-np-action--pinned"
        : "cx-np-action cx-np-action--pin";
      pinBtn.title = copy.pinsTitle;
      pinBtn.setAttribute("aria-label", copy.pinsTitle);
      pinBtn.appendChild(createStarIcon(isTextPinned(activeForPin)));
      keepDesktopComposerFocus(pinBtn);
      pinBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openBarMenu("pins");
      });
      actions.appendChild(pinBtn);

      if (canRestorePrevBatch(currentSession?.id)) {
        const prevBatchBtn = document.createElement("button");
        prevBatchBtn.type = "button";
        prevBatchBtn.className = "cx-np-action cx-np-action--prev-batch";
        prevBatchBtn.title = copy.prevBatch;
        prevBatchBtn.setAttribute("aria-label", copy.prevBatch);
        prevBatchBtn.appendChild(createUndoIcon());
        keepDesktopComposerFocus(prevBatchBtn);
        prevBatchBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          closeFloatingMenus();
          restorePrevBatch();
        });
        actions.appendChild(prevBatchBtn);
      }

      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "cx-np-action cx-np-action--refresh";
      refreshBtn.title = uiState.fallback ? copy.retryAi : copy.refresh;
      refreshBtn.setAttribute("aria-label", uiState.fallback ? copy.retryAi : copy.refresh);
      refreshBtn.appendChild(createRefreshIcon());
      let focusHoverTimer = null;
      refreshBtn.addEventListener("mouseenter", () => {
        if (!window.matchMedia?.("(hover: hover)")?.matches) return;
        focusHoverTimer = window.setTimeout(() => {
          focusHoverTimer = null;
          if (root.isConnected && openMenuType !== "focus") openBarMenu("focus");
        }, 320);
      });
      refreshBtn.addEventListener("mouseleave", () => {
        if (focusHoverTimer !== null) {
          window.clearTimeout(focusHoverTimer);
          focusHoverTimer = null;
        }
      });
      refreshBtn.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openBarMenu("focus");
      });
      refreshBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeFloatingMenus();
        void generateSuggestionsForActive({
          forceRefresh: true,
          manual: true,
          draftText: uiState.draftMode ? uiState.draftSource : "",
          selectedText: uiState.selectionMode ? uiState.selectionSource : "",
        });
      });
      actions.appendChild(refreshBtn);
    }

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "cx-np-action cx-np-action--dismiss";
    dismissBtn.title = copy.dismiss;
    dismissBtn.setAttribute("aria-label", copy.dismiss);
    dismissBtn.appendChild(createCloseIcon());
    dismissBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      dismissActiveBar({ focusComposer: false });
    });
    dismissBtn.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (currentSession?.id) {
        void setSessionMutedState(currentSession.id, true);
      }
    });
    actions.appendChild(dismissBtn);

    root.appendChild(actions);
    container.appendChild(root);
    syncMountAlignment(container, root.dataset.placement);
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => {
        if (!disposed && container.isConnected) {
          syncMountAlignment(container, root.dataset.placement);
        }
      });
    }
  }

  async function verifyInMemoryCacheFreshness(sessionId, cachedEntry) {
    if (disposed || api.signal?.aborted || !sessionId || !cachedEntry) return;
    if (typeof globalThis.fetch !== "function") return;
    if (!currentSession || currentSession.id !== sessionId || currentSession.running || currentSession.isBlank) {
      return;
    }
    try {
      const liveCtx = await fetchSessionContext(sessionId, {
        maxMessages: 4,
        fallbackCwd: currentSession?.cwd || "",
        signal: api.signal,
      });
      if (disposed || api.signal?.aborted) return;
      if (!currentSession || currentSession.id !== sessionId || currentSession.running) return;
      if (suggestionCache.get(sessionId) !== cachedEntry) return;

      const liveFp = liveCtx.turnFingerprint || "";
      const cachedFp = cachedEntry.turnFingerprint || "";
      const liveSeq = liveCtx.lastAssistantSeq || liveCtx.throughSeq || 0;
      const isStale =
        liveFp && cachedFp
          ? liveFp !== cachedFp
          : liveSeq > 0 && cachedEntry.seq > 0 && liveSeq !== cachedEntry.seq;

      if (!isStale) {
        if (liveFp && !cachedEntry.turnFingerprint) cachedEntry.turnFingerprint = liveFp;
        if (liveFp) lastSeenFingerprintBySession.set(sessionId, liveFp);
        if (liveSeq > 0) lastSeenSeqBySession.set(sessionId, liveSeq);
        return;
      }

      suggestionCache.delete(sessionId);
      if (uiState.sessionId === sessionId) {
        uiState = createUiState({ sessionId, status: "idle" });
        render();
      }
      if (settings.enabled && isComposerEmpty()) {
        scheduleTurnGeneration(sessionId, { expectFreshAfter: false });
      }
    } catch {
      // Non-fatal: keep cached entry when live context check is unavailable.
    }
  }

  async function hydratePersistedCache(sessionId) {
    if (disposed || api.signal?.aborted || !sessionId) return;
    if (!api.backend || typeof api.backend.invoke !== "function") return;
    if (suggestionCache.has(sessionId)) return;
    if (!currentSession || currentSession.id !== sessionId || currentSession.running || currentSession.isBlank) {
      return;
    }

    try {
      const cached = await api.backend.invoke("getCached", { sessionId });
      if (disposed || api.signal?.aborted) return;
      if (!currentSession || currentSession.id !== sessionId || currentSession.running) return;
      if (uiState.status !== "idle") return;

      const hasCached = Boolean(
        cached?.hit && Array.isArray(cached.entry?.suggestions) && cached.entry.suggestions.length > 0,
      );

      // Verify live turn fingerprint (and seq fallback) so stale cache from an earlier turn or
      // post-restart seq reset (2^40 origin) always invalidates cleanly.
      let liveAsOfSeq = 0;
      let liveFingerprint = "";
      if (typeof globalThis.fetch === "function") {
        try {
          const proj = await callSessionRpc("session/projections", { sessionId }, api.signal);
          if (typeof proj?.asOfSeq === "number" && Number.isSafeInteger(proj.asOfSeq) && proj.asOfSeq > 0) {
            liveAsOfSeq = proj.asOfSeq;
          }
        } catch {
          // Non-fatal: fall back to persisted cache without seq check.
        }
        if (hasCached) {
          try {
            const liveCtx = await fetchSessionContext(sessionId, {
              maxMessages: 4,
              fallbackCwd: currentSession?.cwd || "",
              signal: api.signal,
            });
            liveFingerprint = liveCtx.turnFingerprint || "";
            if (liveCtx.lastAssistantSeq > 0) liveAsOfSeq = liveCtx.lastAssistantSeq;
            else if (liveCtx.throughSeq > 0) liveAsOfSeq = liveCtx.throughSeq;
          } catch {
            // Non-fatal: fall back to liveAsOfSeq comparison below.
          }
        }
      }

      if (disposed || api.signal?.aborted) return;
      if (!currentSession || currentSession.id !== sessionId || currentSession.running) return;
      if (uiState.status !== "idle") return;

      if (hasCached) {
        const cachedSeq = Number(cached.entry.seq) || 0;
        const cachedFp = typeof cached.entry.turnFingerprint === "string" ? cached.entry.turnFingerprint.trim() : "";
        const isStale =
          cachedFp && liveFingerprint
            ? cachedFp !== liveFingerprint
            : liveAsOfSeq > 0 && cachedSeq > 0 && liveAsOfSeq !== cachedSeq;
        if (isStale) {
          // A newer turn finished while away/offline (or seq reset after restart) -> regenerate fresh suggestions!
          if (settings.enabled && isComposerEmpty()) {
            scheduleTurnGeneration(sessionId, { expectFreshAfter: false });
          }
          return;
        }
        const entry = {
          seq: liveAsOfSeq || cachedSeq,
          turnFingerprint: cachedFp || liveFingerprint,
          suggestions: cached.entry.suggestions,
          activeIndex: 0,
          provider: cached.entry.provider || "",
          scene: cached.entry.scene || "",
          elapsedMs: Number(cached.entry.elapsedMs) || 0,
          fallback: Boolean(cached.entry.fallback),
          dismissed: false,
        };
        setCacheEntry(sessionId, entry);
        pushBatchHistory(sessionId, entry);
        if (entry.seq > 0) lastSeenSeqBySession.set(sessionId, entry.seq);
        if (entry.turnFingerprint) lastSeenFingerprintBySession.set(sessionId, entry.turnFingerprint);
        uiState = createUiState({
          sessionId,
          status: "ready",
          suggestions: entry.suggestions,
          provider: entry.provider,
          scene: entry.scene,
          elapsedMs: entry.elapsedMs,
          fallback: entry.fallback,
          seq: entry.seq,
          turnFingerprint: entry.turnFingerprint,
        });
        render();
        return;
      }

      // No cached entry yet: if user opted into "any-finished", auto-suggest on open/switch!
      if (settings.enabled && settings.triggerScope === "any-finished" && isComposerEmpty()) {
        scheduleTurnGeneration(sessionId, { expectFreshAfter: false });
      }
    } catch {
      // Ignore disk-cache hydration errors silently.
    }
  }

  async function generateSuggestionsForActive({
    forceRefresh = false,
    manual = false,
    focusIntent = "",
    customSteer = "",
    draftText = "",
    selectedText = "",
    attempt = 0,
    expectSeqAfter = 0,
    expectFingerprint = "",
  } = {}) {
    if (disposed || api.signal?.aborted) return;
    if (!manual && !settings.enabled) return;
    const session = currentSession;
    if (!session || !session.id || session.isBlank || session.running) return;
    const cleanedDraft = typeof draftText === "string" ? draftText.trim().slice(0, 300) : "";
    const cleanedSelection = cleanedDraft
      ? ""
      : typeof selectedText === "string"
        ? selectedText.trim().slice(0, 800)
        : "";
    const cleanedSteer = typeof customSteer === "string" ? customSteer.trim().slice(0, 120) : "";
    const isDraftMode = Boolean(cleanedDraft);
    const isSelectionMode = Boolean(cleanedSelection);
    const isEphemeralMode = isDraftMode || isSelectionMode || Boolean(cleanedSteer);
    if (!manual && !isEphemeralMode && mutedSessions.has(session.id)) return;
    if (!manual && !isDraftMode && !isComposerEmpty()) return;
    if (
      manual &&
      !isDraftMode &&
      !isSelectionMode &&
      !focusIntent &&
      !cleanedSteer &&
      !isComposerEmpty() &&
      appendModeSessionId !== session.id
    ) {
      return;
    }
    if (!api.backend || typeof api.backend.invoke !== "function") return;

    const sessionId = session.id;
    const excludeSuggestions =
      forceRefresh || focusIntent || cleanedSteer
        ? buildExcludeList(sessionId, { includeCurrent: true, maxItems: 8 })
        : isDraftMode || isSelectionMode
          ? []
          : buildExcludeList(sessionId, { includeCurrent: false, maxItems: 4 });
    if (forceRefresh && uiState.sessionId === sessionId && uiState.suggestions.length > 0) {
      rememberExcludedSuggestions(sessionId, uiState.suggestions);
      if (!uiState.draftMode && !uiState.selectionMode) {
        pushBatchHistory(sessionId, {
          suggestions: uiState.suggestions,
          provider: uiState.provider,
          scene: uiState.scene,
          elapsedMs: uiState.elapsedMs,
          fallback: uiState.fallback,
          seq: uiState.seq,
        });
      }
    }

    // Only cancel an older in-flight job for THIS same session; leave other sessions' background jobs alive.
    const existingForSession = pendingJobsBySession.get(sessionId);
    if (existingForSession) existingForSession.aborted = true;
    needsResumeSessions.delete(sessionId);

    clearPendingWork({ cancelBackend: Boolean(existingForSession), sessionId });
    const myToken = requestToken;
    const controller = new AbortController();
    activeFetchController = controller;

    let context;
    try {
      context = await fetchSessionContext(sessionId, {
        maxMessages: Number(settings.contextMessages) || 8,
        fallbackCwd: typeof session.cwd === "string" ? session.cwd : "",
        signal: controller.signal,
      });
    } catch {
      if (disposed || api.signal?.aborted || myToken !== requestToken) return;
      return;
    }

    if (disposed || api.signal?.aborted || myToken !== requestToken) return;
    if (!currentSession || currentSession.id !== sessionId || currentSession.running) return;
    if (context.workspaceContext?.workspaceName) {
      cachedWorkspaceNameBySession.set(sessionId, context.workspaceContext.workspaceName);
    }
    if (isDraftMode) {
      if (readComposerText(findComposerInput()).trim() !== cleanedDraft) return;
    } else if (!isComposerEmpty() && appendModeSessionId !== sessionId) {
      return;
    }

    const turnKeySeq = context.lastAssistantSeq || context.throughSeq;
    const turnFingerprint = context.turnFingerprint || "";
    const samePreviousTurn =
      expectFingerprint && turnFingerprint
        ? turnFingerprint === expectFingerprint && (expectSeqAfter === 0 || turnKeySeq <= expectSeqAfter)
        : expectSeqAfter > 0 && turnKeySeq > 0 && turnKeySeq <= expectSeqAfter;
    const projectionLagging =
      !manual &&
      !isEphemeralMode &&
      (context.lastNonToolRole !== "assistant" || samePreviousTurn);

    if (projectionLagging) {
      if (attempt + 1 < PROJECTION_RETRY_DELAYS_MS.length) {
        const nextDelay = PROJECTION_RETRY_DELAYS_MS[attempt + 1];
        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          void generateSuggestionsForActive({
            forceRefresh,
            manual,
            attempt: attempt + 1,
            expectSeqAfter,
            expectFingerprint,
          });
        }, nextDelay);
      }
      // Never fall through with the previous turn's stale projection/cache after retries exhaust.
      return;
    }

    if (context.messages.length === 0 || (!isEphemeralMode && context.lastNonToolRole !== "assistant")) {
      return;
    }

    if (!manual && !isEphemeralMode && shouldSkipAutoTurn(context)) {
      if (turnKeySeq > 0) lastSeenSeqBySession.set(sessionId, turnKeySeq);
      if (turnFingerprint) lastSeenFingerprintBySession.set(sessionId, turnFingerprint);
      return;
    }

    if (turnKeySeq > 0 && !isEphemeralMode) {
      lastSeenSeqBySession.set(sessionId, turnKeySeq);
    }
    if (turnFingerprint && !isEphemeralMode) {
      lastSeenFingerprintBySession.set(sessionId, turnFingerprint);
    }
    deferredTurnSessionId = null;
    if (lazyPendingSessionId === sessionId) lazyPendingSessionId = null;

    const cached = suggestionCache.get(sessionId);
    const cachedMatchesTurn = Boolean(
      cached &&
        (cached.turnFingerprint && turnFingerprint
          ? cached.turnFingerprint === turnFingerprint
          : cached.seq === turnKeySeq),
    );
    if (!manual && !forceRefresh && !isEphemeralMode && cachedMatchesTurn && cached.dismissed) {
      return;
    }
    if (
      !forceRefresh &&
      !isEphemeralMode &&
      cachedMatchesTurn &&
      cached.suggestions.length > 0 &&
      !cached.fallback
    ) {
      cached.dismissed = false;
      uiState = createUiState({
        sessionId,
        status: "ready",
        suggestions: cached.suggestions,
        provider: cached.provider,
        scene: cached.scene || "",
        elapsedMs: cached.elapsedMs || 0,
        seq: turnKeySeq,
        turnFingerprint,
      });
      render();
      return;
    }

    const jobRecord = {
      sessionId,
      seq: turnKeySeq,
      turnFingerprint,
      startedAt: Date.now(),
      activeProvider: "",
      scene: "",
      draftMode: isDraftMode,
      draftSource: cleanedDraft,
      selectionMode: isSelectionMode,
      selectionSource: cleanedSelection,
      streamedPartial: false,
      partialSuggestions: [],
      previewSuggestions: [],
      fallbackSuggestions: [],
      previewVisible: false,
      aborted: false,
    };
    pendingJobsBySession.set(sessionId, jobRecord);

    uiState = createUiState({
      sessionId,
      status: "loading",
      loadingStartedAt: jobRecord.startedAt,
      draftMode: isDraftMode,
      draftSource: cleanedDraft,
      selectionMode: isSelectionMode,
      selectionSource: cleanedSelection,
      seq: turnKeySeq,
      turnFingerprint,
    });
    render();

    const scheduleProgressivePreviewForJob = (targetJob) => {
      if (!settings.progressivePreview || !targetJob?.previewSuggestions?.length || targetJob.streamedPartial) return;
      if (progressivePreviewTimer !== null) {
        window.clearTimeout(progressivePreviewTimer);
        progressivePreviewTimer = null;
      }
      const remainingMs = Math.max(0, PROGRESSIVE_PREVIEW_DELAY_MS - (Date.now() - targetJob.startedAt));
      progressivePreviewTimer = window.setTimeout(() => {
        progressivePreviewTimer = null;
        const draftStillMatches = targetJob.draftMode
          ? readComposerText(findComposerInput()).trim() === targetJob.draftSource
          : isComposerEmpty();
        if (
          disposed ||
          api.signal?.aborted ||
          targetJob.aborted ||
          targetJob.streamedPartial ||
          pendingJobsBySession.get(targetJob.sessionId) !== targetJob ||
          currentSession?.id !== targetJob.sessionId ||
          currentSession.running ||
          uiState.sessionId !== targetJob.sessionId ||
          uiState.status !== "loading" ||
          !draftStillMatches
        ) {
          return;
        }
        targetJob.previewVisible = true;
        uiState = createUiState({
          sessionId: targetJob.sessionId,
          status: "ready",
          suggestions: targetJob.previewSuggestions,
          provider: "local-preview",
          scene: targetJob.scene || "",
          draftMode: targetJob.draftMode,
          draftSource: targetJob.draftSource,
          selectionMode: targetJob.selectionMode,
          selectionSource: targetJob.selectionSource,
          fallback: true,
          refining: true,
          seq: targetJob.seq,
        });
        render();
      }, remainingMs);
    };

    const tryRecoverWithReadyFallback = () => {
      if (jobRecord.partialSuggestions.length > 0) {
        uiState = createUiState({
          sessionId,
          status: "ready",
          suggestions: [...jobRecord.partialSuggestions],
          provider: jobRecord.activeProvider || "local-http",
          scene: jobRecord.scene || "",
          draftMode: isDraftMode,
          draftSource: cleanedDraft,
          selectionMode: isSelectionMode,
          selectionSource: cleanedSelection,
          elapsedMs: Math.max(0, Date.now() - jobRecord.startedAt),
          fallback: false,
          seq: turnKeySeq,
        });
        render();
        return true;
      }
      if (settings.fallbackToHeuristics && jobRecord.fallbackSuggestions.length > 0) {
        uiState = createUiState({
          sessionId,
          status: "ready",
          suggestions: [...jobRecord.fallbackSuggestions],
          provider: "local-fallback",
          scene: jobRecord.scene || "",
          draftMode: isDraftMode,
          draftSource: cleanedDraft,
          selectionMode: isSelectionMode,
          selectionSource: cleanedSelection,
          elapsedMs: Math.max(0, Date.now() - jobRecord.startedAt),
          fallback: true,
          seq: turnKeySeq,
        });
        render();
        return true;
      }
      return false;
    };

    let result;
    const timeoutSec = Number(settings.timeoutSec) || 30;
    try {
      result = await runAsyncBackendJob(
        api,
        "startSuggest",
        {
          sessionId,
          seq: turnKeySeq,
          turnFingerprint,
          harnessId: context.harnessId,
          title: context.title || session.title || "",
          workspaceContext: context.workspaceContext || null,
          messages: context.messages,
          count: Number(settings.suggestionCount) || 3,
          replyStyle: settings.replyStyle,
          customGuidance: settings.customGuidance,
          provider: settings.provider,
          modelOverride: settings.modelOverride,
          localEndpointUrl: settings.localEndpointUrl,
          localEndpointModel: settings.localEndpointModel,
          localEndpointApiKey: settings.localEndpointApiKey,
          contextMessages: Number(settings.contextMessages) || 8,
          timeoutSec,
          includePreview: settings.progressivePreview,
          fallbackToHeuristics: settings.fallbackToHeuristics,
          enablePreferenceLearning: settings.enablePreferenceLearning,
          focusIntent,
          customSteer: cleanedSteer,
          excludeSuggestions,
          draftText: cleanedDraft,
          selectedText: cleanedSelection,
          locale: getUiLocale(),
          forceRefresh: forceRefresh || isEphemeralMode,
        },
        {
          // Keep polling even if the user temporarily switches to another session so the result caches!
          // Only stop if disposed, this job was superseded/cancelled, or THIS session started running again.
          isCancelled: () =>
            disposed ||
            Boolean(api.signal?.aborted) ||
            jobRecord.aborted ||
            pendingJobsBySession.get(sessionId) !== jobRecord ||
            Boolean(sessionRunningState.get(sessionId)),
          onScene: (detectedScene) => {
            if (typeof detectedScene === "string" && detectedScene) {
              jobRecord.scene = detectedScene;
              if (currentSession?.id === sessionId && uiState.sessionId === sessionId) {
                uiState.scene = detectedScene;
              }
            }
          },
          onFallback: (fallbackList) => {
            if (!Array.isArray(fallbackList) || fallbackList.length === 0) return;
            jobRecord.fallbackSuggestions = [...fallbackList];
          },
          onPreview: (previewList) => {
            if (!Array.isArray(previewList) || previewList.length === 0) {
              return;
            }
            if (jobRecord.fallbackSuggestions.length === 0) {
              jobRecord.fallbackSuggestions = [...previewList];
            }
            if (!settings.progressivePreview || forceRefresh) {
              return;
            }
            jobRecord.previewSuggestions = previewList;
            scheduleProgressivePreviewForJob(jobRecord);
          },
          onPartial: (partialList) => {
            if (!Array.isArray(partialList) || partialList.length === 0) return;
            jobRecord.streamedPartial = true;
            jobRecord.partialSuggestions = [...partialList];
            if (progressivePreviewTimer !== null) {
              window.clearTimeout(progressivePreviewTimer);
              progressivePreviewTimer = null;
            }
            if (currentSession?.id !== sessionId || currentSession.running || isTouchSwiping) return;
            if (isDraftMode && readComposerText(findComposerInput()).trim() !== cleanedDraft) return;
            if (!isDraftMode && !isComposerEmpty() && appendModeSessionId !== sessionId) return;
            uiState = createUiState({
              sessionId,
              status: "ready",
              suggestions: partialList,
              activeIndex: Math.min(uiState.activeIndex || 0, partialList.length - 1),
              provider: jobRecord.activeProvider || "local-http",
              scene: jobRecord.scene || "",
              draftMode: isDraftMode,
              draftSource: cleanedDraft,
              selectionMode: isSelectionMode,
              selectionSource: cleanedSelection,
              fallback: false,
              refining: true,
              seq: turnKeySeq,
            });
            render();
          },
          onProgress: (providerName) => {
            jobRecord.activeProvider = providerName;
            if (
              currentSession?.id === sessionId &&
              uiState.sessionId === sessionId &&
              uiState.status === "loading" &&
              uiState.activeProvider !== providerName
            ) {
              uiState.activeProvider = providerName;
              const timerNode = activeMount?.container?.querySelector?.(".cx-np-timer");
              if (timerNode) {
                const secs = Math.max(0, Math.floor((Date.now() - (uiState.loadingStartedAt || Date.now())) / 1000));
                timerNode.textContent = secs > 0 ? `${providerName} · ${secs}s` : providerName;
              }
            }
          },
          maxWaitMs: (timeoutSec + 12) * 1000,
        },
      );
    } catch (error) {
      stopPreviewAndPopoverTimers();
      if (pendingJobsBySession.get(sessionId) === jobRecord) {
        pendingJobsBySession.delete(sessionId);
      }
      if (disposed || api.signal?.aborted || jobRecord.aborted) return;
      if (currentSession?.id !== sessionId || currentSession.running) return;
      if (tryRecoverWithReadyFallback()) return;
      uiState = createUiState({
        sessionId,
        status: "error",
        draftMode: isDraftMode,
        draftSource: cleanedDraft,
        selectionMode: isSelectionMode,
        selectionSource: cleanedSelection,
        seq: turnKeySeq,
        errorReason: "invoke-error",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      render();
      return;
    }

    stopPreviewAndPopoverTimers();
    if (pendingJobsBySession.get(sessionId) === jobRecord) {
      pendingJobsBySession.delete(sessionId);
    }
    if (disposed || api.signal?.aborted || jobRecord.aborted) return;
    if (sessionRunningState.get(sessionId)) return;

    if (result?.ok && Array.isArray(result.suggestions) && result.suggestions.length > 0) {
      const isFallback = Boolean(result.fallback);
      const resultScene = typeof result.scene === "string" ? result.scene : "";
      const resolvedFp =
        (typeof result.turnFingerprint === "string" && result.turnFingerprint.trim()) ||
        turnFingerprint;
      if (!isDraftMode && !isSelectionMode) {
        rememberExcludedSuggestions(sessionId, result.suggestions);
        const batchEntry = {
          seq: turnKeySeq,
          turnFingerprint: resolvedFp,
          suggestions: result.suggestions,
          activeIndex: 0,
          provider: result.provider || "",
          scene: resultScene,
          elapsedMs: Number(result.elapsedMs) || 0,
          fallback: isFallback,
          dismissed: false,
        };
        pushBatchHistory(sessionId, batchEntry);
        if (!cleanedSteer) {
          setCacheEntry(sessionId, batchEntry);
        }
      }
      const applyFinalUi = () => {
        if (disposed || api.signal?.aborted) return;
        if (currentSession?.id !== sessionId || currentSession.running) return;
        if (isDraftMode && readComposerText(findComposerInput()).trim() !== cleanedDraft) return;
        uiState = createUiState({
          sessionId,
          status: "ready",
          suggestions: result.suggestions,
          provider: result.provider || "",
          scene: resultScene,
          draftMode: isDraftMode,
          draftSource: cleanedDraft,
          selectionMode: isSelectionMode,
          selectionSource: cleanedSelection,
          elapsedMs: Number(result.elapsedMs) || 0,
          fallback: isFallback,
          seq: turnKeySeq,
          turnFingerprint: resolvedFp,
        });
        render();
      };
      // Only update visible UI if viewing this session (defer cleanly if mid-swipe so card isn't ripped from finger).
      if (currentSession?.id === sessionId && !currentSession.running) {
        if (isTouchSwiping) {
          deferredAiUpgrade = applyFinalUi;
        } else {
          applyFinalUi();
        }
      }
      return;
    }

    if (result?.reason === "cancelled") {
      if (currentSession?.id === sessionId && uiState.sessionId === sessionId) {
        uiState = createUiState({ sessionId, status: "idle" });
        render();
      }
      return;
    }

    if (currentSession?.id === sessionId && !currentSession.running) {
      if (tryRecoverWithReadyFallback()) return;
      uiState = createUiState({
        sessionId,
        status: "error",
        draftMode: isDraftMode,
        draftSource: cleanedDraft,
        selectionMode: isSelectionMode,
        selectionSource: cleanedSelection,
        seq: turnKeySeq,
        errorReason: result?.reason || "error",
        errorMessage: typeof result?.message === "string" ? result.message.slice(0, 120) : "",
        errorSummary: typeof result?.triedSummary === "string" ? result.triedSummary.slice(0, 200) : "",
      });
      render();
    }
  }

  function scheduleTurnGeneration(sessionId, { expectFreshAfter = true } = {}) {
    if (!sessionId || mutedSessions.has(sessionId)) return;
    if (settings.lazyBackgroundTrigger && document.visibilityState === "hidden") {
      lazyPendingSessionId = sessionId;
      return;
    }
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    const expectSeqAfter = expectFreshAfter ? lastSeenSeqBySession.get(sessionId) || 0 : 0;
    const expectFingerprint = expectFreshAfter ? lastSeenFingerprintBySession.get(sessionId) || "" : "";
    settleTimer = window.setTimeout(() => {
      settleTimer = null;
      void generateSuggestionsForActive({
        forceRefresh: false,
        manual: false,
        attempt: 0,
        expectSeqAfter,
        expectFingerprint,
      });
    }, PROJECTION_RETRY_DELAYS_MS[0]);
  }

  function handleSessionChange(nextSession) {
    if (disposed || api.signal?.aborted) return;

    const prevSession = currentSession;
    const prevId = prevSession?.id ?? null;
    const nextId = nextSession?.id ?? null;
    const prevKnownRunning = nextId ? sessionRunningState.get(nextId) : undefined;
    const nextRunning = Boolean(nextSession?.running);

    currentSession = nextSession ?? null;
    if (nextId) {
      sessionRunningState.set(nextId, nextRunning);
    }

    if (nextId !== prevId) {
      sessionSwitchedAt = Date.now();
      appendModeSessionId = null;
      activeSelectionText = "";
      hideSelectionFab();
      closeFloatingMenus();
      // Do NOT cancel prevId's in-flight backend job — let it finish and cache in the background!
      // Only clear pending local timers/fetches and unmount the old session's DOM bar.
      clearPendingWork({ cancelBackend: false });
      unmountBar();
      unmountManualTrigger();
      deferredTurnSessionId = null;

      const cached = nextId ? suggestionCache.get(nextId) : null;
      const inFlight = nextId ? pendingJobsBySession.get(nextId) : null;
      deferredAiUpgrade = null;

      if (cached && !nextRunning && !cached.dismissed && cached.suggestions.length > 0) {
        uiState = createUiState({
          sessionId: nextId,
          status: "ready",
          suggestions: cached.suggestions,
          activeIndex: Number(cached.activeIndex) || 0,
          provider: cached.provider,
          scene: cached.scene || "",
          elapsedMs: cached.elapsedMs || 0,
          fallback: Boolean(cached.fallback),
          seq: cached.seq,
        });
      } else if (inFlight && !nextRunning) {
        const elapsedSinceStart = Date.now() - (inFlight.startedAt || 0);
        const canRestorePartial =
          Boolean(inFlight.streamedPartial) &&
          Array.isArray(inFlight.partialSuggestions) &&
          inFlight.partialSuggestions.length > 0;
        const canRestorePreview =
          !canRestorePartial &&
          settings.progressivePreview &&
          Array.isArray(inFlight.previewSuggestions) &&
          inFlight.previewSuggestions.length > 0 &&
          (inFlight.previewVisible || elapsedSinceStart >= PROGRESSIVE_PREVIEW_DELAY_MS);
        if (canRestorePartial) {
          uiState = createUiState({
            sessionId: nextId,
            status: "ready",
            suggestions: [...inFlight.partialSuggestions],
            provider: inFlight.activeProvider || "local-http",
            scene: inFlight.scene || "",
            draftMode: Boolean(inFlight.draftMode),
            draftSource: inFlight.draftSource || "",
            selectionMode: Boolean(inFlight.selectionMode),
            selectionSource: inFlight.selectionSource || "",
            fallback: false,
            refining: true,
            seq: inFlight.seq,
          });
        } else if (canRestorePreview) {
          inFlight.previewVisible = true;
          uiState = createUiState({
            sessionId: nextId,
            status: "ready",
            suggestions: inFlight.previewSuggestions,
            provider: "local-preview",
            scene: inFlight.scene || "",
            draftMode: Boolean(inFlight.draftMode),
            draftSource: inFlight.draftSource || "",
            selectionMode: Boolean(inFlight.selectionMode),
            selectionSource: inFlight.selectionSource || "",
            fallback: true,
            refining: true,
            seq: inFlight.seq,
          });
        } else {
          uiState = createUiState({
            sessionId: nextId,
            status: "loading",
            activeProvider: inFlight.activeProvider || "",
            scene: inFlight.scene || "",
            draftMode: Boolean(inFlight.draftMode),
            draftSource: inFlight.draftSource || "",
            selectionMode: Boolean(inFlight.selectionMode),
            selectionSource: inFlight.selectionSource || "",
            loadingStartedAt: inFlight.startedAt,
            seq: inFlight.seq,
          });
          if (
            !inFlight.streamedPartial &&
            settings.progressivePreview &&
            Array.isArray(inFlight.previewSuggestions) &&
            inFlight.previewSuggestions.length > 0
          ) {
            const rem = Math.max(0, PROGRESSIVE_PREVIEW_DELAY_MS - elapsedSinceStart);
            progressivePreviewTimer = window.setTimeout(() => {
              progressivePreviewTimer = null;
              const draftStillMatches = inFlight.draftMode
                ? readComposerText(findComposerInput()).trim() === inFlight.draftSource
                : isComposerEmpty();
              if (
                disposed ||
                api.signal?.aborted ||
                inFlight.aborted ||
                inFlight.streamedPartial ||
                pendingJobsBySession.get(nextId) !== inFlight ||
                currentSession?.id !== nextId ||
                currentSession.running ||
                uiState.sessionId !== nextId ||
                uiState.status !== "loading" ||
                !draftStillMatches
              ) {
                return;
              }
              inFlight.previewVisible = true;
              uiState = createUiState({
                sessionId: nextId,
                status: "ready",
                suggestions: inFlight.previewSuggestions,
                provider: "local-preview",
                scene: inFlight.scene || "",
                draftMode: Boolean(inFlight.draftMode),
                draftSource: inFlight.draftSource || "",
                selectionMode: Boolean(inFlight.selectionMode),
                selectionSource: inFlight.selectionSource || "",
                fallback: true,
                refining: true,
                seq: inFlight.seq,
              });
              render();
            }, rem);
          }
        }
      } else {
        uiState = createUiState({ sessionId: nextId, status: "idle" });
      }
      render();

      // Re-render once after React finishes mounting the newly active session's composer DOM.
      postSwitchRenderTimer = window.setTimeout(() => {
        postSwitchRenderTimer = null;
        if (!disposed && !api.signal?.aborted && currentSession?.id === nextId) {
          render();
        }
      }, 120);

      if (nextId && !nextRunning && !nextSession.isBlank) {
        const finishedWhileAway = prevKnownRunning === true;
        const wasSuperseded = needsResumeSessions.delete(nextId);
        if ((finishedWhileAway || wasSuperseded) && settings.enabled) {
          scheduleTurnGeneration(nextId, { expectFreshAfter: false });
        } else if (cached && !inFlight) {
          void verifyInMemoryCacheFreshness(nextId, cached);
        } else if (!cached && !inFlight) {
          void hydratePersistedCache(nextId);
        }
      }
      return;
    }

    if (nextId && nextRunning) {
      deferredTurnSessionId = null;
      if (lazyPendingSessionId === nextId) lazyPendingSessionId = null;
      needsResumeSessions.delete(nextId);
      suggestionCache.delete(nextId);
      batchHistoryBySession.delete(nextId);
      activeSelectionText = "";
      hideSelectionFab();
      const inFlight = pendingJobsBySession.get(nextId);
      if (inFlight) inFlight.aborted = true;
      if (uiState.status !== "idle" || triggerMount || inFlight) {
        clearPendingWork({ cancelBackend: Boolean(inFlight), sessionId: nextId });
        uiState = createUiState({ sessionId: nextId, status: "idle" });
        render();
      }
      return;
    }

    if (nextId && prevKnownRunning === true && !nextRunning && !nextSession.isBlank) {
      if (settings.enabled) {
        if (isComposerEmpty()) {
          scheduleTurnGeneration(nextId);
        } else {
          deferredTurnSessionId = nextId;
        }
      }
    }
  }

  function handleComposerActivity(event) {
    if (disposed || api.signal?.aborted) return;
    if (suppressOwnInputEvent) return;
    if (event?.type === "input") {
      justFilledUntil = 0;
      appendModeSessionId = null;
    } else if (Date.now() < justFilledUntil) {
      return;
    }
    const inputEl = findComposerInput();
    if (!inputEl) return;
    if (event?.target && event.target !== inputEl && !inputEl.contains(event.target)) return;

    const empty = isComposerEmpty(inputEl);
    if (!empty) {
      if (appendModeSessionId === currentSession?.id) return;
      if (isDraftModeAligned(inputEl)) return;
      if (uiState.draftMode) {
        uiState.draftMode = false;
        uiState.draftSource = "";
        uiState.status = "idle";
      }
      if ((uiState.status === "loading" || uiState.refining) && currentSession?.id) {
        const inFlight = pendingJobsBySession.get(currentSession.id);
        if (inFlight) inFlight.aborted = true;
        clearPendingWork({ cancelBackend: true, sessionId: currentSession.id });
        uiState.status = "idle";
        uiState.refining = false;
      }
      unmountBar();
      renderManualTrigger();
    } else if (uiState.draftMode) {
      uiState.draftMode = false;
      uiState.draftSource = "";
      const cached = currentSession?.id ? suggestionCache.get(currentSession.id) : null;
      if (cached && !cached.dismissed && cached.suggestions.length > 0) {
        uiState = createUiState({
          sessionId: currentSession.id,
          status: "ready",
          suggestions: cached.suggestions,
          activeIndex: Number(cached.activeIndex) || 0,
          provider: cached.provider,
          scene: cached.scene || "",
          elapsedMs: cached.elapsedMs || 0,
          fallback: Boolean(cached.fallback),
          seq: cached.seq,
        });
        render();
      } else {
        uiState.status = "idle";
        render();
      }
    } else if (uiState.status === "ready" && !uiState.dismissed) {
      render();
    } else if (
      deferredTurnSessionId &&
      currentSession?.id === deferredTurnSessionId &&
      !currentSession.running &&
      settings.enabled
    ) {
      const targetId = deferredTurnSessionId;
      deferredTurnSessionId = null;
      scheduleTurnGeneration(targetId);
    } else {
      renderManualTrigger();
    }
  }

  function handleKeyDown(event) {
    if (disposed || api.signal?.aborted) return;

    // Never intercept typing inside our own floating steer/project-guidance inputs (except Escape).
    if (event.target?.classList?.contains?.("cx-np-steer-input")) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeFloatingMenus();
      }
      return;
    }

    if (event.key === "Escape") {
      if (selectionFabEl) {
        hideSelectionFab();
      }
      if (shouldShowBar()) {
        const inBar = Boolean(activeMount?.container?.contains(event.target));
        const inputEl = findComposerInput();
        const inEligibleComposer = Boolean(
          inputEl && isElementFocused(inputEl) && (isComposerEmpty(inputEl) || isDraftModeAligned(inputEl)),
        );
        if (inBar || inEligibleComposer) {
          event.preventDefault();
          dismissActiveBar({ focusComposer: inBar });
          return;
        }
      }
    }

    if (
      settings.tabAcceptFirst &&
      event.key === "Tab" &&
      !event.isComposing &&
      event.keyCode !== 229 &&
      !event.repeat &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      shouldShowBar() &&
      uiState.status === "ready" &&
      uiState.suggestions.length > 0
    ) {
      const inputEl = findComposerInput();
      const eligible = Boolean(
        inputEl && isElementFocused(inputEl) && (isComposerEmpty(inputEl) || isDraftModeAligned(inputEl)),
      );
      if (eligible) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        if (event.shiftKey && uiState.suggestions.length > 1) {
          cycleSuggestion(1);
        } else if (!event.shiftKey) {
          const idx = Math.max(0, Math.min(uiState.suggestions.length - 1, uiState.activeIndex || 0));
          applySuggestion(uiState.suggestions[idx], { send: false, index: idx });
        }
        return;
      }
    }

    // Alt/Option+[ or ] cycles through suggestions without leaving the composer.
    if (
      event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      shouldShowBar() &&
      uiState.status === "ready" &&
      uiState.suggestions.length > 1
    ) {
      if (event.code === "BracketRight" || event.key === "]") {
        event.preventDefault();
        event.stopPropagation();
        cycleSuggestion(1);
        return;
      }
      if (event.code === "BracketLeft" || event.key === "[") {
        event.preventDefault();
        event.stopPropagation();
        cycleSuggestion(-1);
        return;
      }
    }

    if (
      event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      (event.code === "KeyG" || event.key === "g" || event.key === "G")
    ) {
      if (currentSession?.id && !currentSession.isBlank && !currentSession.running) {
        const draftText = readComposerText(findComposerInput()).trim();
        const selectionInfo = !draftText ? readValidConversationSelection() : null;
        if (selectionInfo?.text) {
          event.preventDefault();
          event.stopPropagation();
          hideSelectionFab();
          void generateSuggestionsForActive({
            forceRefresh: true,
            manual: true,
            selectedText: selectionInfo.text,
          });
          return;
        }
        if (draftText.length === 0 || draftText.length >= 2) {
          event.preventDefault();
          event.stopPropagation();
          void generateSuggestionsForActive({
            forceRefresh: Boolean(draftText),
            manual: true,
            draftText,
          });
          return;
        }
      }
    }

    if (
      event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      (event.code === "KeyZ" || event.key === "z" || event.key === "Z") &&
      shouldShowBar() &&
      uiState.status === "ready" &&
      canRestorePrevBatch(currentSession?.id)
    ) {
      event.preventDefault();
      event.stopPropagation();
      restorePrevBatch();
      return;
    }

    if (
      event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      (event.code === "KeyR" || event.key === "r" || event.key === "R") &&
      shouldShowBar() &&
      uiState.status === "ready"
    ) {
      event.preventDefault();
      event.stopPropagation();
      void generateSuggestionsForActive({
        forceRefresh: true,
        manual: true,
        draftText: uiState.draftMode ? uiState.draftSource : "",
        selectedText: uiState.selectionMode ? uiState.selectionSource : "",
      });
      return;
    }

    if (event.altKey && !event.shiftKey && shouldShowBar() && uiState.status === "ready") {
      const codeMatch = /^Digit([123])$/.exec(event.code || "");
      const digit = codeMatch
        ? codeMatch[1]
        : event.key === "1" || event.key === "2" || event.key === "3"
          ? event.key
          : null;
      if (!digit) return;
      const idx = Number(digit) - 1;
      const chosen = uiState.suggestions[idx];
      if (!chosen) return;
      event.preventDefault();
      event.stopPropagation();
      const send = settings.clickAction === "send" || Boolean(event.metaKey || event.ctrlKey);
      applySuggestion(chosen, { send, index: idx });
    }
  }

  function applySettings(nextValues) {
    const prev = settings;
    settings = normalizeSettings(nextValues);
    if (!settings.enabled && uiState.status === "loading") {
      clearPendingWork({ cancelBackend: true });
      uiState.status = "idle";
    }
    if (prev.placement !== settings.placement) {
      unmountBar();
    }
    if (prev.showManualTrigger !== settings.showManualTrigger) {
      unmountManualTrigger();
    }
    render();
  }

  const stopSessionWatch =
    sessionSource && typeof sessionSource.onChange === "function"
      ? sessionSource.onChange(handleSessionChange)
      : () => {};

  const stopStorageWatch =
    api.storage && typeof api.storage.onChange === "function"
      ? api.storage.onChange((values) => {
          if (!disposed && !api.signal?.aborted) applySettings(values);
        })
      : () => {};

  // Optional thread-tree watcher to detect background sessions finishing while user is viewing another thread.
  const stopTreeWatch =
    api.threads && typeof api.threads.watchTree === "function"
      ? api.threads.watchTree((snapshot) => {
          if (disposed || api.signal?.aborted || !snapshot) return;
          for (const row of extractTreeRunningStates(snapshot)) {
            const { id, running, updatedAtMs } = row;
            const prevRunning = sessionRunningState.get(id);
            const prevUpdatedAt = lastTreeUpdatedAtBySession.get(id) || 0;
            sessionRunningState.set(id, running);
            if (updatedAtMs > 0) lastTreeUpdatedAtBySession.set(id, updatedAtMs);
            if (id === currentSession?.id) continue;
            if (running) {
              suggestionCache.delete(id);
            } else if (
              prevRunning === true ||
              (prevUpdatedAt > 0 && updatedAtMs > prevUpdatedAt && suggestionCache.has(id))
            ) {
              suggestionCache.delete(id);
              needsResumeSessions.add(id);
            }
          }
        })
      : () => {};

  // Optional settled-message hook (CodexHost builds exposing api.conversation.observeMessages).
  const stopMessageWatch =
    api.conversation && typeof api.conversation.observeMessages === "function"
      ? api.conversation.observeMessages(
          (message) => {
            if (disposed || api.signal?.aborted || !settings.enabled) return;
            if (!message || message.isStreaming) return;
            const role = typeof message.role === "string" ? message.role : "";
            if (role && role !== "assistant") return;
            const session = currentSession;
            if (!session?.id || session.isBlank || session.running) return;
            if (
              typeof message.sessionId === "string" &&
              message.sessionId.length > 0 &&
              message.sessionId !== session.id
            ) {
              return;
            }
            const msgKey =
              (typeof message.nodeKey === "string" && message.nodeKey) ||
              (typeof message.messageId === "string" && message.messageId) ||
              "";
            let seenKeys = seenObservedKeysBySession.get(session.id);
            if (!seenKeys) {
              seenKeys = new Set();
              seenObservedKeysBySession.set(session.id, seenKeys);
            }
            const msgTurn =
              typeof message.turn === "number" && Number.isFinite(message.turn) && message.turn > 0
                ? Math.trunc(message.turn)
                : 0;
            const prevMaxTurn = maxObservedTurnBySession.get(session.id) || 0;

            // Ignore initial historical message mount bursts right after switching sessions,
            // while recording their keys/turns as baseline so later scroll/remount won't re-fire.
            if (Date.now() - sessionSwitchedAt < SWITCH_OBSERVE_QUIET_MS) {
              if (msgKey) seenKeys.add(msgKey);
              if (msgTurn > prevMaxTurn) maxObservedTurnBySession.set(session.id, msgTurn);
              return;
            }
            if (msgKey && seenKeys.has(msgKey)) return;
            if (msgTurn > 0 && prevMaxTurn > 0 && msgTurn <= prevMaxTurn) {
              if (msgKey) seenKeys.add(msgKey);
              return;
            }
            if (msgKey) {
              seenKeys.add(msgKey);
              if (seenKeys.size > 120) {
                const oldest = seenKeys.values().next().value;
                seenKeys.delete(oldest);
              }
            }
            if (msgTurn > prevMaxTurn) maxObservedTurnBySession.set(session.id, msgTurn);

            const msgSeq = Number(message.seq) || 0;
            const seenSeq = lastSeenSeqBySession.get(session.id) || 0;
            // In turn-and-updated mode, only react once we have an established baseline for this session.
            if (
              settings.triggerScope !== "any-finished" &&
              seenSeq === 0 &&
              !lastSeenFingerprintBySession.has(session.id) &&
              prevMaxTurn === 0
            ) {
              return;
            }
            if (msgSeq > 0 && msgSeq <= seenSeq) return;
            if (uiState.sessionId === session.id && uiState.status === "loading") return;
            if (isComposerEmpty()) {
              scheduleTurnGeneration(session.id, { expectFreshAfter: true });
            } else {
              deferredTurnSessionId = session.id;
            }
          },
          { includeStreaming: false },
        )
      : () => {};

  const unregisterSettingsPage =
    api.settings && typeof api.settings.registerPage === "function"
      ? api.settings.registerPage({
          id: "next-prompt-diagnostics",
          title: { en: "Next Prompt CLI Diagnostics", "zh-CN": "下一步建议诊断" },
          render(container, pageSignal) {
            return renderDiagnosticsSettingsPage(
              container,
              pageSignal,
              api,
              () => settings,
              (info) => {
                if (info?.unmutedAll) {
                  mutedSessions.clear();
                  unmountManualTrigger();
                  render();
                } else {
                  suggestionCache.clear();
                  lastSeenFingerprintBySession.clear();
                }
              },
            );
          },
        })
      : () => {};

  const handleResize = () => {
    if (disposed || api.signal?.aborted || !activeMount?.container?.isConnected) return;
    syncMountAlignment(activeMount.container, activeMount.container.dataset.cxNpPlacement || settings.placement);
  };

  let resizeObserver = null;
  let observedSeat = null;
  let observedInput = null;
  const ensureResizeObserver = () => {
    if (typeof window.ResizeObserver !== "function") return;
    const seat = findComposerSeat();
    const inputEl = findComposerInput();
    if ((!seat && !inputEl) || (seat === observedSeat && inputEl === observedInput)) return;
    resizeObserver?.disconnect();
    observedSeat = seat;
    observedInput = inputEl;
    resizeObserver = new window.ResizeObserver(() => handleResize());
    if (seat) resizeObserver.observe(seat);
    if (inputEl && inputEl !== seat) resizeObserver.observe(inputEl);
  };

  const handleVisibilityChange = () => {
    if (disposed || api.signal?.aborted || document.visibilityState === "hidden") return;
    if (
      lazyPendingSessionId &&
      currentSession?.id === lazyPendingSessionId &&
      !currentSession.running &&
      settings.enabled &&
      isComposerEmpty()
    ) {
      const targetId = lazyPendingSessionId;
      lazyPendingSessionId = null;
      scheduleTurnGeneration(targetId);
      return;
    }
    if (shouldShowBar()) {
      if (!activeMount || !activeMount.container?.isConnected) {
        render();
      } else {
        handleResize();
      }
    } else {
      renderManualTrigger();
    }
  };

  document.addEventListener("input", handleComposerActivity, true);
  document.addEventListener("keyup", handleComposerActivity, true);
  document.addEventListener("keydown", handleKeyDown, true);
  document.addEventListener("mouseup", scheduleSelectionCheck, true);
  document.addEventListener("selectionchange", scheduleSelectionCheck);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("resize", handleResize);
  window.visualViewport?.addEventListener?.("resize", handleResize);

  const runDomCheck = () => {
    domThrottleTimer = null;
    if (disposed || api.signal?.aborted) return;
    compatSession?.resync();
    ensureResizeObserver();
    if (shouldShowBar()) {
      if (!activeMount || !activeMount.container?.isConnected) {
        render();
      } else {
        handleResize();
      }
    } else {
      if (activeMount) unmountBar();
      renderManualTrigger();
    }
  };

  const scheduleDomCheck = () => {
    if (disposed || api.signal?.aborted || domThrottleTimer !== null) return;
    domThrottleTimer = window.setTimeout(runDomCheck, DOM_OBSERVER_THROTTLE_MS);
  };

  const observer = new MutationObserver(scheduleDomCheck);
  const observeRoot = document.querySelector('[data-cx-region="app"]') ?? document.body;
  if (observeRoot) {
    observer.observe(observeRoot, {
      childList: true,
      subtree: true,
      ...(compatSession
        ? { attributes: true, attributeFilter: ["data-conversation-session"] }
        : {}),
    });
  }

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    for (const job of pendingJobsBySession.values()) job.aborted = true;
    pendingJobsBySession.clear();
    needsResumeSessions.clear();
    clearPendingWork({ cancelBackend: true });
    stopSessionWatch();
    stopStorageWatch();
    if (typeof stopTreeWatch === "function") stopTreeWatch();
    if (typeof stopMessageWatch === "function") stopMessageWatch();
    if (typeof unregisterSettingsPage === "function") unregisterSettingsPage();
    compatSession?.dispose();
    observer.disconnect();
    resizeObserver?.disconnect();
    resizeObserver = null;
    observedSeat = null;
    observedInput = null;
    if (domThrottleTimer !== null) {
      window.clearTimeout(domThrottleTimer);
      domThrottleTimer = null;
    }
    document.removeEventListener("input", handleComposerActivity, true);
    document.removeEventListener("keyup", handleComposerActivity, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    document.removeEventListener("mouseup", scheduleSelectionCheck, true);
    document.removeEventListener("selectionchange", scheduleSelectionCheck);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("resize", handleResize);
    window.visualViewport?.removeEventListener?.("resize", handleResize);
    hideSelectionFab();
    unmountBar();
    unmountManualTrigger();
  };

  api.signal?.addEventListener?.("abort", cleanup, { once: true });

  const bootstrap = () => {
    if (disposed || api.signal?.aborted) return;
    void loadPersistedPrefs();
    render();
    if (currentSession?.id && !currentSession.isBlank && !currentSession.running) {
      void hydratePersistedCache(currentSession.id);
    }
  };

  if (api.storage && typeof api.storage.get === "function") {
    void api.storage
      .get()
      .then((values) => {
        if (!disposed && !api.signal?.aborted) applySettings(values);
      })
      .catch(() => undefined)
      .finally(bootstrap);
  } else {
    bootstrap();
  }

  return cleanup;
}
