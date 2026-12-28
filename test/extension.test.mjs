import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

import {
  buildSuggestionPrompts,
  classifyPromptIntent,
  computeTurnFingerprint,
  createSuggestionEngine,
  detectConversationScene,
  extractActivityHighlights,
  extractExplicitChoices,
  extractPartialSuggestionsFromJsonStream,
  extractPendingOffers,
  extractSuggestionsFromText,
  extractTrailingQuestion,
  generateHeuristicSuggestions,
  isAuthErrorText,
  isGroundedPreviewContext,
  mapHarnessToProvider,
  normalizeSuggestionList,
  parseAgyJsonEnvelope,
  parseClaudeJsonEnvelope,
  parseGitStatusPorcelain,
  parseOpenCodeOutput,
  resolveProviderOrder,
  resolveWindowsCmdShim,
  sanitizeMessages,
} from "../backend/index.mjs";
import {
  activate,
  computeTurnFingerprint as webComputeTurnFingerprint,
  extractTreeRunningStates,
  fetchSessionContext,
  fillComposerInput,
  findComposerInput,
  getFocusMenuOptions,
  isComposerEmpty,
  joinAppendedPrompt,
  normalizeHistoryRecord,
  normalizeSettings,
  parsePinnedPrompts,
  selectLayeredMessages,
  shouldSkipAutoTurn,
} from "../web/index.mjs";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));

function createMockChild({ code = 0, stdout = "", stderr = "", delayMs = 5, onStart } = {}) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = new EventEmitter();
  child.stdin.end = (data = "") => {
    child._stdin = String(data);
    if (onStart) onStart(child);
  };
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    setTimeout(() => child.emit("close", null, "SIGTERM"), 1);
  };

  setTimeout(() => {
    if (child.killed) return;
    if (stdout) child.stdout.emit("data", Buffer.from(stdout, "utf8"));
    if (stderr) child.stderr.emit("data", Buffer.from(stderr, "utf8"));
    child.emit("close", code, null);
  }, delayMs);

  return child;
}

function setupDom(html, { url = "http://localhost:3000/", lang = "zh-CN" } = {}) {
  const dom = new JSDOM(html, { url });
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    Event: globalThis.Event,
    InputEvent: globalThis.InputEvent,
    KeyboardEvent: globalThis.KeyboardEvent,
    MutationObserver: globalThis.MutationObserver,
    HTMLTextAreaElement: globalThis.HTMLTextAreaElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    fetch: globalThis.fetch,
  };

  dom.window.document.documentElement.lang = lang;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });
  globalThis.Event = dom.window.Event;
  globalThis.InputEvent = dom.window.InputEvent;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
  globalThis.HTMLInputElement = dom.window.HTMLInputElement;

  return {
    dom,
    restore() {
      dom.window.close();
      globalThis.window = prev.window;
      globalThis.document = prev.document;
      Object.defineProperty(globalThis, "navigator", {
        value: prev.navigator,
        configurable: true,
      });
      globalThis.Event = prev.Event;
      globalThis.InputEvent = prev.InputEvent;
      globalThis.KeyboardEvent = prev.KeyboardEvent;
      globalThis.MutationObserver = prev.MutationObserver;
      globalThis.HTMLTextAreaElement = prev.HTMLTextAreaElement;
      globalThis.HTMLInputElement = prev.HTMLInputElement;
      globalThis.fetch = prev.fetch;
    },
  };
}

function createFakeApi({ initialSession, settings = {}, onInvoke }) {
  const abortController = new AbortController();
  const sessionListeners = new Set();
  const storageListeners = new Set();
  const messageListeners = new Set();
  const treeListeners = new Set();
  const settingsPages = [];
  let activeSession = initialSession;
  let storedSettings = { ...settings };

  const api = {
    signal: abortController.signal,
    dom: {
      mount(target, position = "append") {
        const el =
          typeof target === "string"
            ? document.querySelector(`[data-cx-region="${target}"]`)
            : target;
        if (!el) return undefined;
        const container = document.createElement("div");
        container.setAttribute("data-cx-web-ext-mount", "next-prompt");
        if (position === "prepend") {
          el.prepend(container);
        } else {
          el.append(container);
        }
        return {
          container,
          dispose() {
            container.remove();
          },
        };
      },
    },
    session: {
      getActive() {
        return activeSession;
      },
      onChange(fn) {
        sessionListeners.add(fn);
        return () => sessionListeners.delete(fn);
      },
    },
    conversation: {
      observeMessages(fn) {
        messageListeners.add(fn);
        return () => messageListeners.delete(fn);
      },
    },
    threads: {
      watchTree(fn) {
        treeListeners.add(fn);
        return () => treeListeners.delete(fn);
      },
    },
    settings: {
      registerPage(page) {
        settingsPages.push(page);
        return () => {
          const idx = settingsPages.indexOf(page);
          if (idx >= 0) settingsPages.splice(idx, 1);
        };
      },
    },
    storage: {
      async get() {
        return { ...storedSettings };
      },
      onChange(fn) {
        storageListeners.add(fn);
        return () => storageListeners.delete(fn);
      },
    },
    backend: {
      async invoke(method, params) {
        return onInvoke(method, params);
      },
    },
  };

  return {
    api,
    settingsPages,
    emitSession(next) {
      activeSession = next;
      for (const fn of sessionListeners) fn(next);
    },
    emitStorage(next) {
      storedSettings = { ...storedSettings, ...next };
      for (const fn of storageListeners) fn(storedSettings);
    },
    emitMessage(msg) {
      for (const fn of messageListeners) fn(msg);
    },
    emitTree(snapshot) {
      for (const fn of treeListeners) fn(snapshot);
    },
    abort() {
      abortController.abort();
    },
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("manifest.json is valid manifestVersion 2 with v0.3 settings and valid PNG assets", () => {
  const manifest = JSON.parse(readFileSync(join(rootDir, "manifest.json"), "utf8"));
  assert.equal(manifest.manifestVersion, 2);
  assert.equal(manifest.id, "next-prompt");
  assert.equal(manifest.version, "1.5.2");
  assert.equal(typeof manifest.name.en, "string");
  assert.equal(typeof manifest.name["zh-CN"], "string");
  assert.equal(manifest.web.entry, "web/index.mjs");
  assert.equal(manifest.backend.entry, "backend/index.mjs");
  assert.deepEqual(manifest.screenshots, [
    "assets/preview-light.png",
    "assets/preview-dark.png",
    "assets/preview-mobile.png",
  ]);

  for (const [rel, maxBytes] of [
    [manifest.icon, 128 * 1024],
    ["assets/preview-light.png", 512 * 1024],
    ["assets/preview-dark.png", 512 * 1024],
    ["assets/preview-mobile.png", 512 * 1024],
  ]) {
    const buf = readFileSync(join(rootDir, rel));
    assert.ok(buf.length > 100 && buf.length <= maxBytes, `${rel} size out of bounds: ${buf.length}`);
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${rel} must be PNG`);
  }

  const keys = new Set(manifest.settingsSchema.map((item) => item.key));
  for (const key of [
    "enabled",
    "triggerScope",
    "provider",
    "displayMode",
    "suggestionCount",
    "replyStyle",
    "placement",
    "clickAction",
    "tabAcceptFirst",
    "showManualTrigger",
    "progressivePreview",
    "fallbackToHeuristics",
    "enablePreferenceLearning",
    "pinnedPrompts",
    "customGuidance",
    "modelOverride",
    "localEndpointUrl",
    "localEndpointModel",
    "localEndpointApiKey",
    "contextMessages",
    "timeoutSec",
  ]) {
    assert.ok(keys.has(key), `Missing settingsSchema key: ${key}`);
  }
});

test("provider resolution follows active session harness (including antigravity/agy, gemini, cursor-agent) and supports explicit overrides", () => {
  assert.equal(mapHarnessToProvider("antigravity"), "agy");
  assert.equal(mapHarnessToProvider("agy"), "agy");
  assert.equal(mapHarnessToProvider("claude-code"), "claude");
  assert.equal(mapHarnessToProvider("Codex CLI"), "codex");
  assert.equal(mapHarnessToProvider("opencode"), "opencode");
  assert.equal(mapHarnessToProvider("gemini-cli"), "gemini");
  assert.equal(mapHarnessToProvider("cursor-agent"), "cursor-agent");
  assert.equal(mapHarnessToProvider("unknown-agent"), null);

  assert.deepEqual(resolveProviderOrder("follow", "antigravity"), [
    "agy",
    "claude",
    "codex",
    "opencode",
    "gemini",
    "cursor-agent",
  ]);
  assert.deepEqual(resolveProviderOrder("follow", "codex"), [
    "codex",
    "agy",
    "claude",
    "opencode",
    "gemini",
    "cursor-agent",
  ]);
  assert.deepEqual(resolveProviderOrder("follow", "claude-code"), [
    "claude",
    "agy",
    "codex",
    "opencode",
    "gemini",
    "cursor-agent",
  ]);
  assert.deepEqual(resolveProviderOrder("follow", "opencode"), [
    "opencode",
    "agy",
    "claude",
    "codex",
    "gemini",
    "cursor-agent",
  ]);
  assert.deepEqual(resolveProviderOrder("local-http", "codex"), ["local-http"]);
  assert.deepEqual(resolveProviderOrder("agy", "codex"), ["agy"]);
  assert.deepEqual(resolveProviderOrder("codex", "claude-code"), ["codex"]);
});

test("suggestion normalization and JSON parsing handle envelopes, fences, bullets, and deduplication", () => {
  assert.deepEqual(
    normalizeSuggestionList(
      [
        "1. 跑一下单元测试",
        "- 跑一下单元测试",
        "“帮我提交 git commit”",
        "检查边界情况",
        "第四条会被截断",
      ],
      3,
    ),
    ["跑一下单元测试", "帮我提交 git commit", "检查边界情况"],
  );

  const claudeOk = parseClaudeJsonEnvelope(
    JSON.stringify({
      type: "result",
      is_error: false,
      structured_output: { suggestions: ["Run the test suite", "Open a PR"] },
    }),
    3,
  );
  assert.equal(claudeOk.ok, true);
  assert.deepEqual(claudeOk.suggestions, ["Run the test suite", "Open a PR"]);

  const claudeErr = parseClaudeJsonEnvelope(
    JSON.stringify({
      type: "result",
      is_error: true,
      api_error: "no_credential",
      result: "Not logged in · Please run /login",
    }),
    3,
  );
  assert.equal(claudeErr.ok, false);
  assert.equal(claudeErr.reason, "no_credential");

  assert.deepEqual(
    extractSuggestionsFromText('```json\n{"suggestions":["继续实现","先看 diff"]}\n```', 3),
    ["继续实现", "先看 diff"],
  );

  const opencodeParsed = parseOpenCodeOutput(
    [
      JSON.stringify({
        type: "step",
        part: { text: '{"suggestions":["运行测试","解释一下改动"]}' },
      }),
    ].join("\n"),
    2,
  );
  assert.equal(opencodeParsed.ok, true);
  assert.deepEqual(opencodeParsed.suggestions, ["运行测试", "解释一下改动"]);

  const agyOk = parseAgyJsonEnvelope(
    JSON.stringify({
      conversation_id: "7f2402be-e3c5-4fd9-8eb2-6956b3bcd355",
      status: "SUCCESS",
      structured_output: { suggestions: ["跑一下完整单测", "发布 v0.4.0"] },
    }),
    3,
  );
  assert.equal(agyOk.ok, true);
  assert.equal(agyOk.conversationId, "7f2402be-e3c5-4fd9-8eb2-6956b3bcd355");
  assert.deepEqual(agyOk.suggestions, ["跑一下完整单测", "发布 v0.4.0"]);

  const agyErr = parseAgyJsonEnvelope(
    JSON.stringify({
      conversation_id: "not-a-uuid",
      status: "ERROR",
      error: "Not logged in, please run agy login",
    }),
    3,
  );
  assert.equal(agyErr.ok, false);
  assert.equal(agyErr.reason, "no_credential");
  assert.equal(agyErr.conversationId, null);
});

test("backend startSuggest deduplicates same (sessionId, seq) across tabs and supports 2 concurrent sessions", async () => {
  let spawnCount = 0;
  const engine = createSuggestionEngine({
    findBinaryFn: async (name) => (name === "agy" ? "/mock/bin/agy" : null),
    spawnFn: (binary, args) => {
      if (args[0] === "conversations" && args[1] === "clean") {
        return createMockChild({ code: 0, stdout: "Deleted" });
      }
      spawnCount += 1;
      const isB = args.some((a) => String(a).includes("SESSION_B"));
      return createMockChild({
        code: 0,
        delayMs: 60,
        stdout: JSON.stringify({
          conversation_id: isB
            ? "33333333-4444-5555-6666-777777777777"
            : "22222222-3333-4444-5555-666666666666",
          status: "SUCCESS",
          structured_output: { suggestions: [isB ? "B 建议" : "A 建议"] },
        }),
      });
    },
  });

  // Two tabs request the exact same (sess-A, seq=12) -> must share 1 job & 1 spawn!
  const a1 = await engine.startSuggest({
    sessionId: "sess-A",
    seq: 12,
    harnessId: "antigravity",
    messages: [{ role: "assistant", text: "SESSION_A done" }],
  });
  const a2 = await engine.startSuggest({
    sessionId: "sess-A",
    seq: 12,
    harnessId: "antigravity",
    messages: [{ role: "assistant", text: "SESSION_A done" }],
  });
  assert.equal(a1.status, "pending");
  assert.equal(a2.jobId, a1.jobId);
  assert.equal(a2.deduplicated, true);

  // Another session starts concurrently -> neither gets cancelled (MAX_CONCURRENT_JOBS = 2).
  const b1 = await engine.startSuggest({
    sessionId: "sess-B",
    seq: 7,
    harnessId: "antigravity",
    messages: [{ role: "assistant", text: "SESSION_B done" }],
  });
  assert.equal(b1.status, "pending");
  assert.notEqual(b1.jobId, a1.jobId);

  await wait(110);
  const resA = engine.pollSuggest({ jobId: a1.jobId });
  const resB = engine.pollSuggest({ jobId: b1.jobId });
  assert.equal(resA.status, "done");
  assert.equal(resB.status, "done");
  assert.equal(resA.result.ok, true);
  assert.equal(resB.result.ok, true);
  assert.deepEqual(resA.result.suggestions, ["A 建议"]);
  assert.deepEqual(resB.result.suggestions, ["B 建议"]);
  assert.equal(spawnCount, 2, "Must spawn exactly once per unique session turn");
  engine.dispose();
});

test("backend startSuggest + pollSuggest returns immediately (<50ms) and resolves asynchronously without blocking IPC", async () => {
  const engine = createSuggestionEngine({
    findBinaryFn: async (name) => (name === "agy" ? "/mock/bin/agy" : null),
    spawnFn: (binary, args) => {
      if (args[0] === "conversations" && args[1] === "clean") {
        return createMockChild({ code: 0, stdout: "Deleted" });
      }
      return createMockChild({
        code: 0,
        delayMs: 45,
        stdout: JSON.stringify({
          conversation_id: "22222222-3333-4444-5555-666666666666",
          status: "SUCCESS",
          structured_output: { suggestions: ["确认异步轮询正常", "发布 v0.4.1"] },
        }),
      });
    },
  });

  const t0 = Date.now();
  const started = await engine.startSuggest({
    harnessId: "antigravity",
    provider: "follow",
    count: 2,
    messages: [
      { role: "user", text: "修复 IPC 超时" },
      { role: "assistant", text: "改成异步轮询了。" },
    ],
  });
  const startElapsed = Date.now() - t0;
  assert.equal(started.status, "pending");
  assert.ok(started.jobId);
  assert.ok(startElapsed < 50, `startSuggest should return immediately, took ${startElapsed}ms`);

  let polled = engine.pollSuggest({ jobId: started.jobId });
  assert.equal(polled.status, "pending");

  await wait(80);
  polled = engine.pollSuggest({ jobId: started.jobId });
  assert.equal(polled.status, "done");
  assert.equal(polled.result.ok, true);
  assert.equal(polled.result.provider, "agy");
  assert.deepEqual(polled.result.suggestions, ["确认异步轮询正常", "发布 v0.4.1"]);
  engine.dispose();
});

test("backend engine routes antigravity sessions to agy CLI and cleans up ephemeral conversation", async () => {
  const calls = [];
  const engine = createSuggestionEngine({
    findBinaryFn: async (name) => (name === "agy" ? "/mock/bin/agy" : null),
    spawnFn: (binary, args) => {
      calls.push({ binary, args });
      if (args[0] === "conversations" && args[1] === "clean") {
        return createMockChild({ code: 0, stdout: "Deleted 1 conversation(s)" });
      }
      return createMockChild({
        code: 0,
        stdout: JSON.stringify({
          conversation_id: "11111111-2222-3333-4444-555555555555",
          status: "SUCCESS",
          structured_output: { suggestions: ["验证 agy 端到端", "更新市场 Release"] },
        }),
      });
    },
  });

  const res = await engine.suggest({
    harnessId: "antigravity",
    provider: "follow",
    count: 2,
    messages: [
      { role: "user", text: "加上 agy 支持" },
      { role: "assistant", text: "已经完成 agy CLI 集成。" },
    ],
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, "agy");
  assert.deepEqual(res.suggestions, ["验证 agy 端到端", "更新市场 Release"]);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].args.includes("--sandbox"));
  assert.ok(calls[0].args.includes("--print"));
  assert.deepEqual(calls[1].args, ["conversations", "clean", "--yes", "11111111-2222-3333-4444-555555555555"]);
  engine.dispose();
});

test("normalizeHistoryRecord accurately parses real CodexHost nested assistant/message, tool/call, and tool/result errors", () => {
  const userRec = normalizeHistoryRecord({
    type: "event",
    event: {
      seq: 11,
      type: "user/message",
      data: { content: [{ type: "text", text: "修复登录按钮样式" }] },
    },
  });
  assert.deepEqual(userRec, { seq: 11, role: "user", text: "修复登录按钮样式" });

  const assistantRec = normalizeHistoryRecord({
    type: "event",
    event: {
      seq: 14,
      type: "assistant/message",
      data: {
        message: {
          content: [
            { type: "reasoning", text: "Internal secret chain-of-thought that must be skipped" },
            { type: "tool-call", name: "edit_file", arguments: '{"path":"a.css"}' },
            { type: "text", text: "已修改 web/style.css 中的按钮对齐问题。" },
          ],
        },
      },
    },
  });
  assert.deepEqual(assistantRec, {
    seq: 14,
    role: "assistant",
    text: "已修改 web/style.css 中的按钮对齐问题。",
  });

  const toolCallRec = normalizeHistoryRecord({
    type: "event",
    event: {
      seq: 12,
      type: "tool/call",
      data: {
        name: "edit_file",
        arguments: JSON.stringify({ path: "web/style.css", old: "a", new: "b" }),
      },
    },
  });
  assert.deepEqual(toolCallRec, { seq: 12, role: "tool", text: "edit_file (web/style.css)" });

  const errToolResult = normalizeHistoryRecord({
    type: "event",
    event: {
      seq: 13,
      type: "tool/result",
      data: {
        message: {
          isError: true,
          source: { name: "run_command" },
          content: [{ type: "text", text: "AssertionError: expected 2 to equal 3" }],
        },
      },
    },
  });
  assert.deepEqual(errToolResult, {
    seq: 13,
    role: "tool_error",
    text: "run_command: AssertionError: expected 2 to equal 3",
  });
});

test("activity highlights, replyStyle prompt rules, and local heuristic fallback work cleanly", () => {
  const cleaned = sanitizeMessages(
    [
      { role: "user", text: "Fix login error handling" },
      { role: "tool", text: "edit_file (src/auth/login.ts)" },
      { role: "tool_error", text: "run_command: test failed on line 42" },
      { role: "assistant", text: "Updated login.ts, hit a test assertion failure." },
    ],
    8,
  );
  const hl = extractActivityHighlights(cleaned);
  assert.deepEqual(hl.touchedFiles, ["src/auth/login.ts"]);
  assert.equal(hl.editedCode, true);
  assert.equal(hl.toolErrors.length, 1);

  const prompts = buildSuggestionPrompts({
    messages: cleaned,
    count: 3,
    title: "Login Fix",
    locale: "en",
    replyStyle: "concise",
    customGuidance: "Always prefer running tests first",
  });
  assert.match(prompts.systemPrompt, /ultra-concise/);
  assert.match(prompts.systemPrompt, /Always prefer running tests first/);
  assert.match(prompts.userPrompt, /touched files: src\/auth\/login\.ts/);
  assert.match(prompts.userPrompt, /Tool Error: run_command/);

  const heuristicEn = generateHeuristicSuggestions({ messages: cleaned, count: 3, locale: "en" });
  assert.equal(heuristicEn.length, 3);
  assert.match(heuristicEn[0], /Fix the error/i);

  const heuristicZh = generateHeuristicSuggestions({
    messages: [
      { role: "user", text: "帮我实现登录功能" },
      { role: "tool", text: "edit_file (src/login.ts)" },
      { role: "assistant", text: "已经写完登录逻辑，修改了 src/login.ts。" },
    ],
    count: 3,
    locale: "zh-CN",
  });
  assert.equal(heuristicZh.length, 3);
  assert.match(heuristicZh[0], /测试/);
});

test("backend engine persists disk cache across restarts, falls back to local heuristics, and retries default model on bad override", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "cx-np-cache-test-"));
  try {
    const calls = [];
    let now = 1_000_000;

    const engine = createSuggestionEngine({
      dataDir,
      nowFn: () => now,
      findBinaryFn: async (name) => `/mock/bin/${name}`,
      spawnFn: (binary, args) => {
        calls.push({ binary, args });
        if (binary.endsWith("/agy")) {
          return createMockChild({
            code: 1,
            stderr: "Not logged in, please run agy login",
          });
        }
        if (binary.endsWith("/claude")) {
          return createMockChild({
            code: 0,
            stdout: JSON.stringify({
              is_error: true,
              api_error: "no_credential",
              result: "Not logged in · Please run /login",
            }),
          });
        }
        if (binary.endsWith("/codex")) {
          if (args.includes("nonexistent-mini-999")) {
            return createMockChild({
              code: 1,
              stderr: "Error: invalid model nonexistent-mini-999 (model_not_found)",
            });
          }
          const outIndex = args.indexOf("-o");
          const outPath = outIndex >= 0 ? args[outIndex + 1] : null;
          return createMockChild({
            code: 0,
            stdout: "",
            onStart: () => {
              if (outPath) {
                writeFileSync(
                  outPath,
                  JSON.stringify({ suggestions: ["跑一下测试验证", "帮我提交 commit"] }),
                  "utf8",
                );
              }
            },
          });
        }
        return createMockChild({ code: 1, stderr: "unexpected provider" });
      },
    });

    const first = await engine.suggest({
      sessionId: "sess-persist",
      seq: 99,
      harnessId: "claude-code",
      provider: "follow",
      modelOverride: "nonexistent-mini-999",
      count: 2,
      messages: [
        { role: "user", text: "帮我修好这个 bug" },
        { role: "assistant", text: "已经修复完成，修改了两个文件。" },
      ],
    });
    assert.equal(first.ok, true);
    assert.equal(first.provider, "codex");
    assert.equal(first.fallback, false);
    assert.deepEqual(first.suggestions, ["跑一下测试验证", "帮我提交 commit"]);
    engine.dispose();

    // New engine instance pointing at same dataDir loads disk cache immediately with zero spawns!
    const engine2 = createSuggestionEngine({
      dataDir,
      findBinaryFn: async () => null,
    });
    const cached = await engine2.getCached({ sessionId: "sess-persist", seq: 99 });
    assert.equal(cached.hit, true);
    assert.deepEqual(cached.entry.suggestions, ["跑一下测试验证", "帮我提交 commit"]);

    const probe = await engine2.probeProviders();
    assert.equal(probe.cacheEntries, 1);

    // When no CLI is installed and fallbackToHeuristics=true, gracefully returns local fallback suggestions.
    const fallbackRes = await engine2.suggest({
      sessionId: "sess-offline",
      seq: 5,
      fallbackToHeuristics: true,
      count: 2,
      locale: "zh-CN",
      messages: [
        { role: "user", text: "优化接口" },
        { role: "assistant", text: "已经完成优化，要不要直接跑测试？" },
      ],
    });
    assert.equal(fallbackRes.ok, true);
    assert.equal(fallbackRes.fallback, true);
    assert.equal(fallbackRes.provider, "local-fallback");
    assert.equal(fallbackRes.suggestions.length, 2);

    await engine2.clearCache();
    assert.equal((await engine2.probeProviders()).cacheEntries, 0);
    engine2.dispose();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("web extension hydrates persisted cache on reload, supports arrow keys, Tab accept, Cmd+Click send, and diagnostics settings page", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-1">
            <div data-composer-seat>
              <div id="padded-wrapper">
                <form id="composer-form">
                  <textarea id="composer-input" placeholder="Message..."></textarea>
                  <button type="submit" id="send-btn">发送</button>
                </form>
              </div>
              <div data-cx-region="composer-dock"><span id="meter"></span></div>
            </div>
          </main>
        </div>
        <div id="settings-host"></div>
      </body>
    </html>
  `);

  try {
    let sendClicks = 0;
    document.getElementById("send-btn").addEventListener("click", (e) => {
      e.preventDefault();
      sendClicks += 1;
    });

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: 42, values: {} } },
            };
          },
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const backendCalls = [];
    const harness = createFakeApi({
      initialSession: { id: "sess-1", title: "Reloaded Thread", isBlank: false, running: false },
      settings: {
        enabled: true,
        displayMode: "switcher",
        placement: "above",
        clickAction: "fill",
        tabAcceptFirst: true,
        provider: "follow",
      },
      onInvoke: async (method, params) => {
        backendCalls.push({ method, params });
        if (method === "getCached") {
          return {
            hit: true,
            entry: {
              seq: 42,
              provider: "codex",
              elapsedMs: 2100,
              fallback: false,
              suggestions: ["跑一下 npm test 验证", "顺便打一个 zip 包", "帮我看下边界情况"],
            },
          };
        }
        if (method === "probeProviders") {
          return {
            providers: {
              agy: { installed: true, binary: "/Users/test/.local/bin/agy", cooldownMsRemaining: 0 },
              claude: { installed: true, binary: "/usr/local/bin/claude", cooldownMsRemaining: 0 },
              codex: { installed: true, binary: "/opt/homebrew/bin/codex", cooldownMsRemaining: 0 },
              opencode: { installed: false, binary: null, cooldownMsRemaining: 0 },
            },
            cacheEntries: 2,
          };
        }
        if (method === "startTestSuggest") {
          return {
            status: "done",
            result: { ok: true, provider: "codex", elapsedMs: 1800, suggestions: ["运行测试", "查看 diff"] },
          };
        }
        if (method === "clearCache") return { cleared: true, cacheEntries: 0 };
        return { cancelled: true };
      },
    });

    // Mock realistic wide composer-seat + padded full-width outer wrapper + centered rounded composer card!
    const seatEl = document.querySelector("[data-composer-seat]");
    const paddedWrapper = document.getElementById("padded-wrapper");
    const formEl = document.getElementById("composer-form");
    const input = document.getElementById("composer-input");
    seatEl.getBoundingClientRect = () => ({ left: 0, right: 1300, width: 1300, top: 600, height: 120 });
    paddedWrapper.getBoundingClientRect = () => ({ left: 24, right: 1276, width: 1252, top: 635, height: 85 });
    formEl.getBoundingClientRect = () => ({ left: 315, right: 1075, width: 760, top: 640, height: 80 });
    input.getBoundingClientRect = () => ({ left: 335, right: 1055, width: 720, top: 645, height: 60 });

    const origMount = harness.api.dom.mount;
    harness.api.dom.mount = (target, pos) => {
      const m = origMount(target, pos);
      if (m) {
        m.container.getBoundingClientRect = () => ({ left: 24, right: 1276, width: 1252, top: 605, height: 28 });
      }
      return m;
    };

    const cleanup = activate(harness.api);
    await wait(40);

    // Persisted cache hydrated immediately on reload & .cx-np-root aligned pixel-for-pixel to rounded card (315 - 24 = 291px)!
    const rootEl = document.querySelector(".cx-np-root");
    assert.equal(rootEl.style.width, "760px");
    assert.equal(rootEl.style.marginLeft, "291px");

    // Default switcher mode shows 1st suggestion + 1/3 counter!
    assert.equal(document.querySelectorAll(".cx-np-pill").length, 1);
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "跑一下 npm test 验证");
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "1/3");

    // Shift+Tab in focused empty composer cycles 1/3 -> 2/3!
    input.focus();
    document.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Tab", code: "Tab", shiftKey: true, bubbles: true, cancelable: true }),
    );
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "2/3");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "顺便打一个 zip 包");

    // Clicking the 2/3 counter cycles to 3/3!
    document.querySelector(".cx-np-switch-count").click();
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "3/3");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "帮我看下边界情况");

    // Clicking Prev button goes back to 2/3, then touch swipe left cycles 2/3 -> 3/3 and suppresses stray click!
    document.querySelectorAll(".cx-np-switch-btn")[0].click();
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "2/3");

    const singlePill = document.querySelector(".cx-np-pill");
    const ts = new window.Event("touchstart", { bubbles: true });
    ts.touches = [{ clientX: 260, clientY: 120 }];
    singlePill.dispatchEvent(ts);
    const te = new window.Event("touchend", { bubbles: true });
    te.changedTouches = [{ clientX: 180, clientY: 124 }];
    singlePill.dispatchEvent(te);
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "3/3");

    // Swipe right cycles 3/3 -> 2/3, then Tab accepts the currently active (2nd) suggestion!
    const singlePill2 = document.querySelector(".cx-np-pill");
    const ts2 = new window.Event("touchstart", { bubbles: true });
    ts2.touches = [{ clientX: 160, clientY: 120 }];
    singlePill2.dispatchEvent(ts2);
    const te2 = new window.Event("touchend", { bubbles: true });
    te2.changedTouches = [{ clientX: 240, clientY: 122 }];
    singlePill2.dispatchEvent(te2);
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "2/3");

    input.focus();
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true }));
    assert.equal(input.value, "顺便打一个 zip 包");
    assert.equal(sendClicks, 0);

    // Clear composer -> cached switcher reappears; test approval modal yield BEFORE sending!
    fillComposerInput(input, "");
    await wait(20);
    assert.ok(document.querySelector(".cx-np-kbd"), "Tab keycap hint should render in switcher pill");
    assert.ok(document.querySelector(".cx-np-root"), "Bar should be visible before approval modal");
    const approvalCard = document.createElement("div");
    approvalCard.setAttribute("data-approval-key", "appr-1");
    seatEl.appendChild(approvalCard);
    await wait(120);
    assert.equal(document.querySelector(".cx-np-root"), null, "Bar must yield while approval card is active");
    approvalCard.remove();
    await wait(120);
    assert.ok(document.querySelector(".cx-np-root"), "Bar should restore after approval card closes");

    // Rapid double-click on quick-send (↵) sends ONLY once!
    const quickSendBtn = document.querySelector(".cx-np-action--send");
    assert.ok(quickSendBtn, "Quick-send (↵) action button should render in switcher mode");
    quickSendBtn.click();
    quickSendBtn.click();
    assert.equal(input.value, "顺便打一个 zip 包");
    await wait(60);
    assert.equal(sendClicks, 1, "Double-tap send guard should prevent duplicate sends");

    // Diagnostics settings page registered and interactive.
    assert.equal(harness.settingsPages.length, 1);
    const settingsHost = document.getElementById("settings-host");
    const pageCtrl = new AbortController();
    const disposePage = harness.settingsPages[0].render(settingsHost, pageCtrl.signal);
    await wait(30);
    assert.equal(settingsHost.querySelectorAll(".cx-np-diag-row").length, 7);
    settingsHost.querySelector(".cx-np-diag-btn--primary").click();
    await wait(30);
    assert.equal(settingsHost.querySelectorAll(".cx-np-diag-pill").length, 2);

    disposePage();
    cleanup();
  } finally {
    env.restore();
  }
});

test("deferred turn triggers on draft clear, fallback badge renders, and Alt+Digit works", async () => {
  const env = setupDom(
    `
    <!doctype html>
    <html lang="en">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-2">
            <div data-composer-seat>
              <div id="ce-input" contenteditable="true">User draft already typed</div>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
      </body>
    </html>
  `,
    { lang: "en" },
  );

  try {
    const input = findComposerInput();
    assert.equal(input.id, "ce-input");
    assert.equal(isComposerEmpty(input), false);

    let suggestInvoked = 0;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: { asOfSeq: 10, values: { title: "Draft test", harnessIdentity: { id: "claude" } } },
              },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 10,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "Done." }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-2", title: "Draft test", isBlank: false, running: true },
      settings: { enabled: true, showManualTrigger: true, fallbackToHeuristics: true },
      onInvoke: async (method) => {
        if (method === "getCached") return { hit: false, entry: null };
        if (method === "startSuggest") {
          suggestInvoked += 1;
          return { status: "pending", jobId: "job-test-1", activeProvider: "agy" };
        }
        if (method === "pollSuggest") {
          return {
            status: "done",
            result: {
              ok: true,
              provider: "local-fallback",
              fallback: true,
              suggestions: ["Run tests", "Commit changes"],
            },
          };
        }
        return { cancelled: true };
      },
    });

    const cleanup = activate(harness.api);
    await wait(20);

    harness.emitSession({ id: "sess-2", title: "Draft test", isBlank: false, running: false });
    await wait(260);
    assert.equal(suggestInvoked, 0);

    // Clear draft -> deferred turn triggers async job + poll and renders local-fallback indicator.
    input.textContent = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await wait(650);
    assert.equal(suggestInvoked, 1);
    assert.ok(document.querySelector(".cx-np-lead--fallback"));

    document.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "™",
        code: "Digit2",
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.equal(input.textContent, "Commit changes");

    cleanup();
  } finally {
    env.restore();
  }
});

test("switching away during generation or after ready preserves suggestions (and active switcher index) when switching back", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-A">
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input"></textarea>
              </form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
      </body>
    </html>
  `);

  try {
    let pollCalls = 0;
    let cancelCalls = 0;

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: {
                  asOfSeq: 20,
                  values: { title: "Session A", harnessIdentity: { id: "antigravity" } },
                },
              },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 20,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "已经完成第一步。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-A", title: "Session A", isBlank: false, running: true },
      settings: { enabled: true, displayMode: "switcher", placement: "above" },
      onInvoke: async (method) => {
        if (method === "cancel") {
          cancelCalls += 1;
          return { cancelled: true };
        }
        if (method === "getCached") return { hit: false, entry: null };
        if (method === "startSuggest") {
          return { status: "pending", jobId: "job-A", activeProvider: "agy" };
        }
        if (method === "pollSuggest") {
          pollCalls += 1;
          if (pollCalls < 2) {
            return { status: "pending", jobId: "job-A", activeProvider: "agy" };
          }
          return {
            status: "done",
            result: {
              ok: true,
              provider: "agy",
              elapsedMs: 1200,
              suggestions: ["A 的第一条建议", "A 的第二条建议", "A 的第三条建议"],
            },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(20);

    // 1. Session A finishes -> starts generating in background.
    harness.emitSession({ id: "sess-A", title: "Session A", isBlank: false, running: false });
    await wait(240);
    assert.ok(document.querySelector(".cx-np-skeleton"), "Session A should show loading skeleton");

    // 2. User immediately switches to Session B while Session A is STILL generating!
    const cancelCountBeforeSwitch = cancelCalls;
    harness.emitSession({ id: "sess-B", title: "Session B", isBlank: false, running: false });
    assert.equal(cancelCalls, cancelCountBeforeSwitch, "Switching to Session B must NOT cancel Session A's job");
    assert.equal(document.querySelector(".cx-np-root"), null, "Session B should not show Session A's bar");

    // Wait for Session A's background job to finish polling and save to cache while user is on B.
    await wait(800);
    assert.equal(document.querySelector(".cx-np-root"), null, "Must stay hidden while still on Session B");

    // 3. User switches back to Session A -> suggestions appear immediately!
    harness.emitSession({ id: "sess-A", title: "Session A", isBlank: false, running: false });
    await wait(30);
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "A 的第一条建议");
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "1/3");

    // 4. User switches switcher to 2/3, switches away to B (composer transiently replaced), then switches back to A -> 2/3 preserved!
    document.querySelector(".cx-np-switch-count").click();
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "2/3");

    harness.emitSession({ id: "sess-B", title: "Session B", isBlank: false, running: false });
    await wait(20);

    // Simulate React temporarily removing & re-adding composer-seat during route transition back to A.
    const conv = document.querySelector('[data-cx-region="conversation"]');
    const oldSeat = conv.querySelector("[data-composer-seat]");
    oldSeat.remove();
    harness.emitSession({ id: "sess-A", title: "Session A", isBlank: false, running: false });
    await wait(30);
    const newSeat = document.createElement("div");
    newSeat.setAttribute("data-composer-seat", "");
    newSeat.innerHTML = '<form id="composer-form"><textarea id="composer-input"></textarea></form><div data-cx-region="composer-dock"></div>';
    conv.appendChild(newSeat);
    await wait(160);

    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "2/3");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "A 的第二条建议");

    cleanup();
  } finally {
    env.restore();
  }
});

test("background watchTree completion and stale persisted cache auto-refresh when switching to a thread", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-current">
            <div data-composer-seat>
              <form id="composer-form"><textarea id="composer-input"></textarea></form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
      </body>
    </html>
  `);

  try {
    let startSuggestSessions = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: {
                  asOfSeq: 50,
                  values: { title: "Updated Thread", harnessIdentity: { id: "antigravity" } },
                },
              },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 50,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "最新一轮已完成。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-current", title: "Current", isBlank: false, running: false },
      settings: { enabled: true, triggerScope: "turn-and-updated" },
      onInvoke: async (method, params) => {
        if (method === "getCached") {
          if (params.sessionId === "sess-stale") {
            return {
              hit: true,
              entry: { seq: 10, provider: "agy", suggestions: ["旧缓存建议"] },
            };
          }
          return { hit: false, entry: null };
        }
        if (method === "startSuggest") {
          startSuggestSessions.push(params.sessionId);
          return {
            status: "done",
            result: { ok: true, provider: "agy", suggestions: ["最新生成的建议"] },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(30);

    // 1. Historical observeMessages right after switching to an unvisited thread must NOT trigger in turn-and-updated mode.
    harness.emitSession({ id: "sess-old", title: "Old", isBlank: false, running: false });
    harness.emitMessage({ role: "assistant", seq: 8, isStreaming: false });
    await wait(240);
    assert.equal(startSuggestSessions.includes("sess-old"), false, "Initial historical observeMessages must not auto-trigger");

    // 2. Background thread sess-bg finishes while user is still viewing another session.
    harness.emitTree({ nodes: [{ id: "sess-bg", running: true }] });
    harness.emitTree({ nodes: [{ id: "sess-bg", running: false }] });
    harness.emitSession({ id: "sess-bg", title: "BG", isBlank: false, running: false });
    await wait(240);
    assert.ok(startSuggestSessions.includes("sess-bg"), "Background-completed thread should auto-generate on switch");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "最新生成的建议");

    // 2. Switching to sess-stale whose disk cache seq=10 < live asOfSeq=50 discards stale cache & regenerates!
    harness.emitSession({ id: "sess-stale", title: "Stale", isBlank: false, running: false });
    await wait(260);
    assert.ok(startSuggestSessions.includes("sess-stale"), "Stale cached session should auto-regenerate");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "最新生成的建议");

    cleanup();
  } finally {
    env.restore();
  }
});

test("normalizeSettings sanitizes malformed inputs safely", () => {
  const s = normalizeSettings({
    enabled: "yes",
    provider: "invalid",
    displayMode: "carousel",
    suggestionCount: "99",
    replyStyle: "weird",
    placement: "side",
    clickAction: "explode",
    tabAcceptFirst: "nope",
    showManualTrigger: 1,
    fallbackToHeuristics: "false",
    modelOverride: "  haiku  ",
  });
  assert.equal(s.enabled, true);
  assert.equal(s.provider, "follow");
  assert.equal(s.displayMode, "switcher");
  assert.equal(s.suggestionCount, "3");
  assert.equal(s.replyStyle, "auto");
  assert.equal(s.placement, "above");
  assert.equal(s.clickAction, "fill");
  assert.equal(s.tabAcceptFirst, true);
  assert.equal(s.showManualTrigger, true);
  assert.equal(s.fallbackToHeuristics, true);
  assert.equal(s.progressivePreview, true);
  assert.equal(s.modelOverride, "haiku");
});

test("extractExplicitChoices parses numbered, lettered, and Chinese plan options for heuristic & AI prompts", () => {
  const zhReply = [
    "这里有两种实现思路，你更倾向哪种？",
    "方案一：先做本地轻量预览再异步替换 AI 结果 — 体验最流畅",
    "方案二：直接等 AI 全部返回再渲染 — 实现最简单",
  ].join("\n");
  const zhChoices = extractExplicitChoices(zhReply);
  assert.equal(zhChoices.length, 2);
  assert.match(zhChoices[0].label, /本地轻量预览/);

  const zhHeuristics = generateHeuristicSuggestions({
    messages: [{ role: "assistant", text: zhReply }],
    count: 3,
    locale: "zh-CN",
  });
  assert.equal(zhHeuristics.length, 3);
  assert.match(zhHeuristics[0], /本地轻量预览/);

  const enReply = [
    "Which direction should we take?",
    "- **Option A**: Add Ollama HTTP endpoint",
    "- **Option B**: Keep CLI-only routing",
  ].join("\n");
  const enChoices = extractExplicitChoices(enReply);
  assert.equal(enChoices.length, 2);
  assert.equal(enChoices[0].key, "A");

  const headingReply = [
    "你要走哪一条？",
    "### 1. **先补单测再重构**",
    "### 2. **直接发布补丁**",
  ].join("\n");
  assert.equal(extractExplicitChoices(headingReply).length, 2);

  const prompts = buildSuggestionPrompts({
    messages: [{ role: "assistant", text: enReply }],
    count: 2,
    locale: "en",
    workspaceContext: { workspaceName: "codexhost-next-prompt", gitBranch: "main" },
  });
  assert.match(prompts.systemPrompt, /explicitly presented choices/i);
  assert.match(prompts.userPrompt, /workspace: codexhost-next-prompt, branch: main/);
});

test("local-http provider supports OpenAI-compatible and Ollama native endpoints, plus gemini & cursor-agent CLIs", async () => {
  const requests = [];
  const engine = createSuggestionEngine({
    findBinaryFn: async (name) => (name === "gemini" || name === "cursor-agent" ? `/mock/bin/${name}` : null),
    spawnFn: (binary) => {
      if (binary.endsWith("/gemini")) {
        return createMockChild({
          code: 0,
          stdout: JSON.stringify({ response: '{"suggestions":["Gemini 建议一","Gemini 建议二"]}' }),
        });
      }
      if (binary.endsWith("/cursor-agent")) {
        return createMockChild({
          code: 0,
          stdout: JSON.stringify({ result: '{"suggestions":["Cursor 建议一","Cursor 建议二"]}' }),
        });
      }
      return createMockChild({ code: 1, stderr: "unexpected" });
    },
    fetchFn: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push({ url, headers: init.headers, body });
      if (String(url).endsWith("/api/chat")) {
        return {
          ok: true,
          async json() {
            return { message: { content: '{"suggestions":["Ollama 极速建议1","Ollama 极速建议2"]}' } };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            choices: [{ message: { content: '{"suggestions":["OpenAI 兼容建议1","OpenAI 兼容建议2"]}' } }],
          };
        },
      };
    },
  });

  const oaiRes = await engine.suggest({
    provider: "local-http",
    localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
    localEndpointModel: "qwen2.5:7b",
    localEndpointApiKey: "secret-token",
    count: 2,
    messages: [{ role: "assistant", text: "Completed the refactor." }],
  });
  assert.equal(oaiRes.ok, true);
  assert.equal(oaiRes.provider, "local-http");
  assert.deepEqual(oaiRes.suggestions, ["OpenAI 兼容建议1", "OpenAI 兼容建议2"]);
  assert.equal(requests[0].headers.Authorization, "Bearer secret-token");

  const ollamaRes = await engine.suggest({
    provider: "local-http",
    localEndpointUrl: "http://127.0.0.1:11434/api/chat",
    localEndpointModel: "llama3.2:3b",
    count: 2,
    messages: [{ role: "assistant", text: "Completed the refactor." }],
  });
  assert.equal(ollamaRes.ok, true);
  assert.deepEqual(ollamaRes.suggestions, ["Ollama 极速建议1", "Ollama 极速建议2"]);

  const geminiRes = await engine.suggest({
    provider: "gemini",
    count: 2,
    messages: [{ role: "assistant", text: "Done." }],
  });
  assert.equal(geminiRes.ok, true);
  assert.equal(geminiRes.provider, "gemini");
  assert.deepEqual(geminiRes.suggestions, ["Gemini 建议一", "Gemini 建议二"]);

  const cursorRes = await engine.suggest({
    provider: "cursor-agent",
    count: 2,
    messages: [{ role: "assistant", text: "Done." }],
  });
  assert.equal(cursorRes.ok, true);
  assert.equal(cursorRes.provider, "cursor-agent");
  assert.deepEqual(cursorRes.suggestions, ["Cursor 建议一", "Cursor 建议二"]);

  engine.dispose();
});

test("resolveWindowsCmdShim resolves npm .cmd shims to direct node script invocations safely", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cx-np-shim-test-"));
  try {
    const scriptPath = join(dir, "node_modules", "cli", "bin.js");
    const cmdPath = join(dir, "codex.cmd");
    const resolved = await resolveWindowsCmdShim(cmdPath, {
      readFileFn: async () => `@ECHO off\r\n"%dp0%\\node_modules\\cli\\bin.js" %*\r\n`,
      accessFn: async (p) => p === scriptPath,
    });
    assert.equal(resolved.binary, process.execPath);
    assert.deepEqual(resolved.prefixArgs, [scriptPath]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("backend stats store learns user brevity preference, tracks provider metrics, and records recent errors", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "cx-np-stats-test-"));
  try {
    let seenPrompt = "";
    const engine = createSuggestionEngine({
      dataDir,
      findBinaryFn: async (name) => (name === "agy" ? "/mock/bin/agy" : null),
      spawnFn: (binary, args) => {
        if (args[0] === "conversations" && args[1] === "clean") {
          return createMockChild({ code: 0, stdout: "ok" });
        }
        seenPrompt = args[args.length - 1] || "";
        return createMockChild({
          code: 0,
          stdout: JSON.stringify({
            conversation_id: "44444444-5555-6666-7777-888888888888",
            status: "SUCCESS",
            structured_output: { suggestions: ["跑测试", "提交 commit"] },
          }),
        });
      },
    });

    for (let i = 0; i < 6; i++) {
      await engine.recordFeedback({ action: "accept", index: i % 2 === 0 ? 0 : 1, textLength: 8, provider: "agy" });
    }
    const res = await engine.suggest({
      provider: "agy",
      count: 2,
      messages: [{ role: "assistant", text: "已修复该问题。" }],
    });
    assert.equal(res.ok, true);
    assert.match(seenPrompt, /very short, punchy prompts/i);

    const probe = await engine.probeProviders({ localEndpointUrl: "http://127.0.0.1:11434/api/chat" });
    assert.equal(probe.stats.acceptedCount, 6);
    assert.equal(probe.stats.firstPickRate, 50);
    assert.equal(probe.stats.providerMetrics.agy.okCount, 1);
    assert.equal(probe.providers["local-http"].configured, true);

    await engine.clearStats();
    const afterClear = await engine.getStats();
    assert.equal(afterClear.acceptedCount, 0);
    assert.deepEqual(afterClear.recentErrors, []);
    engine.dispose();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("shouldSkipAutoTurn skips interrupted turns and trivial short acknowledgements", () => {
  assert.equal(shouldSkipAutoTurn({ lastAssistantInterrupted: true, lastAssistantText: "已生成一半..." }), true);
  assert.equal(shouldSkipAutoTurn({ lastAssistantInterrupted: false, hasToolActivity: false, lastAssistantText: "好的。" }), true);
  assert.equal(shouldSkipAutoTurn({ lastAssistantInterrupted: false, hasToolActivity: true, lastAssistantText: "好的。" }), false);
  assert.equal(shouldSkipAutoTurn({ lastAssistantInterrupted: false, hasToolActivity: false, lastAssistantText: "已经修复了登录按钮样式。" }), false);
});

test("web progressive preview reveals local draft while waiting for AI, supports ghost mode, popover, and per-provider diagnostics", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-prog">
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input"></textarea>
                <button type="submit" id="send-btn">发送</button>
              </form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
        <div id="settings-host"></div>
      </body>
    </html>
  `);

  try {
    let pollCount = 0;
    const feedbackEvents = [];
    const testedProviders = [];

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: {
                  asOfSeq: 30,
                  values: { title: "Progressive", harnessIdentity: { id: "antigravity" }, cwd: "/repo/demo", gitBranch: "main" },
                },
              },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 30,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "已经完成优化，请确认下一步。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-prog", title: "Progressive", isBlank: false, running: true },
      settings: {
        enabled: true,
        displayMode: "ghost",
        progressivePreview: true,
        placement: "above",
      },
      onInvoke: async (method, params) => {
        if (method === "recordFeedback") {
          feedbackEvents.push(params);
          return { recorded: true };
        }
        if (method === "getCached") return { hit: false, entry: null };
        if (method === "probeProviders") {
          return {
            providers: {
              agy: { installed: true, binary: "/bin/agy", cooldownMsRemaining: 0 },
              codex: { installed: true, binary: "/bin/codex", cooldownMsRemaining: 0 },
              "local-http": { installed: false, binary: "http://127.0.0.1:11434/v1/chat/completions", configured: false },
            },
            cacheEntries: 2,
            stats: {
              acceptedCount: 5,
              firstPickRate: 80,
              providerMetrics: { agy: { okCount: 4, failCount: 0, avgLatencyMs: 3200 } },
              recentErrors: [{ provider: "claude", reason: "no_credential", message: "Not logged in" }],
            },
          };
        }
        if (method === "startTestSuggest") {
          testedProviders.push(params.provider);
          return {
            status: "done",
            result: { ok: true, provider: params.provider || "agy", elapsedMs: 900, suggestions: ["测速通过"] },
          };
        }
        if (method === "startSuggest") {
          return {
            status: "pending",
            jobId: "job-prog",
            activeProvider: "agy",
            heuristicPreview: ["本地秒出预览建议", "本地第二条预览"],
          };
        }
        if (method === "pollSuggest") {
          pollCount += 1;
          if (pollCount < 6) {
            return { status: "pending", jobId: "job-prog", activeProvider: "agy" };
          }
          return {
            status: "done",
            result: {
              ok: true,
              provider: "agy",
              elapsedMs: 1800,
              suggestions: ["AI 精炼后的超长工程指令建议，用来验证完整文案展示与采纳反馈记录功能正常", "第二条精炼建议"],
            },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(30);

    // Turn finishes -> starts pending job with heuristicPreview
    harness.emitSession({ id: "sess-prog", title: "Progressive", isBlank: false, running: false });
    await wait(260);
    assert.ok(document.querySelector(".cx-np-skeleton"), "Initially shows skeleton before 1.2s preview delay");

    // After ~1.35s, progressive local preview appears in Ghost mode with refining badge!
    await wait(1350);
    assert.ok(document.querySelector(".cx-np-ghost"), "Ghost mode button should render");
    assert.ok(document.querySelector(".cx-np-refining"), "Refining badge should show while AI job is still running");
    assert.equal(document.querySelector(".cx-np-ghost-text").textContent, "本地秒出预览建议");

    // Wait for poll #6 to finish -> seamlessly replaces preview with AI result and removes refining badge!
    await wait(1000);
    assert.equal(document.querySelector(".cx-np-refining"), null, "Refining badge clears once AI arrives");
    assert.match(document.querySelector(".cx-np-ghost-text").textContent, /AI 精炼后的超长工程指令/);

    // Click ghost suggestion -> fills input and records feedback!
    document.querySelector(".cx-np-ghost").click();
    assert.equal(feedbackEvents.length, 1);
    assert.equal(feedbackEvents[0].action, "accept");

    // Verify upgraded diagnostics settings page (per-provider test + recent errors)
    const diagHost = document.getElementById("settings-host");
    const disposeDiag = harness.settingsPages[0].render(diagHost, new AbortController().signal);
    await wait(40);
    assert.ok(diagHost.textContent.includes("累计采纳：5 次"), "Diagnostics should show usage stats");
    assert.ok(diagHost.textContent.includes("[claude] no_credential"), "Diagnostics should show recent error log");
    const codexTestBtn = diagHost.querySelector('.cx-np-diag-mini-btn[data-provider="codex"]');
    assert.ok(codexTestBtn, "Each installed engine should have an individual benchmark button");
    codexTestBtn.click();
    await wait(40);
    assert.deepEqual(testedProviders, ["codex"]);

    disposeDiag();
    cleanup();
  } finally {
    env.restore();
  }
});

test("Esc from focused empty composer dismisses bar & cancels refining job; switch-back preserves progressive preview", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-esc">
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input"></textarea>
                <button type="submit" id="send-btn">发送</button>
              </form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
      </body>
    </html>
  `);

  try {
    let cancelCount = 0;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: 12, values: { title: "Esc Test" } } },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 12,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "已经完成这次优化。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-esc", title: "Esc Test", isBlank: false, running: true },
      settings: { enabled: true, displayMode: "switcher", progressivePreview: true, placement: "above" },
      onInvoke: async (method) => {
        if (method === "cancel") {
          cancelCount += 1;
          return { cancelled: true };
        }
        if (method === "getCached") return { hit: false, entry: null };
        if (method === "recordFeedback") return { recorded: true };
        if (method === "startSuggest") {
          return {
            status: "pending",
            jobId: "job-esc",
            activeProvider: "agy",
            heuristicPreview: ["预览建议一", "预览建议二"],
          };
        }
        if (method === "pollSuggest") {
          return { status: "pending", jobId: "job-esc", activeProvider: "agy" };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(20);

    // 1. Start generation, wait for progressive preview to appear (~1.38s)
    harness.emitSession({ id: "sess-esc", title: "Esc Test", isBlank: false, running: false });
    await wait(1520);
    assert.ok(document.querySelector(".cx-np-refining"), "Refining preview should be visible");

    // 2. Switch away to sess-other and immediately back to sess-esc -> must restore refining preview, NOT regress to skeleton!
    harness.emitSession({ id: "sess-other", title: "Other", isBlank: false, running: false });
    await wait(20);
    harness.emitSession({ id: "sess-esc", title: "Esc Test", isBlank: false, running: false });
    await wait(20);
    assert.ok(document.querySelector(".cx-np-refining"), "Switch-back must preserve active progressive preview");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "预览建议一");

    // 3. Focus empty composer and press Esc -> dismisses bar AND cancels backend refining job!
    const input = document.getElementById("composer-input");
    input.focus();
    const beforeCancel = cancelCount;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(document.querySelector(".cx-np-root"), null, "Esc in focused empty composer must dismiss bar");
    assert.equal(cancelCount, beforeCancel + 1, "Esc while refining must cancel in-flight backend job");

    cleanup();
  } finally {
    env.restore();
  }
});

test("fillComposerInput uses single-shot paste on Lexical contenteditable editors without duplicating text", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div id="lexical-editor" contenteditable="true"><p><br></p></div>
        <div id="plain-ce" contenteditable="true"></div>
      </body>
    </html>
  `);

  try {
    // 1. Simulate CodexHost Lexical composer: intercepts paste synchronously via preventDefault()
    //    and commits text asynchronously in a microtask. Must NOT duplicate via textContent fallback!
    const lexicalEl = document.getElementById("lexical-editor");
    let pasteCalls = 0;
    let inputEvents = 0;
    let selectionChangeEvents = 0;
    document.addEventListener("selectionchange", () => {
      selectionChangeEvents += 1;
    });
    lexicalEl.addEventListener("paste", (event) => {
      pasteCalls += 1;
      const text = event.clipboardData?.getData("text/plain") || "";
      event.preventDefault();
      queueMicrotask(() => {
        lexicalEl.innerHTML = `<p>${text}</p>`;
      });
    });
    lexicalEl.addEventListener("input", () => {
      inputEvents += 1;
    });

    const ok = fillComposerInput(lexicalEl, "帮我跑一下单元测试");
    assert.equal(ok, true);
    assert.equal(pasteCalls, 1, "Should dispatch paste exactly once");
    assert.equal(selectionChangeEvents >= 1, true, "Should sync Lexical selection via selectionchange before paste");
    assert.equal(inputEvents, 0, "Must NOT fire extra synthetic input when Lexical handled paste");
    // Before microtask, DOM was NOT mutated by textContent fallback!
    assert.equal(lexicalEl.textContent, "");
    await wait(5);
    // After Lexical microtask commits, exact text appears ONCE!
    assert.equal(lexicalEl.textContent, "帮我跑一下单元测试");

    // 2. Plain contenteditable without paste handler still falls back cleanly.
    const plainEl = document.getElementById("plain-ce");
    fillComposerInput(plainEl, "继续下一步");
    assert.equal(plainEl.textContent, "继续下一步");
  } finally {
    env.restore();
  }
});

test("v1.2 context accuracy: skips already-completed actions, filters changelog summaries, and extracts trailing questions & offers", () => {
  assert.equal(classifyPromptIntent("跑一下单元测试验证"), "verify");
  assert.equal(classifyPromptIntent("帮我提交 git commit 并发版"), "commit_release");
  assert.equal(classifyPromptIntent("检查一下边界情况"), "review_edge");
  assert.equal(classifyPromptIntent("总结一下改动和使用方式"), "explain_doc");
  assert.equal(classifyPromptIntent("继续推进下一步优化"), "implement");

  // Completed summary list must NOT be mistaken for decision choices!
  const summaryReply = [
    "### 本次核心改动总结",
    "1. 已修复 Lexical 输入框重复写入问题",
    "2. 新增了双阶段秒出预览功能",
    "3. 补齐了移动端跟手滑动体验",
    "单测 22/22 全通过，已提交并发布 v1.1.2，同步插件市场完成。",
  ].join("\n");
  assert.deepEqual(extractExplicitChoices(summaryReply), [], "Completed changelog summary should not extract as choices");

  const hl = extractActivityHighlights([{ role: "assistant", text: summaryReply }]);
  assert.equal(hl.alreadyTested, true);
  assert.equal(hl.alreadyCommitted, true);
  assert.equal(hl.alreadyReleased, true);
  assert.equal(hl.alreadySummarized, true);

  // Heuristics after release must NOT suggest re-running tests or re-committing!
  const afterRelease = generateHeuristicSuggestions({
    messages: [{ role: "assistant", text: summaryReply }],
    count: 3,
    locale: "zh-CN",
  });
  assert.equal(afterRelease.some((s) => /git commit|跑一下测试/.test(s)), false);

  // Trailing question & pending offers extraction
  const offerReply = "已经完成接口重构。\n如果你需要，我可以帮你补上集成测试并更新 README。\n要不要现在直接跑一轮回归？";
  assert.equal(extractTrailingQuestion(offerReply), "要不要现在直接跑一轮回归？");
  assert.ok(extractPendingOffers(offerReply).length >= 1);

  const prompts = buildSuggestionPrompts({
    messages: [{ role: "assistant", text: offerReply }],
    count: 3,
    locale: "zh-CN",
  });
  assert.match(prompts.systemPrompt, /要不要现在直接跑一轮回归/);
  assert.match(prompts.userPrompt, /assistant offered:/);
});

test("v1.2 local preference learning tracks intents, workspace style samples, strips secrets, re-ranks heuristics, and honors opt-out", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "cx-np-pref-v12-"));
  try {
    let seenPrompt = "";
    const engine = createSuggestionEngine({
      dataDir,
      findBinaryFn: async (name) => (name === "agy" ? "/mock/bin/agy" : null),
      spawnFn: (binary, args) => {
        if (args[0] === "conversations" && args[1] === "clean") {
          return createMockChild({ code: 0, stdout: "ok" });
        }
        seenPrompt = args[args.length - 1] || "";
        return createMockChild({
          code: 0,
          stdout: JSON.stringify({
            conversation_id: "55555555-6666-7777-8888-999999999999",
            status: "SUCCESS",
            structured_output: { suggestions: ["提交并发布", "检查边界"] },
          }),
        });
      },
    });

    // Record workspace-specific commit_release + short phrasing habits, plus a secret-like sample that must be stripped
    await engine.recordFeedback({ action: "send", index: 0, text: "没问题，直接提交发版", textLength: 10, workspaceName: "codexhost-next-prompt" });
    await engine.recordFeedback({ action: "send", index: 0, text: "帮我提交 git commit", textLength: 15, workspaceName: "codexhost-next-prompt" });
    await engine.recordFeedback({ action: "accept", index: 0, text: "同步市场发版", textLength: 6, workspaceName: "codexhost-next-prompt" });
    await engine.recordFeedback({ action: "accept", index: 0, text: "sk-1234567890abcdef secret token", textLength: 12, workspaceName: "codexhost-next-prompt" });
    await engine.recordFeedback({ action: "dismiss", index: 2, text: "总结一下改动和文档", textLength: 10, workspaceName: "codexhost-next-prompt" });
    await engine.recordFeedback({ action: "dismiss", index: 2, text: "解释一下原因", textLength: 6, workspaceName: "codexhost-next-prompt" });
    await engine.recordFeedback({ action: "dismiss", index: 2, text: "写一份 README 说明", textLength: 12, workspaceName: "codexhost-next-prompt" });

    const stats = await engine.getStats();
    assert.equal(stats.acceptedCount, 4);
    assert.ok(stats.topIntents.includes("commit_release"), "Should learn commit_release as top intent");
    assert.equal(stats.recentSamples.some((s) => s.includes("sk-1234567890")), false, "Secrets must never be stored in style samples");
    assert.ok(stats.recentSamples.includes("没问题，直接提交发版"));

    // Enabled learning injects brevity & intent preferences into AI prompt WITHOUT verbatim historical samples
    await engine.suggest({
      provider: "agy",
      count: 2,
      enablePreferenceLearning: true,
      workspaceContext: { workspaceName: "codexhost-next-prompt", gitBranch: "main" },
      messages: [{ role: "assistant", text: "已经修改完代码。" }],
    });
    assert.match(seenPrompt, /commit_release/);
    assert.equal(
      seenPrompt.includes("没问题，直接提交发版"),
      false,
      "Must NOT inject verbatim historical prompt samples into LLM system prompt",
    );

    // Opt-out (enablePreferenceLearning: false) does NOT inject learned profile
    seenPrompt = "";
    await engine.suggest({
      provider: "agy",
      count: 2,
      enablePreferenceLearning: false,
      workspaceContext: { workspaceName: "codexhost-next-prompt", gitBranch: "main" },
      messages: [{ role: "assistant", text: "已经修改完代码。" }],
    });
    assert.equal(seenPrompt.includes("Learned user preference"), false);

    // Learned intentWeights re-rank heuristic suggestions cleanly
    const reranked = generateHeuristicSuggestions({
      messages: [
        { role: "tool", text: "edit_file (src/app.ts)" },
        { role: "assistant", text: "已修复 src/app.ts，测试 10/10 全部通过。" },
      ],
      count: 3,
      locale: "zh-CN",
      intentWeights: { commit_release: 4, review_edge: -1 },
    });
    assert.match(reranked[0], /commit/i, "Strong commit_release preference should promote commit to slot #1");

    engine.dispose();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("v1.3 backend prefs store persists pins & muted sessions and focusIntent steers prompts & heuristics", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "cx-np-v13-prefs-"));
  try {
    const engine = createSuggestionEngine({ dataDir, findBinaryFn: async () => null });

    const p1 = await engine.togglePin({ text: "同步到 Notion" });
    assert.equal(p1.pinned, true);
    assert.deepEqual(p1.pinnedPrompts, ["同步到 Notion"]);

    const m1 = await engine.setSessionMuted({ sessionId: "sess-muted-1", muted: true });
    assert.equal(m1.muted, true);
    assert.deepEqual(m1.mutedSessions, ["sess-muted-1"]);

    const probe = await engine.probeProviders();
    assert.equal(probe.pinnedCount, 1);
    assert.equal(probe.mutedCount, 1);
    engine.dispose();

    // Persists across restart!
    const engine2 = createSuggestionEngine({ dataDir, findBinaryFn: async () => null });
    const loaded = await engine2.getPrefs();
    assert.deepEqual(loaded.pinnedPrompts, ["同步到 Notion"]);
    assert.deepEqual(loaded.mutedSessions, ["sess-muted-1"]);

    const unpin = await engine2.togglePin({ text: "同步到 Notion" });
    assert.equal(unpin.pinned, false);
    assert.deepEqual(unpin.pinnedPrompts, []);

    await engine2.clearMutedSessions();
    assert.equal((await engine2.probeProviders()).mutedCount, 0);

    // focusIntent steers both AI prompts and local heuristics
    const verifyPrompt = buildSuggestionPrompts({
      messages: [{ role: "assistant", text: "完成了重构。" }],
      count: 3,
      locale: "zh-CN",
      focusIntent: "verify",
    });
    assert.match(verifyPrompt.systemPrompt, /DIRECTION OVERRIDE.*testing, verification/i);

    const commitHeuristics = generateHeuristicSuggestions({
      messages: [{ role: "assistant", text: "完成了重构。" }],
      count: 3,
      locale: "zh-CN",
      focusIntent: "commit_release",
    });
    assert.match(commitHeuristics[0], /git commit/);
    engine2.dispose();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("v1.3 web UI supports append chaining (incl. Lexical tail paste), focus direction menu, pinned drawer, and per-session mute", async () => {
  assert.equal(joinAppendedPrompt("跑一下测试。", "帮我提交 git commit"), "跑一下测试，然后帮我提交 git commit");
  assert.equal(joinAppendedPrompt("Run tests.", "commit the diff"), "Run tests, then commit the diff");
  assert.deepEqual(parsePinnedPrompts("继续推进 | 同步到 Notion\n继续推进"), ["继续推进", "同步到 Notion"]);

  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-v13">
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input"></textarea>
                <button type="submit" id="send-btn">发送</button>
              </form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
        <div id="lexical-append" contenteditable="true"><p>跑一下测试</p></div>
      </body>
    </html>
  `);

  try {
    // 1. Lexical append mode pastes only the connector + suffix without overwriting existing text!
    const lexEl = document.getElementById("lexical-append");
    let pastedPayload = "";
    lexEl.addEventListener("paste", (event) => {
      pastedPayload = event.clipboardData?.getData("text/plain") || "";
      event.preventDefault();
    });
    fillComposerInput(lexEl, "帮我提交 commit", { mode: "append" });
    assert.equal(pastedPayload, "，然后帮我提交 commit");

    // 2. Full UI flow: append chaining, direction focus chips, pinned drawer, and per-session mute
    const startCalls = [];
    let persistedPins = [];
    let mutedList = [];

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: 15, values: { title: "v1.3 Test" } } },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 15,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "已经完成代码修改。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-v13", title: "v1.3 Test", isBlank: false, running: false },
      settings: {
        enabled: true,
        displayMode: "switcher",
        placement: "above",
        pinnedPrompts: "同步到 Notion | 继续推进",
      },
      onInvoke: async (method, params) => {
        if (method === "getPrefs") return { pinnedPrompts: [...persistedPins], mutedSessions: [...mutedList] };
        if (method === "togglePin") {
          const exists = persistedPins.includes(params.text);
          persistedPins = exists ? persistedPins.filter((p) => p !== params.text) : [params.text, ...persistedPins];
          return { pinned: !exists, pinnedPrompts: [...persistedPins] };
        }
        if (method === "setSessionMuted") {
          mutedList = params.muted ? [...new Set([...mutedList, params.sessionId])] : mutedList.filter((id) => id !== params.sessionId);
          return { muted: params.muted, mutedSessions: [...mutedList] };
        }
        if (method === "getCached") {
          return {
            hit: true,
            entry: {
              seq: 15,
              provider: "agy",
              suggestions: ["跑一下测试验证", "帮我提交 git commit", "检查边界细节"],
            },
          };
        }
        if (method === "startSuggest") {
          startCalls.push(params);
          return {
            status: "done",
            result: { ok: true, provider: "agy", suggestions: ["定向验证建议1", "定向验证建议2"] },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(60);

    // Append chaining via "+" button -> fills #1, stays open, advances to #2, then "+" appends #2!
    const input = document.getElementById("composer-input");
    document.querySelector(".cx-np-action--append").click();
    assert.equal(input.value, "跑一下测试验证");
    assert.ok(document.querySelector(".cx-np-root"), "Bar should stay open in append mode");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "帮我提交 git commit");

    document.querySelector(".cx-np-action--append").click();
    assert.equal(input.value, "跑一下测试验证，然后帮我提交 git commit");

    // Clear input to return to empty state
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(20);

    // Open pinned drawer via ★ -> shows settings pins + pin-current action
    document.querySelector(".cx-np-action--pin").click();
    assert.ok(document.querySelector(".cx-np-menu--pins"), "Pins drawer should open");
    assert.ok(document.querySelector(".cx-np-menu--pins").textContent.includes("同步到 Notion"));
    // Click pin-current -> persists to backend
    document.querySelector(".cx-np-menu-item--accent").click();
    await wait(20);
    assert.equal(persistedPins.length, 1);

    // Right-click ↻ -> opens focus direction menu and triggers focusIntent="verify"
    document.querySelector(".cx-np-action--refresh").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const verifyBtn = document.querySelector('.cx-np-menu--focus [data-focus-intent="verify"]');
    assert.ok(verifyBtn, "Focus menu should offer verify chip");
    verifyBtn.click();
    await wait(60);
    assert.equal(startCalls.length, 1);
    assert.equal(startCalls[0].focusIntent, "verify");

    // Right-click × -> mutes this session and suppresses subsequent auto-triggers!
    document.querySelector(".cx-np-action--dismiss").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await wait(30);
    assert.deepEqual(mutedList, ["sess-v13"]);
    assert.ok(document.querySelector(".cx-np-dock-trigger--muted"), "Dock trigger should show muted state");

    const callsBeforeTurn = startCalls.length;
    harness.emitSession({ id: "sess-v13", title: "v1.3 Test", isBlank: false, running: true });
    harness.emitSession({ id: "sess-v13", title: "v1.3 Test", isBlank: false, running: false });
    await wait(240);
    assert.equal(startCalls.length, callsBeforeTurn, "Muted session must NOT auto-trigger CLI after turn");

    // Clicking muted ✨ dock trigger unmutes & generates immediately!
    document.querySelector(".cx-np-dock-trigger--muted").click();
    await wait(60);
    assert.deepEqual(mutedList, []);
    assert.equal(startCalls.length, callsBeforeTurn + 1);

    cleanup();
  } finally {
    env.restore();
  }
});

test("v1.4 layered sampling preserves user dialogue across heavy tool bursts, detects scenes, and grounds heuristics", () => {
  const heavyToolTurn = [
    { role: "user", text: "帮我重构支付回调的幂等校验逻辑" },
    { role: "assistant", text: "好的，我先排查一下相关文件。" },
    { role: "tool", text: "read_file (src/pay/callback.ts)" },
    { role: "tool", text: "read_file (src/pay/store.ts)" },
    { role: "tool", text: "read_file (src/pay/types.ts)" },
    { role: "tool", text: "edit_file (src/pay/callback.ts)" },
    { role: "tool", text: "edit_file (src/pay/store.ts)" },
    { role: "tool", text: "run_command (npm run lint)" },
    { role: "tool", text: "run_command (git diff)" },
    { role: "tool", text: "run_command (git status)" },
    { role: "assistant", text: "已完成 `src/pay/callback.ts` 的幂等锁重构。后续可以顺便补充并发重试的集成测试。" },
  ];

  // Layered sampling in both web and backend must keep the original user turn despite 8 tool events!
  const webSampled = selectLayeredMessages(heavyToolTurn, 4);
  assert.equal(webSampled[0].role, "user");
  assert.match(webSampled[0].text, /幂等校验/);
  assert.equal(webSampled[webSampled.length - 1].role, "assistant");

  const backendSampled = sanitizeMessages(heavyToolTurn, 4);
  assert.equal(backendSampled[0].role, "user");
  assert.match(backendSampled[0].text, /幂等校验/);

  // Scene detection distinguishes coding vs planning vs docs vs general Q&A
  assert.equal(detectConversationScene(backendSampled), "code_change");
  assert.equal(
    detectConversationScene([
      { role: "user", text: "帮我想一下下一季度产品增长策略和架构规划" },
      { role: "assistant", text: "这里有一套整体规划和架构思路，分为拉新和留存两个维度。" },
    ]),
    "planning_design",
  );
  assert.equal(
    detectConversationScene([
      { role: "user", text: "帮我润色一段产品发布公告文案" },
      { role: "assistant", text: "以下是润色后的公告文案草稿，突出核心卖点。" },
    ]),
    "docs_summary",
  );
  assert.equal(
    detectConversationScene([
      { role: "user", text: "手冲咖啡水温92度和88度口感有什么区别？" },
      { role: "assistant", text: "92度萃取率更高、风味更饱满，88度则更偏柔顺甜感、苦涩感更低。" },
    ]),
    "general_qa",
  );

  // Non-code scene heuristics & prompts must NEVER emit coding clichés like git commit or run tests
  const qaMessages = [
    { role: "user", text: "手冲咖啡水温92度和88度口感有什么区别？" },
    { role: "assistant", text: "92度萃取率更高、风味更饱满，88度则更偏柔顺甜感、苦涩感更低。" },
  ];
  const qaHeuristics = generateHeuristicSuggestions({ messages: qaMessages, count: 3, locale: "zh-CN" });
  assert.equal(qaHeuristics.some((s) => /git commit|跑一下测试|单测/i.test(s)), false);
  const qaPrompts = buildSuggestionPrompts({ messages: qaMessages, count: 3, locale: "zh-CN" });
  assert.equal(qaPrompts.scene, "general_qa");
  assert.match(qaPrompts.systemPrompt, /NEVER suggest unrelated coding clichés/i);

  // Grounded heuristics pick up open items & concrete files, and respect excludeSuggestions
  const grounded = generateHeuristicSuggestions({ messages: backendSampled, count: 3, locale: "zh-CN" });
  assert.ok(
    grounded.some((s) => s.includes("并发重试的集成测试") || s.includes("pay/callback.ts")),
    `Expected grounded suggestion referencing open item or file, got: ${JSON.stringify(grounded)}`,
  );
  const refreshed = generateHeuristicSuggestions({
    messages: backendSampled,
    count: 3,
    locale: "zh-CN",
    excludeSuggestions: grounded.slice(0, 2),
  });
  assert.equal(refreshed.includes(grounded[0]), false, "Excluded suggestion must not reappear on refresh");

  // New generic focus intents steer prompts & heuristics cleanly
  const altPrompt = buildSuggestionPrompts({
    messages: qaMessages,
    count: 3,
    locale: "zh-CN",
    focusIntent: "alternatives",
  });
  assert.match(altPrompt.systemPrompt, /alternative angles/i);
  const deepHeuristics = generateHeuristicSuggestions({
    messages: qaMessages,
    count: 3,
    locale: "zh-CN",
    focusIntent: "deep_dive",
  });
  assert.equal(deepHeuristics.length, 3);
});

test("v1.4 backend prevents fallback cliché echo chamber, supports draft completion, and raises temperature on refresh", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "cx-np-v14-backend-"));
  try {
    const httpRequests = [];
    const engine = createSuggestionEngine({
      dataDir,
      findBinaryFn: async () => null,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(init.body);
        httpRequests.push(body);
        const isDraft = body.messages[0].content.includes("complete and refine a user's partial draft");
        return {
          ok: true,
          async json() {
            return {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      suggestions: isDraft
                        ? [
                            "帮我把登录超时逻辑改成指数退避重试，并补充单测",
                            "帮我把登录超时逻辑改成指数退避重试，重点处理 429 状态码",
                          ]
                        : ["已经看过的旧建议", "检查一下并发锁释放的超时兜底", "补充下幂等键过期策略"],
                    }),
                  },
                },
              ],
            };
          },
        };
      },
    });

    // Fallback accepts must NOT pollute authentic style samples!
    for (let i = 0; i < 4; i++) {
      await engine.recordFeedback({
        action: "accept",
        index: 0,
        text: "跑一下测试验证这次改动",
        textLength: 11,
        workspaceName: "demo",
        fallback: true,
      });
    }
    const stats = await engine.getStats();
    assert.deepEqual(stats.recentSamples, [], "Fallback template clicks must never be stored as authentic user samples");

    // Refresh with excludeSuggestions raises HTTP temperature & filters exact repeats
    const refreshed = await engine.suggest({
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      count: 2,
      forceRefresh: true,
      excludeSuggestions: ["已经看过的旧建议"],
      messages: [
        { role: "user", text: "重构锁逻辑" },
        { role: "assistant", text: "已经修改完 `lock.ts` 的代码。" },
      ],
    });
    assert.equal(refreshed.ok, true);
    assert.equal(refreshed.scene, "code_change");
    assert.equal(refreshed.suggestions.includes("已经看过的旧建议"), false, "Exact excluded suggestion should be filtered out");
    assert.equal(httpRequests[0].temperature, 0.65, "forceRefresh should raise sampling temperature");

    // Draft completion mode uses draft prompt, returns draftMode: true, and does NOT pollute session cache
    const draftRes = await engine.suggest({
      sessionId: "sess-draft-1",
      seq: 9,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      count: 2,
      draftText: "帮我把登录超时逻辑改成",
      messages: [
        { role: "user", text: "登录偶尔超时" },
        { role: "assistant", text: "我看了一下 `auth.ts`，目前只发了一次请求没有重试。" },
      ],
    });
    assert.equal(draftRes.ok, true);
    assert.equal(draftRes.draftMode, true);
    assert.match(draftRes.suggestions[0], /指数退避/);
    assert.equal((await engine.getCached({ sessionId: "sess-draft-1", seq: 9 })).hit, false, "Draft completions must not overwrite session cache");

    // Heuristic draft completion works offline too
    const draftHeuristic = generateHeuristicSuggestions({
      messages: [{ role: "assistant", text: "看了一下 `auth.ts` 的超时逻辑。" }],
      count: 3,
      locale: "zh-CN",
      draftText: "帮我加上超时重试",
    });
    assert.equal(draftHeuristic.length, 3);
    assert.ok(draftHeuristic.every((s) => s.startsWith("帮我加上超时重试")));

    engine.dispose();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("v1.4 web UI supports draft completion (Alt+G / dock trigger / Tab accept), dynamic scene focus menu, and refresh dedup", async () => {
  // Dynamic focus menu switches options cleanly by scene
  const codeOpts = getFocusMenuOptions("code_change").map(([k]) => k);
  const designOpts = getFocusMenuOptions("planning_design").map(([k]) => k);
  assert.ok(codeOpts.includes("verify") && codeOpts.includes("commit_release"));
  assert.ok(designOpts.includes("deep_dive") && designOpts.includes("alternatives") && designOpts.includes("next_action"));
  assert.equal(designOpts.includes("commit_release"), false);

  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-v14">
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input"></textarea>
                <button type="submit" id="send-btn">发送</button>
              </form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
      </body>
    </html>
  `);

  try {
    const startCalls = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: 20, values: { title: "架构规划讨论" } } },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: 19,
                      type: "user/message",
                      data: { message: { content: [{ type: "text", text: "帮我规划一下多租户隔离架构方案" }] } },
                    },
                  },
                  {
                    type: "event",
                    event: {
                      seq: 20,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "整体架构可以先对比独立库与共享库加租户字段两种方案。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-v14", title: "架构规划讨论", isBlank: false, running: false },
      settings: { enabled: true, displayMode: "switcher", placement: "above", showManualTrigger: true },
      onInvoke: async (method, params) => {
        if (method === "getPrefs") return { pinnedPrompts: [], mutedSessions: [] };
        if (method === "getCached") {
          return {
            hit: true,
            entry: {
              seq: 20,
              provider: "agy",
              scene: "planning_design",
              suggestions: ["对比下这两种隔离方案的运维成本", "先拆解共享库方案的数据安全边界"],
            },
          };
        }
        if (method === "startSuggest") {
          startCalls.push(params);
          if (params.draftText) {
            return {
              status: "done",
              result: {
                ok: true,
                provider: "agy",
                scene: "planning_design",
                draftMode: true,
                suggestions: [
                  `${params.draftText}，重点评估迁移成本与数据隔离风险`,
                  `${params.draftText}，并给出一套分阶段落地方案`,
                ],
              },
            };
          }
          return {
            status: "done",
            result: {
              ok: true,
              provider: "agy",
              scene: "planning_design",
              suggestions: ["换个角度看：按租户规模做混合路由可行吗？"],
            },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(60);

    // 1. In planning_design scene, right-click ↻ opens dynamic non-code focus options!
    document.querySelector(".cx-np-action--refresh").dispatchEvent(
      new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    assert.ok(
      document.querySelector('.cx-np-menu--focus [data-focus-intent="deep_dive"]'),
      "Planning scene should show deep_dive focus option",
    );
    assert.equal(
      document.querySelector('.cx-np-menu--focus [data-focus-intent="commit_release"]'),
      null,
      "Planning scene must NOT show commit_release option",
    );

    // 2. Clicking ↻ sends currently visible suggestions in excludeSuggestions!
    document.querySelector(".cx-np-action--refresh").click();
    await wait(60);
    assert.equal(startCalls.length, 1);
    assert.ok(startCalls[0].excludeSuggestions.includes("对比下这两种隔离方案的运维成本"));

    // 3. Typing a partial draft hides normal bar and turns dock ✨ into draft completion trigger!
    const input = document.getElementById("composer-input");
    input.value = "帮我重点对比下共享库方案";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(20);
    assert.equal(document.querySelector(".cx-np-root"), null, "Normal bar should hide while typing draft");
    const draftTrigger = document.querySelector(".cx-np-dock-trigger--draft");
    assert.ok(draftTrigger, "Dock trigger should switch to draft-completion state");

    // 4. Trigger draft completion via Alt+G -> renders draft badge & Tab accepts full completion!
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", code: "KeyG", altKey: true, bubbles: true, cancelable: true }),
    );
    await wait(60);
    assert.equal(startCalls.length, 2);
    assert.equal(startCalls[1].draftText, "帮我重点对比下共享库方案");
    assert.ok(document.querySelector(".cx-np-draft-tag"), "Draft completion bar should show 续写 badge");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    assert.equal(input.value, "帮我重点对比下共享库方案，重点评估迁移成本与数据隔离风险");
    assert.equal(document.querySelector(".cx-np-root"), null, "Bar closes after accepting draft completion");

    cleanup();
  } finally {
    env.restore();
  }
});

test("v1.5 ignores Mermaid/fenced code blocks in choice extraction, parses git status, and extracts partial JSON streams", () => {
  // 1. Real-world regression: Mermaid flowchart lines like `B --> C["..."]` must NEVER be extracted as choices!
  const mermaidReply = [
    "下面是改完后的流程：",
    "```mermaid",
    "flowchart LR",
    '  A["对话/选区 + Git状态"] --> B["流式HTTP或CLI"]',
    '  B --> C["首条增量上屏 + 补齐2~3条"]',
    '  C --> D["批次历史栈"]',
    "```",
    "请确认是否按此推进？",
  ].join("\n");
  assert.deepEqual(extractExplicitChoices(mermaidReply), [], "Mermaid lines inside fenced code block must not be parsed as choices");

  // 2. Git porcelain v1 status parser
  const dirtyGit = parseGitStatusPorcelain([
    "## main...origin/main [ahead 2]",
    " M backend/index.mjs",
    "?? dist/new-file.txt",
    "UU web/conflict.mjs",
  ].join("\n"));
  assert.equal(dirtyGit.branch, "main");
  assert.equal(dirtyGit.ahead, 2);
  assert.equal(dirtyGit.dirtyCount, 3);
  assert.equal(dirtyGit.untrackedCount, 1);
  assert.equal(dirtyGit.conflictCount, 1);
  assert.equal(dirtyGit.isClean, false);
  assert.ok(dirtyGit.changedFiles.includes("backend/index.mjs"));

  const cleanGit = parseGitStatusPorcelain("## main...origin/main\n");
  assert.equal(cleanGit.isClean, true);
  assert.equal(cleanGit.ahead, 0);

  // Clean git suppresses boilerplate git commit suggestion
  const cleanHeuristics = generateHeuristicSuggestions({
    messages: [
      { role: "tool", text: "edit_file (src/app.ts)" },
      { role: "assistant", text: "已经修改完 `src/app.ts`。" },
    ],
    count: 3,
    locale: "zh-CN",
    gitStatus: cleanGit,
  });
  assert.equal(cleanHeuristics.some((s) => /git commit/i.test(s)), false, "Clean git tree should not suggest git commit");

  // Merge conflict takes top priority
  const conflictHeuristics = generateHeuristicSuggestions({
    messages: [{ role: "assistant", text: "尝试拉取最新代码。" }],
    count: 3,
    locale: "zh-CN",
    gitStatus: dirtyGit,
  });
  assert.match(conflictHeuristics[0], /合并冲突/);

  // 3. Incremental partial JSON string extraction for streaming first-pill display
  const partial1 = '{"suggestions": ["帮我先跑一下单测", "再检查下并发';
  assert.deepEqual(extractPartialSuggestionsFromJsonStream(partial1, 3), ["帮我先跑一下单测"]);
  const partial2 = '{"suggestions": ["第一条建议", "第二条\\"带引号\\"建议", "第三条';
  assert.deepEqual(extractPartialSuggestionsFromJsonStream(partial2, 3), ["第一条建议", '第二条"带引号"建议']);
});

test("v1.5 backend supports SSE streaming first-pill, git probe, selection/steer prompts, workspace prefs, and usage stats", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "cx-np-v15-backend-"));
  try {
    let capturedPrompt = "";
    const encoder = new TextEncoder();
    const engine = createSuggestionEngine({
      dataDir,
      findBinaryFn: async () => null,
      probeGitFn: async () => ({
        branch: "feat/v15",
        ahead: 1,
        behind: 0,
        dirtyCount: 2,
        untrackedCount: 0,
        conflictCount: 0,
        changedFiles: ["backend/index.mjs", "web/index.mjs"],
        isClean: false,
      }),
      fetchFn: async (_url, init) => {
        const body = JSON.parse(init.body);
        capturedPrompt = `${body.messages[0].content}\n---\n${body.messages[1].content}`;
        if (body.stream) {
          const chunks = [
            'data: {"choices":[{"delta":{"content":"{\\"suggestions\\":[\\"流式首条秒出建议\\","}}]}\n\n',
            'data: {"choices":[{"delta":{"content":" \\"第二条补齐建议\\"]}"}}]}\n\n',
            "data: [DONE]\n\n",
          ];
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(chunks[0]));
              setTimeout(() => {
                controller.enqueue(encoder.encode(chunks[1]));
                controller.enqueue(encoder.encode(chunks[2]));
                controller.close();
              }, 70);
            },
          });
          return {
            ok: true,
            headers: { get: () => "text/event-stream" },
            body: stream,
          };
        }
        return {
          ok: true,
          headers: { get: () => "application/json" },
          async json() {
            return {
              choices: [{ message: { content: JSON.stringify({ suggestions: ["定向建议A", "定向建议B"] }) } }],
            };
          },
        };
      },
    });

    // 1. Project-scoped pinned prompts & workspace guidance persist independently of global pins
    await engine.togglePin({ text: "全局指令" });
    await engine.togglePin({ text: "同步 Notion 工程日报", workspaceName: "codexhost-next-prompt" });
    await engine.setWorkspaceGuidance({
      workspaceName: "codexhost-next-prompt",
      guidance: "优先检查兼容性并保持极简中文",
    });
    const prefs = await engine.getPrefs();
    assert.deepEqual(prefs.pinnedPrompts, ["全局指令"]);
    assert.deepEqual(prefs.workspacePins["codexhost-next-prompt"], ["同步 Notion 工程日报"]);
    assert.equal(prefs.workspaceGuidance["codexhost-next-prompt"], "优先检查兼容性并保持极简中文");

    // 2. Streaming SSE exposes partialSuggestions via pollSuggest BEFORE full completion!
    const started = await engine.startSuggest({
      sessionId: "sess-stream",
      seq: 1,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      workspaceContext: { workspaceName: "codexhost-next-prompt", cwd: "/mock/repo" },
      messages: [
        { role: "user", text: "优化流式体验" },
        { role: "assistant", text: "已接入流式读取逻辑。" },
      ],
    });
    assert.equal(started.status, "pending");
    await wait(25);
    const midPoll = engine.pollSuggest({ jobId: started.jobId });
    assert.equal(midPoll.status, "pending");
    assert.deepEqual(midPoll.partialSuggestions, ["流式首条秒出建议"]);
    assert.match(capturedPrompt, /Live git status:.*2 uncommitted change/);
    assert.match(capturedPrompt, /优先检查兼容性并保持极简中文/);

    await wait(110);
    const donePoll = engine.pollSuggest({ jobId: started.jobId });
    assert.equal(donePoll.status, "done");
    assert.deepEqual(donePoll.result.suggestions, ["流式首条秒出建议", "第二条补齐建议"]);

    // 3. Selection excerpt + one-off customSteer enter prompt and do NOT overwrite session cache
    const selRes = await engine.suggest({
      sessionId: "sess-stream",
      seq: 1,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      selectedText: "如果端点返回 422 则回退非流式",
      customSteer: "偏性能与异常处理",
      messages: [{ role: "assistant", text: "完整方案包含流式与 422 自动回退。" }],
    });
    assert.equal(selRes.ok, true);
    assert.equal(selRes.selectionMode, true);
    assert.match(capturedPrompt, /ONE-OFF USER STEERING OVERRIDE:.*偏性能与异常处理/);
    assert.match(capturedPrompt, /User highlighted excerpt/);
    const cachedAfterSel = await engine.getCached({ sessionId: "sess-stream", seq: 1 });
    assert.deepEqual(cachedAfterSel.entry.suggestions, ["流式首条秒出建议", "第二条补齐建议"]);

    // 4. Stats store tracks todayCalls, provider successRate, and per-scene hit rates
    await engine.recordFeedback({ action: "accept", index: 0, text: "跑测试", textLength: 3, scene: "code_change" });
    await engine.recordFeedback({ action: "accept", index: 1, text: "查细节", textLength: 3, scene: "code_change" });
    const stats = await engine.getStats();
    assert.equal(stats.todayCalls >= 2, true);
    assert.equal(stats.providerMetrics["local-http"].successRate, 100);
    assert.equal(stats.sceneMetrics.code_change.accepted, 2);
    assert.equal(stats.sceneMetrics.code_change.firstPickRate, 50);

    engine.dispose();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("v1.5 web UI supports streaming partial pill, batch undo (Alt+Z), custom steer input, project pins, selection follow-up, lazy background trigger, and scene diagnostics", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-v15">
            <div class="assistant-msg" id="assistant-msg">关于多端并发去重，如果端点不支持流式将自动回退整包解析。</div>
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input"></textarea>
                <button type="submit" id="send-btn">发送</button>
              </form>
              <div data-cx-region="composer-dock"></div>
            </div>
          </main>
        </div>
        <div id="diag-host"></div>
      </body>
    </html>
  `);

  try {
    const startCalls = [];
    let pollStep = 0;
    let mockSeq = 30;
    let savedGuidance = "";
    const workspacePins = { "codexhost-next-prompt": ["本项目测试后发版"] };

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: {
                  asOfSeq: mockSeq,
                  values: {
                    title: "v1.5 UI Test",
                    cwd: "/Users/dev/codexhost-next-prompt",
                    gitBranch: "main",
                  },
                },
              },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                hasMore: false,
                records: [
                  {
                    type: "event",
                    event: {
                      seq: mockSeq,
                      type: "assistant/message",
                      data: { message: { content: [{ type: "text", text: "已经修改完代码并加入流式解析。" }] } },
                    },
                  },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: {
        id: "sess-v15",
        title: "v1.5 UI Test",
        cwd: "/Users/dev/codexhost-next-prompt",
        isBlank: false,
        running: false,
      },
      settings: {
        enabled: true,
        displayMode: "switcher",
        placement: "above",
        lazyBackgroundTrigger: true,
      },
      onInvoke: async (method, params) => {
        if (method === "getPrefs") {
          return {
            pinnedPrompts: ["全局继续"],
            workspacePins,
            workspaceGuidance: savedGuidance ? { "codexhost-next-prompt": savedGuidance } : {},
            mutedSessions: [],
          };
        }
        if (method === "setWorkspaceGuidance") {
          savedGuidance = params.guidance;
          return {
            updated: true,
            pinnedPrompts: ["全局继续"],
            workspacePins,
            workspaceGuidance: { "codexhost-next-prompt": savedGuidance },
            mutedSessions: [],
          };
        }
        if (method === "getCached") {
          return {
            hit: true,
            entry: {
              seq: 30,
              provider: "agy",
              scene: "code_change",
              suggestions: ["第一批建议A", "第一批建议B"],
            },
          };
        }
        if (method === "probeProviders") {
          return {
            providers: { agy: { installed: true, binary: "/bin/agy", cooldownMsRemaining: 0 } },
            cacheEntries: 1,
            stats: {
              acceptedCount: 4,
              firstPickRate: 75,
              todayCalls: 9,
              providerMetrics: { agy: { okCount: 8, failCount: 1, avgLatencyMs: 2100, successRate: 89 } },
              sceneMetrics: { code_change: { accepted: 4, firstPickRate: 75 } },
              recentErrors: [],
            },
          };
        }
        if (method === "startSuggest") {
          startCalls.push(params);
          if (params.customSteer) {
            return {
              status: "done",
              result: { ok: true, provider: "agy", scene: "code_change", suggestions: ["定向建议：偏性能1", "定向建议：偏性能2"] },
            };
          }
          if (params.selectedText) {
            return {
              status: "done",
              result: {
                ok: true,
                provider: "agy",
                scene: "code_change",
                selectionMode: true,
                suggestions: ["划词追问建议1", "划词追问建议2"],
              },
            };
          }
          pollStep = 0;
          return { status: "pending", jobId: "job-stream-ui", activeProvider: "local-http" };
        }
        if (method === "pollSuggest") {
          pollStep += 1;
          if (pollStep === 1) {
            return { status: "pending", jobId: "job-stream-ui", activeProvider: "local-http", partialSuggestions: ["流式先出第1条"] };
          }
          return {
            status: "done",
            result: { ok: true, provider: "local-http", scene: "code_change", suggestions: ["流式先出第1条", "流式补齐第2条"] },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(60);

    // 1. Project-scoped pins drawer shows Project section & saves project guidance
    document.querySelector(".cx-np-action--pin").click();
    const pinsMenu = document.querySelector(".cx-np-menu--pins");
    assert.ok(pinsMenu.textContent.includes("当前项目 · codexhost-next-prompt"));
    assert.ok(pinsMenu.textContent.includes("本项目测试后发版"));
    const guideInput = pinsMenu.querySelector(".cx-np-project-guidance-input");
    guideInput.value = "偏极简中文";
    pinsMenu.querySelector(".cx-np-project-guidance").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await wait(30);
    assert.equal(savedGuidance, "偏极简中文");

    // 2. One-off custom steer inside ↻ focus menu generates a new batch, and ↶ (Alt+Z) restores previous batch!
    document.querySelector(".cx-np-action--refresh").dispatchEvent(
      new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    const steerInput = document.querySelector(".cx-np-menu--focus .cx-np-steer-input");
    steerInput.value = "偏性能";
    document.querySelector(".cx-np-steer-form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await wait(60);
    assert.equal(startCalls[0].customSteer, "偏性能");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "定向建议：偏性能1");
    assert.ok(document.querySelector(".cx-np-action--prev-batch"), "Undo batch button should appear after refresh");

    document.querySelector(".cx-np-action--prev-batch").click();
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "第一批建议A");

    // 3. Streaming partial pill renders immediately on poll #1 with refining badge, then upgrades on poll #2!
    document.querySelector(".cx-np-action--refresh").click();
    await wait(440);
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "流式先出第1条");
    assert.ok(document.querySelector(".cx-np-refining"), "Refining badge stays visible while remaining pills stream");
    await wait(440);
    assert.equal(document.querySelector(".cx-np-refining"), null, "Refining clears once full stream finishes");
    assert.equal(document.querySelector(".cx-np-switch-count").textContent, "1/2");

    // 4. Selection-aware follow-up: selecting assistant text shows floating ✨ 追问 FAB and triggers selectedText!
    const msgNode = document.getElementById("assistant-msg").firstChild;
    const range = document.createRange();
    range.setStart(msgNode, 0);
    range.setEnd(msgNode, 18);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await wait(120);
    const fab = document.querySelector(".cx-np-selection-fab");
    assert.ok(fab, "Highlighting assistant text should show selection follow-up FAB");
    fab.click();
    await wait(60);
    assert.ok(startCalls.some((c) => c.selectedText && c.selectedText.includes("多端并发去重")));
    assert.ok(document.querySelector(".cx-np-selection-tag"), "Selection follow-up bar should show 划词 tag");

    // 5. Lazy background trigger defers auto-generation while tab is hidden, then triggers on return to visible!
    const callsBeforeLazy = startCalls.length;
    mockSeq = 31;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    harness.emitSession({ id: "sess-v15", title: "v1.5 UI Test", cwd: "/Users/dev/codexhost-next-prompt", isBlank: false, running: true });
    harness.emitSession({ id: "sess-v15", title: "v1.5 UI Test", cwd: "/Users/dev/codexhost-next-prompt", isBlank: false, running: false });
    await wait(240);
    assert.equal(startCalls.length, callsBeforeLazy, "Hidden tab must defer CLI trigger when lazyBackgroundTrigger=true");

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(260);
    assert.equal(startCalls.length, callsBeforeLazy + 1, "Returning to foreground triggers deferred generation");

    // 6. Diagnostics dashboard shows today's calls, engine success rate, and per-scene hit rate chips!
    const diagHost = document.getElementById("diag-host");
    const disposeDiag = harness.settingsPages[0].render(diagHost, new AbortController().signal);
    await wait(40);
    assert.ok(diagHost.textContent.includes("今日调用：9 次"));
    assert.ok(diagHost.textContent.includes("成功率 89%"));
    assert.ok(diagHost.textContent.includes("代码修改 4 · Top1 75%"));

    disposeDiag();
    cleanup();
  } finally {
    env.restore();
  }
});

test("regression: auth error detection avoids false-positive login cooldowns and gitStatus updates scene before learned profile", async () => {
  assert.equal(isAuthErrorText("Not logged in · Please run /login"), true);
  assert.equal(isAuthErrorText("Please run agy login first"), true);
  assert.equal(isAuthErrorText("HTTP 401 Unauthorized"), true);
  assert.equal(isAuthErrorText("Missing API key in environment"), true);
  assert.equal(isAuthErrorText("SyntaxError while parsing src/auth/login.ts output"), false);
  assert.equal(isAuthErrorText("CLI failed to format suggestion about login flow"), false);

  const dir = mkdtempSync(join(tmpdir(), "cx-np-reg-"));
  try {
    // 1. Non-auth CLI error mentioning "login.ts" must NOT trigger no_credential cooldown
    const engineCooldown = createSuggestionEngine({
      dataDir: dir,
      findBinaryFn: async (name) => (name === "codex" ? "/usr/local/bin/codex" : null),
      spawnFn: () =>
        createMockChild({
          code: 1,
          stderr: "Unexpected JSON error while summarizing src/auth/login.ts",
        }),
    });
    const failRes = await engineCooldown.suggest({
      provider: "follow",
      harnessId: "codex",
      fallbackToHeuristics: false,
      messages: [
        { role: "user", text: "Fix login.ts" },
        { role: "assistant", text: "Updated src/auth/login.ts." },
      ],
    });
    assert.equal(failRes.ok, false);
    assert.notEqual(failRes.reason, "no_credential");
    const probed = await engineCooldown.probeProviders({});
    assert.equal(probed.providers.codex.cooldownMsRemaining, 0, "Non-auth error mentioning login.ts must not cool down provider");
    engineCooldown.dispose();

    // 2. Dirty git workspace upgrades general_qa -> code_change BEFORE getLearnedProfile so verify intent is included
    let capturedPrompt = "";
    const engineGitScene = createSuggestionEngine({
      dataDir: dir,
      findBinaryFn: async (name) => (name === "claude" ? "/usr/local/bin/claude" : null),
      probeGitFn: async () => ({
        branch: "main",
        ahead: 0,
        behind: 0,
        dirtyCount: 2,
        untrackedCount: 0,
        conflictCount: 0,
        changedFiles: ["src/app.ts"],
        isClean: false,
      }),
      spawnFn: (_bin, args) => {
        const sysIdx = args.indexOf("--system-prompt");
        if (sysIdx >= 0) capturedPrompt = args[sysIdx + 1] || "";
        return createMockChild({
          stdout: JSON.stringify({
            is_error: false,
            structured_output: { suggestions: ["跑一下测试验证 src/app.ts"] },
          }),
        });
      },
    });

    for (let i = 0; i < 4; i++) {
      await engineGitScene.recordFeedback({
        action: "accept",
        index: 0,
        text: "跑一下单元测试验证改动",
        textLength: 11,
        workspaceName: "demo-repo",
        scene: "code_change",
        provider: "claude",
      });
    }

    const res = await engineGitScene.suggest({
      provider: "claude",
      workspaceContext: { workspaceName: "demo-repo", cwd: "/tmp/demo-repo" },
      messages: [
        { role: "user", text: "这个逻辑是什么意思？" },
        { role: "assistant", text: "这里主要是做参数归一化和缓存。" },
      ],
    });
    assert.equal(res.ok, true);
    assert.equal(res.scene, "code_change");
    assert.match(capturedPrompt, /Frequently preferred follow-up intents: verify/, "Learned verify intent should be kept once gitStatus upgrades scene to code_change");
    engineGitScene.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("regression: web UI preserves selectedText on refresh/Alt+R/focus and restores streamed partialSuggestions after session switch", async () => {
  const env = setupDom(`
    <div data-cx-region="app">
      <div data-cx-region="conversation" data-conversation-session="sess-sel">
        <div id="assistant-msg">这里实现了流式首条秒出和工作区状态探测逻辑</div>
        <div data-composer-seat>
          <form><textarea id="composer"></textarea></form>
          <div data-cx-region="composer-dock"></div>
        </div>
      </div>
    </div>
  `);

  try {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).includes("session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: 50, values: { title: "Reg Test", cwd: "/repo" } } },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                records: [
                  { type: "event", event: { seq: 49, type: "user/message", data: { text: "看一下流式逻辑" } } },
                  { type: "event", event: { seq: 50, type: "assistant/message", data: { text: "这里实现了流式首条秒出和工作区状态探测逻辑" } } },
                ],
              },
            },
          };
        },
      };
    };

    const startCalls = [];
    let releaseStream = false;
    const harness = createFakeApi({
      initialSession: { id: "sess-sel", title: "Reg Test", cwd: "/repo", isBlank: false, running: false },
      settings: { enabled: true, displayMode: "switcher", provider: "local-http", progressivePreview: true },
      onInvoke(method, params) {
        if (method === "getPrefs") return { pinnedPrompts: [], workspacePins: {}, workspaceGuidance: {}, mutedSessions: [] };
        if (method === "getCached") return { hit: false, entry: null };
        if (method === "startSuggest") {
          startCalls.push(params);
          if (params.selectedText) {
            return {
              status: "done",
              result: {
                ok: true,
                provider: "agy",
                scene: "code_change",
                selectionMode: true,
                suggestions: [`围绕选区生成#${startCalls.length}`],
              },
            };
          }
          releaseStream = false;
          return { status: "pending", jobId: "job-keep-partial", activeProvider: "local-http", scene: "code_change" };
        }
        if (method === "pollSuggest") {
          if (!releaseStream) {
            return {
              status: "pending",
              jobId: "job-keep-partial",
              activeProvider: "local-http",
              partialSuggestions: ["流式已吐出的第1条"],
            };
          }
          return {
            status: "done",
            result: {
              ok: true,
              provider: "local-http",
              scene: "code_change",
              suggestions: ["流式已吐出的第1条", "流式完成的第2条"],
            },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(50);

    // 1. Trigger selection follow-up, then click ↻ refresh and press Alt+R -> selectedText must stay preserved!
    const msgNode = document.getElementById("assistant-msg").firstChild;
    const range = document.createRange();
    range.setStart(msgNode, 0);
    range.setEnd(msgNode, 14);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    await wait(110);
    document.querySelector(".cx-np-selection-fab").click();
    await wait(50);
    assert.equal(startCalls.length, 1);
    const originalExcerpt = startCalls[0].selectedText;
    assert.ok(originalExcerpt.includes("流式首条秒出"));

    document.querySelector(".cx-np-action--refresh").click();
    await wait(50);
    assert.equal(startCalls.length, 2);
    assert.equal(startCalls[1].selectedText, originalExcerpt, "Clicking ↻ in selection mode must preserve selectedText");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "r", code: "KeyR", altKey: true, bubbles: true, cancelable: true }));
    await wait(50);
    assert.equal(startCalls.length, 3);
    assert.equal(startCalls[2].selectedText, originalExcerpt, "Pressing Alt+R in selection mode must preserve selectedText");

    // 2. Dismiss selection bar, start a normal streaming generation, switch away & switch back -> partialSuggestions must restore immediately!
    document.querySelector(".cx-np-action--dismiss").click();
    sel.removeAllRanges();
    await wait(30);
    document.querySelector(".cx-np-dock-trigger").click();
    await wait(440);
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label").textContent, "流式已吐出的第1条");
    assert.ok(document.querySelector(".cx-np-refining"));

    harness.emitSession({ id: "sess-other", title: "Other", cwd: "/repo", isBlank: false, running: false });
    await wait(40);
    harness.emitSession({ id: "sess-sel", title: "Reg Test", cwd: "/repo", isBlank: false, running: false });
    await wait(40);
    assert.equal(
      document.querySelector(".cx-np-pill .cx-np-label")?.textContent,
      "流式已吐出的第1条",
      "Switching back during active SSE stream must restore partialSuggestions instead of skeleton",
    );
    assert.ok(document.querySelector(".cx-np-refining"));

    releaseStream = true;
    await wait(440);
    assert.equal(document.querySelector(".cx-np-refining"), null);
    assert.equal(document.querySelector(".cx-np-switch-count")?.textContent, "1/2");

    cleanup();
  } finally {
    env.restore();
  }
});

test("resilience: extractSuggestionsFromText parses raw arrays, truncated JSON, and plain lists without accepting error logs", () => {
  assert.deepEqual(extractSuggestionsFromText('["跑一下单测", "提交代码"]', 3), [
    "跑一下单测",
    "提交代码",
  ]);
  assert.deepEqual(
    extractSuggestionsFromText('{"suggestions": ["先修复超时预算", "补上轮询重试", "还没写完', 3),
    ["先修复超时预算", "补上轮询重试"],
  );
  assert.deepEqual(
    extractSuggestionsFromText("1. 跑一下单元测试验证改动\n2. 检查边界情况和异常处理\n3. 确认没问题再提交", 3),
    ["跑一下单元测试验证改动", "检查边界情况和异常处理", "确认没问题再提交"],
  );
  assert.deepEqual(
    extractSuggestionsFromText('{"type":"text","text":"not a suggestion envelope"}', 3),
    [],
  );
  assert.deepEqual(
    extractSuggestionsFromText("Error: SyntaxError in login.ts\n- at parse (index.mjs:10)\n- --help show usage", 3),
    [],
  );
  assert.deepEqual(
    extractSuggestionsFromText("Not logged in:\n1. Please run agy login\n2. Retry after authentication", 3),
    [],
  );
});

test("resilience: backend total timeout budget prevents multi-provider timeout stacking and falls back cleanly", async () => {
  let fakeNow = 100_000;
  const calledProviders = [];
  const engine = createSuggestionEngine({
    nowFn: () => fakeNow,
    findBinaryFn: async (name) => (name === "agy" || name === "claude" ? `/usr/local/bin/${name}` : null),
    spawnFn: (bin) => {
      calledProviders.push(bin);
      // Simulate first provider burning 32s before failing/timing out
      fakeNow += 32_000;
      return createMockChild({ code: 1, stderr: "timed out" });
    },
  });

  const res = await engine.suggest({
    provider: "follow",
    harnessId: "agy",
    timeoutSec: 30,
    fallbackToHeuristics: true,
    messages: [
      { role: "user", text: "修复超时问题" },
      { role: "assistant", text: "已经更新了 backend/index.mjs 中的超时逻辑。" },
    ],
  });

  assert.equal(calledProviders.length, 1, "Should not start a 2nd CLI when <5s remains in total timeout budget");
  assert.equal(res.ok, true);
  assert.equal(res.fallback, true);
  assert.equal(res.provider, "local-fallback");
  engine.dispose();
});

test("resilience: web pollSuggest tolerates transient IPC errors and degrades to local fallback on permanent poll failure", async () => {
  const env = setupDom(`
    <div data-cx-region="app">
      <div data-cx-region="conversation" data-conversation-session="sess-res">
        <div data-composer-seat>
          <form><textarea id="composer"></textarea></form>
          <div data-cx-region="composer-dock"></div>
        </div>
      </div>
    </div>
  `);

  try {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).includes("session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: 12, values: { title: "Resilience", cwd: "/repo" } } },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                records: [
                  { type: "event", event: { seq: 11, type: "user/message", data: { text: "修一下轮询报错" } } },
                  { type: "event", event: { seq: 12, type: "assistant/message", data: { text: "已修改 web/index.mjs。" } } },
                ],
              },
            },
          };
        },
      };
    };

    let pollAttempt = 0;
    let mode = "transient"; // "transient" | "permanent"
    const harness = createFakeApi({
      initialSession: { id: "sess-res", title: "Resilience", cwd: "/repo", isBlank: false, running: false },
      settings: { enabled: true, displayMode: "switcher", fallbackToHeuristics: true, progressivePreview: false },
      onInvoke(method) {
        if (method === "getPrefs") return { pinnedPrompts: [], workspacePins: {}, workspaceGuidance: {}, mutedSessions: [] };
        if (method === "getCached") return { hit: false, entry: null };
        if (method === "startSuggest") {
          pollAttempt = 0;
          return {
            status: "pending",
            jobId: `job-${mode}`,
            activeProvider: "agy",
            heuristicPreview: ["本地兜底建议：跑一下单测"],
          };
        }
        if (method === "pollSuggest") {
          pollAttempt += 1;
          if (mode === "transient") {
            if (pollAttempt <= 2) throw new Error("transient IPC glitch");
            return {
              status: "done",
              result: { ok: true, provider: "agy", scene: "code_change", suggestions: ["抖动恢复后的AI建议"] },
            };
          }
          throw new Error("backend disconnected");
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(50);

    // 1. Two transient poll errors recover cleanly on poll #3
    document.querySelector(".cx-np-dock-trigger").click();
    await wait(1250);
    assert.equal(document.querySelector(".cx-np-error"), null, "Transient poll failures must not show error");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label")?.textContent, "抖动恢复后的AI建议");

    // 2. Permanent poll failure (3 consecutive errors) gracefully degrades to local-fallback when fallbackToHeuristics=true
    mode = "permanent";
    document.querySelector(".cx-np-action--refresh").click();
    await wait(1250);
    assert.equal(document.querySelector(".cx-np-error"), null, "Should degrade to local fallback instead of red error");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label")?.textContent, "本地兜底建议：跑一下单测");
    assert.equal(document.querySelector(".cx-np-root")?.dataset.fallback, "true");

    cleanup();
  } finally {
    env.restore();
  }
});

test("anti-repetition backend: turn fingerprint survives 2^40 seq resets, scene detection scopes to latest turn, preview gates generic boilerplate, and fuzzy dedup blocks near-repeats", async () => {
  // 1. Web and backend compute identical content fingerprints
  const turn1Msgs = [
    { role: "user", text: "把 #3058 分支删了并同步最新 main" },
    { role: "assistant", text: "已经清理和同步完成，本地与 fork 都只剩干净的 main 分支。" },
  ];
  const turn2Msgs = [
    { role: "user", text: "帮我检查一下 /assets 路由配置" },
    { role: "assistant", text: "已检查 Nginx 配置，/assets 与 /ecom 页面均没有前端控制台报错，0 失败。" },
  ];
  const fp1 = computeTurnFingerprint(turn1Msgs);
  const fp2 = computeTurnFingerprint(turn2Msgs);
  assert.ok(fp1 && fp2 && fp1 !== fp2);
  assert.equal(webComputeTurnFingerprint(turn1Msgs), fp1, "Web and backend fingerprints must match identically");

  // 2. Turn-scoped scene detection: old turn's tool_error & negated error words must NOT force error_debug
  const multiTurnWithOldError = [
    { role: "user", text: "跑一下测试", turn: 1 },
    { role: "tool_error", text: "run_command: AssertionError in old turn", turn: 1 },
    { role: "assistant", text: "报错了，我来修复。", turn: 1 },
    { role: "user", text: "修一下并同步 main", turn: 2 },
    { role: "tool", text: "run_command (git push)", turn: 2 },
    { role: "assistant", text: "没有报错，0 失败，已经清理和同步完成。", turn: 2 },
  ];
  const hlClean = extractActivityHighlights(multiTurnWithOldError);
  assert.deepEqual(hlClean.toolErrors, [], "Earlier turn tool_error must not leak into latest turn highlights");
  assert.deepEqual(hlClean.unresolvedToolErrors, []);
  assert.notEqual(detectConversationScene(multiTurnWithOldError), "error_debug");

  // Negated/discussion Q&A mentions ("代码审查", "没有报错", "异常处理") must NOT misclassify as error_debug
  assert.notEqual(
    detectConversationScene([
      { role: "user", text: "怎么把 AI 代码审查接入 PR 流程，并做好异常处理和排查思路？" },
      { role: "assistant", text: "可以在 GitHub Actions 里接入审查工作流，注意避免误报和做好异常处理，确认没有报错后再合入。" },
    ]),
    "error_debug",
  );
  assert.equal(
    detectConversationScene([
      { role: "user", text: "AI 代码审查怎么避免误报和漏掉异常场景？" },
      { role: "assistant", text: "可以通过限定规则集并确认没有报错后再合入，同时重点关注权限与输入校验。" },
    ]),
    "general_qa",
  );

  // Active unresolved failure in latest turn MUST still detect error_debug
  assert.equal(
    detectConversationScene([
      { role: "user", text: "启动开发服务器" },
      { role: "tool_error", text: "run_command: EADDRINUSE port 3000" },
      { role: "assistant", text: "启动失败，触发了 EADDRINUSE 异常，3000 端口已被占用。" },
    ]),
    "error_debug",
  );

  // 3. Progressive preview gating: generic completed turns return NO instant boilerplate preview,
  //    while explicit choices / offers / unresolved errors DO return grounded preview.
  assert.equal(isGroundedPreviewContext({ messages: turn1Msgs }), false);
  assert.equal(
    isGroundedPreviewContext({
      messages: [
        {
          role: "assistant",
          text: "这里有两种实现方案，你选哪一个？\n方案一：使用内容指纹做缓存键\n方案二：每次重拉全量历史",
        },
      ],
    }),
    true,
  );
  assert.equal(isGroundedPreviewContext({ messages: turn1Msgs, draftText: "帮我优化" }), true);

  // 4. Disk cache matches by turnFingerprint even when CodexHost resets seq lower (2^40 origin),
  //    and invalidates when content changes despite smaller seq.
  const dir = mkdtempSync(join(tmpdir(), "cx-np-fp-"));
  try {
    let callCount = 0;
    const engine = createSuggestionEngine({
      dataDir: dir,
      findBinaryFn: async () => null,
      fetchFn: async () => {
        callCount += 1;
        return {
          ok: true,
          headers: { get: () => "application/json" },
          async json() {
            return {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      suggestions:
                        callCount === 1
                          ? ["基于第一轮的新建议A", "基于第一轮的新建议B"]
                          : ["再查一下戒指组最新进度，看下跑完几款了", "检查第二轮路由缓存策略"],
                    }),
                  },
                },
              ],
            };
          },
        };
      },
    });

    // Save Turn 1 at high seq (e.g. before restart)
    const r1 = await engine.suggest({
      sessionId: "sess-fp",
      seq: 1099511629500,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      messages: turn1Msgs,
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.turnFingerprint, fp1);
    assert.equal(callCount, 1);

    // Same Turn 1 after CodexHost reload with reset lower seq -> cache HIT via turnFingerprint!
    const r1Reloaded = await engine.suggest({
      sessionId: "sess-fp",
      seq: 1099511627810,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      messages: turn1Msgs,
    });
    assert.equal(r1Reloaded.cached, true);
    assert.equal(callCount, 1);

    // New Turn 2 with LOWER seq than Turn 1's original seq -> cache MISS, generates fresh & fuzzy-filters near-duplicate!
    const r2 = await engine.suggest({
      sessionId: "sess-fp",
      seq: 1099511627850,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      excludeSuggestions: ["查一下戒指组最新进度，看下跑完几款了"],
      messages: turn2Msgs,
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.cached, undefined);
    assert.equal(callCount, 2);
    assert.deepEqual(
      r2.suggestions,
      ["检查第二轮路由缓存策略"],
      "Near-duplicate phrasing of an excluded suggestion must be filtered out",
    );

    // startSuggest returns empty heuristicPreview on generic completed turn, but keeps fallbackSuggestions ready
    const startedGeneric = await engine.startSuggest({
      sessionId: "sess-generic-preview",
      seq: 5,
      provider: "local-http",
      localEndpointUrl: "http://127.0.0.1:11434/v1/chat/completions",
      includePreview: true,
      fallbackToHeuristics: true,
      messages: turn1Msgs,
    });
    assert.equal(startedGeneric.status, "pending");
    assert.deepEqual(startedGeneric.heuristicPreview, [], "Generic turn must not flash boilerplate preview at 1.2s");
    assert.ok(startedGeneric.fallbackSuggestions.length > 0, "Fallback suggestions must remain ready for real timeout recovery");

    engine.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("anti-repetition web: watchTree object-map, observeMessages dedup, seq-reset disk invalidation, lagging abort, UI-card filter, and narration cleanup", async () => {
  // 1. extractTreeRunningStates parses real CodexHost Record<threadId, { status, updatedAtMs }> snapshots
  const parsedTree = extractTreeRunningStates({
    revision: 7,
    parents: {},
    nodes: {
      "thread-running": { harnessId: "antigravity", status: "running", archived: false, updatedAtMs: 1000 },
      "thread-idle": { harnessId: "codex", status: "idle", archived: false, updatedAtMs: 2000 },
    },
    truncated: false,
  });
  assert.deepEqual(parsedTree, [
    { id: "thread-running", running: true, updatedAtMs: 1000 },
    { id: "thread-idle", running: false, updatedAtMs: 2000 },
  ]);

  // 2. normalizeHistoryRecord ignores CodexHost synthetic UI-card user messages & selectLayeredMessages drops mid-turn progress narrations
  assert.equal(
    normalizeHistoryRecord({
      type: "event",
      event: {
        seq: 10,
        type: "user/message",
        data: {
          role: "user",
          source: { kind: "codexhost-ui-card", cardId: "card-1" },
          content: [{ type: "text", text: '{"cardId":"card-1"}' }],
        },
      },
    }),
    null,
  );
  const layered = selectLayeredMessages(
    [
      { role: "user", text: "删分支并同步 main" },
      { role: "assistant", text: "正在拉取最新 origin/main 并删除分支，稍候片刻。" },
      { role: "tool", text: "run_command (git pull)" },
      { role: "assistant", text: "已经清理和同步完成，本地与 fork 都只剩干净的 main。" },
    ],
    4,
  );
  assert.equal(
    layered.some((m) => m.text.includes("稍候片刻")),
    false,
    "Short mid-turn progress narration before final assistant answer should be collapsed",
  );
  assert.equal(layered[layered.length - 1].text.includes("已经清理和同步完成"), true);

  // 3 & 4. Full DOM + web lifecycle:
  //    (a) fetchSessionContext uses fallbackCwd, resolves tool_error names via callId, and detects turn/end aborted
  //    (b) Disk cache with higher seq from before restart invalidates when live seq resets lower with new content
  //    (c) Dismissed suggestions are NOT resurrected by observeMessages remounts (no .seq field)
  //    (d) Real CodexHost watchTree object-map invalidates cached background thread and regenerates on switch-back
  //    (e) In-memory cache verifies freshness on switch-back even without watchTree
  const env = setupDom(`
    <div data-cx-region="app">
      <div data-cx-region="conversation" data-conversation-session="sess-reset">
        <div data-composer-seat>
          <form><textarea id="composer"></textarea></form>
          <div data-cx-region="composer-dock"></div>
        </div>
      </div>
    </div>
  `);

  try {
    // (a) fetchSessionContext uses fallbackCwd, resolves tool_error names via callId, and detects turn/end aborted
    const ctxRes = await fetchSessionContext("sess-ctx-test", {
      fallbackCwd: "/Users/dev/codexhost-bug",
      fetcher: async (url, init) => {
        const body = JSON.parse(init.body);
        if (String(url).includes("session/projections")) {
          return {
            ok: true,
            async json() {
              return {
                type: "server-response",
                rpcId: body.rpcId,
                result: {
                  ok: true,
                  value: {
                    asOfSeq: 1099511627805,
                    values: { title: "Ctx Test", worktreeInfo: { branch: "main" } },
                  },
                },
              };
            },
          };
        }
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: {
                  records: [
                    { type: "event", event: { seq: 1099511627801, type: "user/message", data: { turn: 3, content: [{ type: "text", text: "跑个命令" }] } } },
                    { type: "event", event: { seq: 1099511627802, type: "tool/call", data: { turn: 3, callId: "call-1", name: "run_command", arguments: '{"cmd":"npm test"}' } } },
                    { type: "event", event: { seq: 1099511627803, type: "tool/result", data: { turn: 3, message: { isError: true, toolCallId: "call-1", source: { kind: "tool", callId: "call-1" }, content: [{ type: "text", text: "failed" }] } } } },
                    { type: "event", event: { seq: 1099511627804, type: "assistant/message", data: { turn: 3, message: { content: [{ type: "text", text: "中断前输出一半" }] } } } },
                    { type: "event", event: { seq: 1099511627805, type: "turn/end", data: { turn: 3, reason: { kind: "aborted" } } } },
                  ],
                },
              },
            };
          },
        };
      },
    });
    assert.equal(ctxRes.workspaceContext.workspaceName, "codexhost-bug");
    assert.equal(ctxRes.workspaceContext.cwd, "/Users/dev/codexhost-bug");
    assert.equal(ctxRes.workspaceContext.gitBranch, "main");
    assert.equal(ctxRes.lastAssistantInterrupted, true);
    assert.ok(ctxRes.messages.some((m) => m.role === "tool_error" && m.text.startsWith("run_command:")));

    const startCalls = [];
    const sessionPages = {
      "sess-reset": { seq: 1099511627820, text: "重启后最新的第 58 轮回复内容。" },
      "sess-bg-map": { seq: 1099511627900, text: "后台线程初始回复。" },
    };

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      const sid = body.payload?.args?.sessionId || body.payload?.args?.address?.sessionId || "sess-reset";
      const pageState = sessionPages[sid] || { seq: 10, text: "默认回复。" };
      if (String(url).includes("session/projections")) {
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { asOfSeq: pageState.seq, values: { title: sid } } },
            };
          },
        };
      }
      return {
        ok: true,
        async json() {
          return {
            type: "server-response",
            rpcId: body.rpcId,
            result: {
              ok: true,
              value: {
                records: [
                  { type: "event", event: { seq: pageState.seq - 1, type: "user/message", data: { text: `提问 ${sid}` } } },
                  { type: "event", event: { seq: pageState.seq, type: "assistant/message", data: { text: pageState.text } } },
                ],
              },
            },
          };
        },
      };
    };

    const harness = createFakeApi({
      initialSession: { id: "sess-reset", title: "Reset", cwd: "/Users/dev/demo-repo", isBlank: false, running: false },
      settings: { enabled: true, displayMode: "switcher", triggerScope: "turn-and-updated" },
      onInvoke(method, params) {
        if (method === "getPrefs") return { pinnedPrompts: [], workspacePins: {}, workspaceGuidance: {}, mutedSessions: [] };
        if (method === "getCached") {
          if (params.sessionId === "sess-reset") {
            // Simulate stale pre-restart cache with HIGHER seq than post-restart live seq!
            return {
              hit: true,
              entry: {
                seq: 1099511629999,
                turnFingerprint: "oldstale00000001",
                provider: "agy",
                suggestions: ["重启前过期的旧建议"],
              },
            };
          }
          return { hit: false, entry: null };
        }
        if (method === "startSuggest") {
          startCalls.push(params);
          return {
            status: "done",
            result: {
              ok: true,
              provider: "agy",
              scene: "code_change",
              turnFingerprint: params.turnFingerprint,
              suggestions: [`新建议@${params.sessionId}#${startCalls.length}`],
            },
          };
        }
        return {};
      },
    });

    const cleanup = activate(harness.api);
    await wait(320);

    // (b) Stale disk cache with higher seq invalidated via fingerprint/seq-mismatch -> generated fresh!
    assert.equal(startCalls.length, 1);
    assert.equal(startCalls[0].workspaceContext?.workspaceName, "demo-repo", "Must pass fallback cwd from active session");
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label")?.textContent, "新建议@sess-reset#1");

    // (c) Dismiss current bar, then simulate observeMessages remounting the same turn without .seq -> must NOT resurrect!
    document.querySelector(".cx-np-action--dismiss").click();
    assert.equal(document.querySelector(".cx-np-root"), null);
    await wait(1050);
    harness.emitMessage({ sessionId: "sess-reset", role: "assistant", nodeKey: "node-1", turn: 1, isStreaming: false });
    await wait(300);
    assert.equal(document.querySelector(".cx-np-root"), null, "Dismissed suggestions must NOT be resurrected by observeMessages");

    // (d) Background thread finishes via real CodexHost object-map watchTree -> switching to it generates fresh!
    harness.emitTree({
      revision: 1,
      parents: {},
      nodes: { "sess-bg-map": { harnessId: "antigravity", status: "running", archived: false, updatedAtMs: 100 } },
      truncated: false,
    });
    sessionPages["sess-bg-map"] = { seq: 1099511627910, text: "后台线程刚完成的新一轮回复。" };
    harness.emitTree({
      revision: 2,
      parents: {},
      nodes: { "sess-bg-map": { harnessId: "antigravity", status: "idle", archived: false, updatedAtMs: 200 } },
      truncated: false,
    });
    harness.emitSession({ id: "sess-bg-map", title: "BG Map", cwd: "/Users/dev/demo-repo", isBlank: false, running: false });
    await wait(320);
    assert.equal(document.querySelector(".cx-np-pill .cx-np-label")?.textContent, "新建议@sess-bg-map#2");

    // (e) Even without watchTree firing, switching away and back when live turn content changed invalidates in-memory cache!
    harness.emitSession({ id: "sess-other-idle", title: "Other", cwd: "/Users/dev/demo-repo", isBlank: false, running: false });
    await wait(30);
    sessionPages["sess-bg-map"] = { seq: 1099511627905, text: "后台悄然完成且 seq 重置变小的全新回复。" };
    harness.emitSession({ id: "sess-bg-map", title: "BG Map", cwd: "/Users/dev/demo-repo", isBlank: false, running: false });
    await wait(320);
    assert.equal(
      document.querySelector(".cx-np-pill .cx-np-label")?.textContent,
      "新建议@sess-bg-map#3",
      "Switch-back freshness check must detect new content even when seq reset lower and watchTree did not emit",
    );

    // (f) Lagging projection on turn completion: if session/page still returns previous turn after all retries,
    //     abort cleanly instead of falling through and repeating previous turn's suggestions!
    const callsBeforeLag = startCalls.length;
    harness.emitSession({ id: "sess-bg-map", title: "BG Map", cwd: "/Users/dev/demo-repo", isBlank: false, running: true });
    // Session finishes, but sessionPages["sess-bg-map"] intentionally stays on the exact old turn!
    harness.emitSession({ id: "sess-bg-map", title: "BG Map", cwd: "/Users/dev/demo-repo", isBlank: false, running: false });
    await wait(3100);
    assert.equal(startCalls.length, callsBeforeLag, "Exhausted lagging projection retries must abort instead of re-suggesting previous turn");
    assert.equal(document.querySelector(".cx-np-root"), null, "Must not re-render stale previous turn suggestions when projection lags");

    cleanup();
  } finally {
    env.restore();
  }
});
