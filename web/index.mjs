const DEFAULT_SETTINGS = {
  enabled: true,
  provider: "follow",
  suggestionCount: "3",
  placement: "above",
  clickAction: "fill",
  tabAcceptFirst: true,
  showManualTrigger: true,
  modelOverride: "",
  contextMessages: "8",
  timeoutSec: "30",
};

const VALID_PROVIDERS = new Set(["follow", "claude", "codex", "opencode"]);
const VALID_COUNTS = new Set(["1", "2", "3"]);
const VALID_PLACEMENTS = new Set(["above", "below"]);
const VALID_CLICK_ACTIONS = new Set(["fill", "send"]);
const VALID_CONTEXT_MESSAGES = new Set(["4", "8", "12"]);
const VALID_TIMEOUTS = new Set(["15", "30", "45"]);

const PROJECTION_RETRY_DELAYS_MS = [180, 420, 850];
const DOM_OBSERVER_THROTTLE_MS = 80;
const COMPAT_POLL_INTERVAL_MS = 2500;
const MAX_CACHE_ENTRIES = 64;
const MAX_HISTORY_TEXT_CHARS = 2400;
const MAX_TOOL_HINT_CHARS = 140;
const SVG_NS = "http://www.w3.org/2000/svg";

const COPY = {
  en: {
    regionLabel: "Next prompt suggestions",
    generating: "Generating next replies…",
    refresh: "Regenerate suggestions (Alt+R)",
    dismiss: "Dismiss suggestions (Esc)",
    retry: "Retry",
    manualTrigger: "Suggest next replies (Alt+G)",
    fillHint: "Click to fill · Cmd/Ctrl+Click to send",
    sendHint: "Click to send · Alt/Shift+Click to fill only",
    tabHint: "Tab to fill",
    viaProvider: (p, sec) => (sec ? `via ${p} · ${sec}s` : `via ${p}`),
    failedPrefix: "Suggestion unavailable",
    noProvider: "No authenticated local CLI found (claude / codex / opencode)",
    timeout: "Suggestion timed out",
  },
  zh: {
    regionLabel: "下一步输入建议",
    generating: "正在生成下一步建议…",
    refresh: "重新生成建议 (⌥R / Alt+R)",
    dismiss: "隐藏建议 (Esc)",
    retry: "重试",
    manualTrigger: "生成下一步输入建议 (⌥G / Alt+G)",
    fillHint: "单击填入 · Cmd/Ctrl+单击直接发送",
    sendHint: "单击直接发送 · Alt/Shift+单击仅填入",
    tabHint: "按 Tab 一键填入",
    viaProvider: (p, sec) => (sec ? `由 ${p} 生成 · ${sec}s` : `由 ${p} 生成`),
    failedPrefix: "建议生成失败",
    noProvider: "未检测到已登录的本机 CLI（claude / codex / opencode）",
    timeout: "建议生成超时",
  },
};

function getCopy() {
  const lang = (
    document.documentElement?.lang ||
    (typeof navigator !== "undefined" ? navigator.language : "") ||
    "en"
  ).toLowerCase();
  return lang.startsWith("zh") ? COPY.zh : COPY.en;
}

function getUiLocale() {
  const lang = (
    document.documentElement?.lang ||
    (typeof navigator !== "undefined" ? navigator.language : "") ||
    "en"
  ).trim();
  return lang || "en";
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const enabled = typeof src.enabled === "boolean" ? src.enabled : DEFAULT_SETTINGS.enabled;
  const provider =
    typeof src.provider === "string" && VALID_PROVIDERS.has(src.provider)
      ? src.provider
      : DEFAULT_SETTINGS.provider;
  const suggestionCount =
    typeof src.suggestionCount === "string" && VALID_COUNTS.has(src.suggestionCount)
      ? src.suggestionCount
      : DEFAULT_SETTINGS.suggestionCount;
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
  const modelOverride = typeof src.modelOverride === "string" ? src.modelOverride.trim() : "";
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
    provider,
    suggestionCount,
    placement,
    clickAction,
    tabAcceptFirst,
    showManualTrigger,
    modelOverride,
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

export function normalizeHistoryRecord(record) {
  if (!record || typeof record !== "object" || record.type !== "event") return null;
  const event = record.event;
  if (!event || typeof event !== "object") return null;
  const type = typeof event.type === "string" ? event.type : "";
  const data = event.data && typeof event.data === "object" ? event.data : {};
  const seq = typeof event.seq === "number" && Number.isFinite(event.seq) ? event.seq : 0;

  let role = null;
  let text = "";

  if (type === "user/message" || type === "message/user" || data.role === "user") {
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
    // Real CodexHost stores assistant blocks inside `data.message.content`.
    const msgObj = data.message && typeof data.message === "object" ? data.message : data;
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
    const name =
      (typeof msgObj.source?.name === "string" ? msgObj.source.name : "") ||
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
  return {
    seq,
    role,
    text:
      trimmed.length > MAX_HISTORY_TEXT_CHARS
        ? `${trimmed.slice(0, MAX_HISTORY_TEXT_CHARS)}…`
        : trimmed,
  };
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

export async function fetchSessionContext(sessionId, { maxMessages = 8, signal, fetcher } = {}) {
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

  const page = await callSessionRpc(
    "session/page",
    {
      address: { sessionId },
      throughSeq,
      maxMessages: Math.max(16, maxMessages * 3),
    },
    signal,
    fetcher,
  );

  const records = Array.isArray(page?.records) ? page.records : [];
  const normalized = [];
  for (const record of records) {
    const item = normalizeHistoryRecord(record);
    if (item) normalized.push(item);
  }

  let lastAssistantSeq = 0;
  let lastNonToolRole = null;
  for (let i = normalized.length - 1; i >= 0; i--) {
    if (normalized[i].role !== "tool" && normalized[i].role !== "tool_error") {
      lastNonToolRole = normalized[i].role;
      if (normalized[i].role === "assistant") {
        lastAssistantSeq = normalized[i].seq || throughSeq;
      }
      break;
    }
  }

  return {
    throughSeq,
    lastAssistantSeq,
    lastNonToolRole,
    harnessId,
    title,
    messages: normalized.slice(-Math.max(4, maxMessages)),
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
      '[data-cx-web-ext-mount="next-prompt"], .cx-np-root, .cx-np-dock-trigger',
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

export function fillComposerInput(el, text) {
  if (!el || typeof text !== "string") return false;
  try {
    el.focus();
  } catch {
    // ignore
  }

  if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement?.prototype
        : window.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (descriptor && typeof descriptor.set === "function") {
      descriptor.set.call(el, text);
    } else {
      el.value = text;
    }
    dispatchInputEvents(el, text);
    try {
      if (typeof el.setSelectionRange === "function") {
        el.setSelectionRange(text.length, text.length);
      }
    } catch {
      // ignore
    }
    return true;
  }

  let insertedViaExec = false;
  try {
    const selection = window.getSelection?.();
    if (selection && typeof document.createRange === "function") {
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (typeof document.execCommand === "function") {
      insertedViaExec = Boolean(document.execCommand("insertText", false, text));
    }
  } catch {
    insertedViaExec = false;
  }

  if (!insertedViaExec || readComposerText(el).trim() !== text.trim()) {
    el.textContent = text;
    dispatchInputEvents(el, text);
  }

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

export function triggerComposerSend(inputEl) {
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

  const keyEvent = new KeyboardEvent("keydown", {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  });
  inputEl.dispatchEvent(keyEvent);
  return true;
}

function mountSuggestionHost(api, placement) {
  if (placement === "above") {
    const seat = findComposerSeat();
    if (seat) {
      const mounted = api.dom.mount(seat, "prepend");
      if (mounted) return { mount: mounted, actualPlacement: "above" };
    }
    const inputEl = findComposerInput();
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

/**
 * Compatibility session source for CodexHost builds before `api.session` (pre-0.29).
 */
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
      // Keep last known state on transient network failure.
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

export function activate(api) {
  let settings = normalizeSettings(null);
  let disposed = false;
  let activeMount = null;
  let mountedPlacement = null;
  let triggerMount = null;
  let domThrottleTimer = null;
  let settleTimer = null;
  let activeFetchController = null;
  let requestToken = 0;

  const hasNativeSession = Boolean(api.session && typeof api.session.getActive === "function");
  const compatSession = hasNativeSession ? null : createCompatSessionSource(api.signal);
  const sessionSource = hasNativeSession ? api.session : compatSession;

  let currentSession = sessionSource?.getActive?.() ?? null;
  const sessionRunningState = new Map();
  const lastSeenSeqBySession = new Map();
  let deferredTurnSessionId = null;

  if (currentSession?.id) {
    sessionRunningState.set(currentSession.id, Boolean(currentSession.running));
  }

  // LRU-bounded cache: sessionId -> { seq, suggestions, provider, elapsedMs, dismissed }
  const suggestionCache = new Map();

  let uiState = {
    sessionId: currentSession?.id ?? null,
    status: "idle", // "idle" | "loading" | "ready" | "error"
    suggestions: [],
    provider: "",
    elapsedMs: 0,
    seq: 0,
    errorReason: "",
    errorMessage: "",
    dismissed: false,
  };

  function setCacheEntry(sessionId, entry) {
    if (!sessionId) return;
    if (suggestionCache.has(sessionId)) suggestionCache.delete(sessionId);
    suggestionCache.set(sessionId, entry);
    while (suggestionCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = suggestionCache.keys().next().value;
      suggestionCache.delete(oldestKey);
    }
  }

  function clearPendingWork({ cancelBackend = false } = {}) {
    requestToken += 1;
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (activeFetchController) {
      try {
        activeFetchController.abort();
      } catch {
        // ignore
      }
      activeFetchController = null;
    }
    if (cancelBackend && api.backend && typeof api.backend.invoke === "function") {
      void api.backend.invoke("cancel", {}).catch(() => undefined);
    }
  }

  function unmountBar() {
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
    if (!currentSession || !currentSession.id || currentSession.isBlank || currentSession.running) {
      return false;
    }
    if (uiState.sessionId !== currentSession.id) return false;
    if (uiState.dismissed) return false;
    if (uiState.status === "idle") return false;
    if (!isComposerEmpty()) return false;
    return true;
  }

  function shouldShowManualTrigger() {
    if (disposed || api.signal?.aborted) return false;
    if (!settings.showManualTrigger) return false;
    if (!currentSession || !currentSession.id || currentSession.isBlank || currentSession.running) {
      return false;
    }
    if (shouldShowBar()) return false;
    if (!isComposerEmpty()) return false;
    return true;
  }

  function renderManualTrigger() {
    if (!shouldShowManualTrigger()) {
      unmountManualTrigger();
      return;
    }
    if (triggerMount && triggerMount.container?.isConnected) return;
    unmountManualTrigger();

    const mounted = mountDockTriggerHost(api);
    if (!mounted) return;
    triggerMount = mounted;
    triggerMount.container.dataset.cxNpRole = "trigger";

    const copy = getCopy();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cx-np-dock-trigger";
    btn.title = copy.manualTrigger;
    btn.setAttribute("aria-label", copy.manualTrigger);
    btn.appendChild(createSparkleIcon(12));
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void generateSuggestionsForActive({ forceRefresh: false, manual: true });
    });

    triggerMount.container.textContent = "";
    triggerMount.container.appendChild(btn);
  }

  function applySuggestion(text, { send = false } = {}) {
    const inputEl = findComposerInput();
    if (!inputEl) return;

    const filled = fillComposerInput(inputEl, text);
    if (!filled) return;

    if (send) {
      uiState.status = "idle";
      deferredTurnSessionId = null;
    }
    unmountBar();
    unmountManualTrigger();

    if (send) {
      const schedule =
        typeof window.requestAnimationFrame === "function"
          ? (fn) => window.requestAnimationFrame(() => window.setTimeout(fn, 16))
          : (fn) => window.setTimeout(fn, 24);
      schedule(() => {
        if (disposed || api.signal?.aborted) return;
        triggerComposerSend(inputEl);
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
    iconWrap.appendChild(createSparkleIcon(13));
    root.appendChild(iconWrap);

    if (uiState.status === "loading") {
      root.dataset.state = "loading";
      const list = document.createElement("div");
      list.className = "cx-np-list cx-np-list--skeleton";
      list.setAttribute("aria-label", copy.generating);

      const skeletonCount = Math.max(1, Math.min(3, Number(settings.suggestionCount) || 3));
      const widths = ["148px", "186px", "132px"];
      for (let i = 0; i < skeletonCount; i++) {
        const skel = document.createElement("span");
        skel.className = "cx-np-skeleton";
        skel.style.width = widths[i % widths.length];
        list.appendChild(skel);
      }
      root.appendChild(list);
    } else if (uiState.status === "ready") {
      root.dataset.state = "ready";
      const list = document.createElement("div");
      list.className = "cx-np-list";

      const actionHint = settings.clickAction === "send" ? copy.sendHint : copy.fillHint;
      const elapsedSec =
        uiState.elapsedMs > 0 ? (uiState.elapsedMs / 1000).toFixed(1) : "";
      const providerNote = uiState.provider
        ? ` · ${copy.viaProvider(uiState.provider, elapsedSec)}`
        : "";

      uiState.suggestions.forEach((text, index) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cx-np-pill";
        btn.dataset.index = String(index);
        const firstTabNote =
          index === 0 && settings.tabAcceptFirst ? ` · ${copy.tabHint}` : "";
        btn.title = `${text}\n${actionHint}${firstTabNote}${providerNote}`;

        const kbd = document.createElement("span");
        kbd.className = "cx-np-index";
        kbd.textContent = String(index + 1);
        btn.appendChild(kbd);

        const label = document.createElement("span");
        label.className = "cx-np-label";
        label.textContent = text;
        btn.appendChild(label);

        btn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const send =
            settings.clickAction === "send"
              ? !(event.altKey || event.shiftKey)
              : Boolean(event.metaKey || event.ctrlKey);
          applySuggestion(text, { send });
        });

        list.appendChild(btn);
      });

      root.appendChild(list);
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
      root.appendChild(errText);

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "cx-np-retry";
      retryBtn.textContent = copy.retry;
      retryBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void generateSuggestionsForActive({ forceRefresh: true, manual: true });
      });
      root.appendChild(retryBtn);
    }

    const actions = document.createElement("div");
    actions.className = "cx-np-actions";

    if (uiState.status === "ready") {
      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "cx-np-action";
      refreshBtn.title = copy.refresh;
      refreshBtn.setAttribute("aria-label", copy.refresh);
      refreshBtn.appendChild(createRefreshIcon());
      refreshBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void generateSuggestionsForActive({ forceRefresh: true, manual: true });
      });
      actions.appendChild(refreshBtn);
    }

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "cx-np-action";
    dismissBtn.title = copy.dismiss;
    dismissBtn.setAttribute("aria-label", copy.dismiss);
    dismissBtn.appendChild(createCloseIcon());
    dismissBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      clearPendingWork({ cancelBackend: uiState.status === "loading" });
      uiState.dismissed = true;
      deferredTurnSessionId = null;
      if (uiState.sessionId && suggestionCache.has(uiState.sessionId)) {
        suggestionCache.get(uiState.sessionId).dismissed = true;
      }
      render();
    });
    actions.appendChild(dismissBtn);

    root.appendChild(actions);
    container.appendChild(root);
  }

  async function generateSuggestionsForActive({
    forceRefresh = false,
    manual = false,
    attempt = 0,
    expectSeqAfter = 0,
  } = {}) {
    if (disposed || api.signal?.aborted) return;
    if (!manual && !settings.enabled) return;
    const session = currentSession;
    if (!session || !session.id || session.isBlank || session.running) return;
    if (!isComposerEmpty()) return;
    if (!api.backend || typeof api.backend.invoke !== "function") return;

    const sessionId = session.id;
    clearPendingWork({ cancelBackend: true });
    const myToken = requestToken;
    const controller = new AbortController();
    activeFetchController = controller;

    let context;
    try {
      context = await fetchSessionContext(sessionId, {
        maxMessages: Number(settings.contextMessages) || 8,
        signal: controller.signal,
      });
    } catch {
      if (disposed || api.signal?.aborted || myToken !== requestToken) return;
      return;
    }

    if (disposed || api.signal?.aborted || myToken !== requestToken) return;
    if (!currentSession || currentSession.id !== sessionId || currentSession.running) return;
    if (!isComposerEmpty()) return;

    const turnKeySeq = context.lastAssistantSeq || context.throughSeq;
    const projectionLagging =
      !manual &&
      (context.lastNonToolRole !== "assistant" ||
        (expectSeqAfter > 0 && turnKeySeq > 0 && turnKeySeq <= expectSeqAfter));

    if (projectionLagging && attempt + 1 < PROJECTION_RETRY_DELAYS_MS.length) {
      const nextDelay = PROJECTION_RETRY_DELAYS_MS[attempt + 1];
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        void generateSuggestionsForActive({
          forceRefresh,
          manual,
          attempt: attempt + 1,
          expectSeqAfter,
        });
      }, nextDelay);
      return;
    }

    // Only suggest when an actual assistant reply exists at the tail of the conversation.
    if (context.messages.length === 0 || context.lastNonToolRole !== "assistant") {
      return;
    }

    if (turnKeySeq > 0) {
      lastSeenSeqBySession.set(sessionId, turnKeySeq);
    }
    deferredTurnSessionId = null;

    const cached = suggestionCache.get(sessionId);
    if (!forceRefresh && cached && cached.seq === turnKeySeq && cached.suggestions.length > 0) {
      cached.dismissed = false;
      uiState = {
        sessionId,
        status: "ready",
        suggestions: cached.suggestions,
        provider: cached.provider,
        elapsedMs: cached.elapsedMs || 0,
        seq: turnKeySeq,
        errorReason: "",
        errorMessage: "",
        dismissed: false,
      };
      render();
      return;
    }

    uiState = {
      sessionId,
      status: "loading",
      suggestions: [],
      provider: "",
      elapsedMs: 0,
      seq: turnKeySeq,
      errorReason: "",
      errorMessage: "",
      dismissed: false,
    };
    render();

    let result;
    try {
      result = await api.backend.invoke("suggest", {
        sessionId,
        harnessId: context.harnessId,
        title: context.title || session.title || "",
        messages: context.messages,
        count: Number(settings.suggestionCount) || 3,
        provider: settings.provider,
        modelOverride: settings.modelOverride,
        contextMessages: Number(settings.contextMessages) || 8,
        timeoutSec: Number(settings.timeoutSec) || 30,
        locale: getUiLocale(),
        forceRefresh,
      });
    } catch (error) {
      if (disposed || api.signal?.aborted || myToken !== requestToken) return;
      uiState = {
        sessionId,
        status: "error",
        suggestions: [],
        provider: "",
        elapsedMs: 0,
        seq: turnKeySeq,
        errorReason: "invoke-error",
        errorMessage: error instanceof Error ? error.message : String(error),
        dismissed: false,
      };
      render();
      return;
    }

    if (disposed || api.signal?.aborted || myToken !== requestToken) return;
    if (!currentSession || currentSession.id !== sessionId || currentSession.running) return;

    if (result?.ok && Array.isArray(result.suggestions) && result.suggestions.length > 0) {
      setCacheEntry(sessionId, {
        seq: turnKeySeq,
        suggestions: result.suggestions,
        provider: result.provider || "",
        elapsedMs: Number(result.elapsedMs) || 0,
        dismissed: false,
      });
      uiState = {
        sessionId,
        status: "ready",
        suggestions: result.suggestions,
        provider: result.provider || "",
        elapsedMs: Number(result.elapsedMs) || 0,
        seq: turnKeySeq,
        errorReason: "",
        errorMessage: "",
        dismissed: false,
      };
      render();
      return;
    }

    if (result?.reason === "cancelled") {
      uiState = { ...uiState, status: "idle" };
      render();
      return;
    }

    uiState = {
      sessionId,
      status: "error",
      suggestions: [],
      provider: "",
      elapsedMs: 0,
      seq: turnKeySeq,
      errorReason: result?.reason || "error",
      errorMessage: typeof result?.message === "string" ? result.message.slice(0, 120) : "",
      dismissed: false,
    };
    render();
  }

  function scheduleTurnGeneration(sessionId) {
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    const expectSeqAfter = lastSeenSeqBySession.get(sessionId) || 0;
    settleTimer = window.setTimeout(() => {
      settleTimer = null;
      void generateSuggestionsForActive({
        forceRefresh: false,
        manual: false,
        attempt: 0,
        expectSeqAfter,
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
      clearPendingWork({ cancelBackend: true });
      deferredTurnSessionId = null;
      const cached = nextId ? suggestionCache.get(nextId) : null;
      if (cached && !nextRunning && !cached.dismissed && cached.suggestions.length > 0) {
        uiState = {
          sessionId: nextId,
          status: "ready",
          suggestions: cached.suggestions,
          provider: cached.provider,
          elapsedMs: cached.elapsedMs || 0,
          seq: cached.seq,
          errorReason: "",
          errorMessage: "",
          dismissed: false,
        };
      } else {
        uiState = {
          sessionId: nextId,
          status: "idle",
          suggestions: [],
          provider: "",
          elapsedMs: 0,
          seq: 0,
          errorReason: "",
          errorMessage: "",
          dismissed: false,
        };
      }
      render();

      if (nextId && prevKnownRunning === true && !nextRunning && !nextSession.isBlank) {
        if (settings.enabled) {
          if (isComposerEmpty()) scheduleTurnGeneration(nextId);
          else deferredTurnSessionId = nextId;
        }
      }
      return;
    }

    if (nextId && nextRunning) {
      deferredTurnSessionId = null;
      if (uiState.status !== "idle" || triggerMount) {
        clearPendingWork({ cancelBackend: true });
        uiState = {
          sessionId: nextId,
          status: "idle",
          suggestions: [],
          provider: "",
          elapsedMs: 0,
          seq: 0,
          errorReason: "",
          errorMessage: "",
          dismissed: false,
        };
        render();
      }
      return;
    }

    // Same active session: running true -> false (AI turn finished).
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
    const inputEl = findComposerInput();
    if (!inputEl) return;
    if (event?.target && event.target !== inputEl && !inputEl.contains(event.target)) return;

    const empty = isComposerEmpty(inputEl);
    if (!empty) {
      if (uiState.status === "loading") {
        clearPendingWork({ cancelBackend: true });
        uiState.status = "idle";
      }
      unmountBar();
      unmountManualTrigger();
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

    if (event.key === "Escape" && activeMount?.container?.contains(event.target)) {
      event.preventDefault();
      uiState.dismissed = true;
      deferredTurnSessionId = null;
      if (uiState.sessionId && suggestionCache.has(uiState.sessionId)) {
        suggestionCache.get(uiState.sessionId).dismissed = true;
      }
      render();
      findComposerInput()?.focus?.();
      return;
    }

    // Tab in an empty focused composer accepts the 1st suggestion (Claude Code style).
    if (
      settings.tabAcceptFirst &&
      event.key === "Tab" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      shouldShowBar() &&
      uiState.status === "ready" &&
      uiState.suggestions.length > 0
    ) {
      const inputEl = findComposerInput();
      if (inputEl && isElementFocused(inputEl) && isComposerEmpty(inputEl)) {
        event.preventDefault();
        event.stopPropagation();
        applySuggestion(uiState.suggestions[0], { send: false });
        return;
      }
    }

    // Alt/Option+G: manual on-demand suggestion trigger for the current finished conversation.
    if (
      event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      (event.code === "KeyG" || event.key === "g" || event.key === "G")
    ) {
      if (currentSession?.id && !currentSession.isBlank && !currentSession.running && isComposerEmpty()) {
        event.preventDefault();
        event.stopPropagation();
        void generateSuggestionsForActive({ forceRefresh: false, manual: true });
        return;
      }
    }

    // Alt/Option+R: regenerate visible suggestions.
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
      void generateSuggestionsForActive({ forceRefresh: true, manual: true });
      return;
    }

    // Alt/Option+1..3 quick-pick when suggestions are visible & composer is empty.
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
      applySuggestion(chosen, { send });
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

  document.addEventListener("input", handleComposerActivity, true);
  document.addEventListener("keyup", handleComposerActivity, true);
  document.addEventListener("keydown", handleKeyDown, true);

  const runDomCheck = () => {
    domThrottleTimer = null;
    if (disposed || api.signal?.aborted) return;
    compatSession?.resync();
    if (shouldShowBar()) {
      if (!activeMount || !activeMount.container?.isConnected) {
        render();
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
    clearPendingWork({ cancelBackend: true });
    stopSessionWatch();
    stopStorageWatch();
    compatSession?.dispose();
    observer.disconnect();
    if (domThrottleTimer !== null) {
      window.clearTimeout(domThrottleTimer);
      domThrottleTimer = null;
    }
    document.removeEventListener("input", handleComposerActivity, true);
    document.removeEventListener("keyup", handleComposerActivity, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    unmountBar();
    unmountManualTrigger();
  };

  api.signal?.addEventListener?.("abort", cleanup, { once: true });

  if (api.storage && typeof api.storage.get === "function") {
    void api.storage
      .get()
      .then((values) => {
        if (!disposed && !api.signal?.aborted) applySettings(values);
      })
      .catch(() => undefined);
  } else {
    render();
  }

  return cleanup;
}
