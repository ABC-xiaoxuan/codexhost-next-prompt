import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

import {
  buildSuggestionPrompts,
  createSuggestionEngine,
  extractSuggestionsFromText,
  mapHarnessToProvider,
  normalizeSuggestionList,
  parseClaudeJsonEnvelope,
  parseOpenCodeOutput,
  resolveProviderOrder,
  sanitizeMessages,
} from "../backend/index.mjs";
import {
  activate,
  fillComposerInput,
  findComposerInput,
  isComposerEmpty,
  normalizeHistoryRecord,
  normalizeSettings,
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
    emitSession(next) {
      activeSession = next;
      for (const fn of sessionListeners) fn(next);
    },
    emitStorage(next) {
      storedSettings = { ...storedSettings, ...next };
      for (const fn of storageListeners) fn(storedSettings);
    },
    abort() {
      abortController.abort();
    },
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("manifest.json is valid manifestVersion 2 with bilingual metadata and v0.2 settings", () => {
  const manifest = JSON.parse(readFileSync(join(rootDir, "manifest.json"), "utf8"));
  assert.equal(manifest.manifestVersion, 2);
  assert.equal(manifest.id, "next-prompt");
  assert.equal(manifest.version, "0.2.0");
  assert.equal(typeof manifest.name.en, "string");
  assert.equal(typeof manifest.name["zh-CN"], "string");
  assert.equal(manifest.web.entry, "web/index.mjs");
  assert.equal(manifest.backend.entry, "backend/index.mjs");
  assert.ok(Array.isArray(manifest.settingsSchema));
  const keys = new Set(manifest.settingsSchema.map((item) => item.key));
  for (const key of [
    "enabled",
    "provider",
    "suggestionCount",
    "placement",
    "clickAction",
    "tabAcceptFirst",
    "showManualTrigger",
    "modelOverride",
    "contextMessages",
    "timeoutSec",
  ]) {
    assert.ok(keys.has(key), `Missing settingsSchema key: ${key}`);
  }
});

test("provider resolution follows active session harness and supports explicit overrides", () => {
  assert.equal(mapHarnessToProvider("claude-code"), "claude");
  assert.equal(mapHarnessToProvider("Codex CLI"), "codex");
  assert.equal(mapHarnessToProvider("opencode"), "opencode");
  assert.equal(mapHarnessToProvider("unknown-agent"), null);

  assert.deepEqual(resolveProviderOrder("follow", "codex"), ["codex", "claude", "opencode"]);
  assert.deepEqual(resolveProviderOrder("follow", "claude-code"), ["claude", "codex", "opencode"]);
  assert.deepEqual(resolveProviderOrder("follow", "opencode"), ["opencode", "claude", "codex"]);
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

  // Real CodexHost assistant/message nests content under data.message.content and includes reasoning blocks.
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

  const okToolResult = normalizeHistoryRecord({
    type: "event",
    event: {
      seq: 13,
      type: "tool/result",
      data: { message: { isError: false, source: { name: "run_command" }, content: [{ type: "text", text: "ok" }] } },
    },
  });
  assert.equal(okToolResult, null);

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

test("sanitizeMessages preserves latest assistant tail and tool_error context", () => {
  const longTail = `${"A".repeat(1500)}\nFINAL QUESTION: Should I commit now?`;
  const cleaned = sanitizeMessages(
    [
      { role: "user", text: "Fix the bug" },
      { role: "tool", text: "edit_file (src/app.ts)" },
      { role: "tool_error", text: "run_command: test failed" },
      { role: "assistant", text: longTail },
    ],
    8,
  );
  assert.equal(cleaned.length, 4);
  assert.match(cleaned[3].text, /Should I commit now\?/);

  const prompts = buildSuggestionPrompts({
    messages: cleaned,
    count: 2,
    title: "Bugfix",
    locale: "zh-CN",
  });
  assert.match(prompts.systemPrompt, /1 to 2 items/);
  assert.match(prompts.userPrompt, /Tool Error: run_command: test failed/);
});

test("backend engine falls back across providers on no_credential and retries default model on unsupported modelOverride", async () => {
  const calls = [];
  let now = 1_000_000;

  const engine = createSuggestionEngine({
    nowFn: () => now,
    findBinaryFn: async (name) => `/mock/bin/${name}`,
    spawnFn: (binary, args) => {
      calls.push({ binary, args });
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
        const hasBadModel = args.includes("nonexistent-mini-999");
        if (hasBadModel) {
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
  assert.deepEqual(first.suggestions, ["跑一下测试验证", "帮我提交 commit"]);
  // claude (no_credential) -> codex with bad model -> codex fallback without -m
  assert.equal(calls.length, 3);
  assert.ok(calls[1].args.includes("-m"));
  assert.equal(calls[2].args.includes("-m"), false);

  // Subsequent call within cooldown skips claude AND skips bad model immediately.
  now += 10_000;
  const second = await engine.suggest({
    harnessId: "claude-code",
    provider: "follow",
    modelOverride: "nonexistent-mini-999",
    count: 2,
    messages: [
      { role: "user", text: "继续" },
      { role: "assistant", text: "测试全部通过了。" },
    ],
  });
  assert.equal(second.ok, true);
  assert.equal(second.provider, "codex");
  assert.equal(calls.length, 4);
  assert.equal(calls[3].args.includes("-m"), false);

  engine.dispose();
});

test("web extension renders shimmer skeleton while loading, supports Tab accept, click fill, Cmd+Click send, and retries lagging projection", async () => {
  const env = setupDom(`
    <!doctype html>
    <html lang="zh-CN">
      <body>
        <div data-cx-region="app">
          <main data-cx-region="conversation" data-conversation-session="sess-1">
            <div data-composer-seat>
              <form id="composer-form">
                <textarea id="composer-input" placeholder="Message..."></textarea>
                <button type="submit" id="send-btn">发送</button>
              </form>
              <div data-cx-region="composer-dock"><span id="meter"></span></div>
            </div>
          </main>
        </div>
      </body>
    </html>
  `);

  try {
    let sendClicks = 0;
    document.getElementById("send-btn").addEventListener("click", (e) => {
      e.preventDefault();
      sendClicks += 1;
    });

    // Simulate lagging projection on the first poll (still only user message), flushed on second poll.
    let projectionCalls = 0;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith("api/session/projections")) {
        projectionCalls += 1;
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: {
                ok: true,
                value: {
                  asOfSeq: projectionCalls === 1 ? 40 : 42,
                  values: {
                    title: "Next Prompt Plugin",
                    harnessIdentity: { id: "codex", name: "Codex" },
                  },
                },
              },
            };
          },
        };
      }
      if (String(url).endsWith("api/session/page")) {
        const records =
          projectionCalls === 1
            ? [
                {
                  type: "event",
                  event: { seq: 40, type: "user/message", data: { content: [{ type: "text", text: "实现插件" }] } },
                },
              ]
            : [
                {
                  type: "event",
                  event: { seq: 40, type: "user/message", data: { content: [{ type: "text", text: "实现插件" }] } },
                },
                {
                  type: "event",
                  event: {
                    seq: 42,
                    type: "assistant/message",
                    data: {
                      message: {
                        content: [{ type: "text", text: "已经写完了前后端代码。" }],
                      },
                    },
                  },
                },
              ];
        return {
          ok: true,
          async json() {
            return {
              type: "server-response",
              rpcId: body.rpcId,
              result: { ok: true, value: { records, hasMore: false } },
            };
          },
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    let resolveBackend;
    const backendCalls = [];
    const harness = createFakeApi({
      initialSession: { id: "sess-1", title: "Next Prompt Plugin", isBlank: false, running: true },
      settings: {
        enabled: true,
        placement: "above",
        clickAction: "fill",
        tabAcceptFirst: true,
        provider: "follow",
      },
      onInvoke: async (method, params) => {
        backendCalls.push({ method, params });
        if (method === "cancel") return { cancelled: true };
        return new Promise((resolve) => {
          resolveBackend = resolve;
        });
      },
    });

    const cleanup = activate(harness.api);
    await wait(20);

    // Transition running: true -> false with empty composer.
    harness.emitSession({ id: "sess-1", title: "Next Prompt Plugin", isBlank: false, running: false });
    // Wait for first poll (180ms, stale) + retry poll (420ms, fresh).
    await wait(700);

    // While backend is still in flight, shimmer skeleton pills must be visible.
    const skeletons = [...document.querySelectorAll(".cx-np-skeleton")];
    assert.equal(skeletons.length, 3, "Should display 3 shimmer skeleton pills while generating");
    assert.equal(projectionCalls, 2, "Should have retried stale projection once");

    resolveBackend({
      ok: true,
      provider: "codex",
      elapsedMs: 2400,
      suggestions: ["跑一下 npm test 验证", "顺便打一个 zip 包", "帮我看下边界情况"],
    });
    await wait(30);

    const mount = document.querySelector('[data-cx-web-ext-mount="next-prompt"]');
    assert.ok(mount, "Suggestion bar should mount");
    assert.equal(mount.dataset.cxNpPlacement, "above");
    assert.equal(mount.parentElement.firstElementChild, mount);

    const pills = [...mount.querySelectorAll(".cx-np-pill")];
    assert.equal(pills.length, 3);
    assert.match(pills[0].title, /Tab/);

    // Focus empty composer and press Tab -> fills 1st suggestion without sending.
    const input = document.getElementById("composer-input");
    input.focus();
    document.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true }),
    );
    assert.equal(input.value, "跑一下 npm test 验证");
    assert.equal(sendClicks, 0);

    // Clear composer -> cached pills reappear immediately without re-invoking backend.
    fillComposerInput(input, "");
    await wait(20);
    const restoredPills = [...document.querySelectorAll(".cx-np-pill")];
    assert.equal(restoredPills.length, 3);
    assert.equal(backendCalls.filter((c) => c.method === "suggest").length, 1);

    // Cmd+Click fills and triggers send.
    restoredPills[1].dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }),
    );
    assert.equal(input.value, "顺便打一个 zip 包");
    await wait(60);
    assert.equal(sendClicks, 1);

    cleanup();
  } finally {
    env.restore();
  }
});

test("deferred turn triggers when user clears draft, and manual dock trigger / Alt+G works on idle threads", async () => {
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
                value: {
                  asOfSeq: 10,
                  values: { title: "Draft test", harnessIdentity: { id: "claude" } },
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
      settings: { enabled: true, showManualTrigger: true },
      onInvoke: async (method) => {
        if (method === "suggest") suggestInvoked += 1;
        return { ok: true, provider: "claude", suggestions: ["Run tests", "Commit changes"] };
      },
    });

    const cleanup = activate(harness.api);
    await wait(20);

    // Finish turn while composer has draft -> must NOT invoke backend yet.
    harness.emitSession({ id: "sess-2", title: "Draft test", isBlank: false, running: false });
    await wait(260);
    assert.equal(suggestInvoked, 0);

    // Now user deletes their draft -> deferred turn automatically triggers suggestions!
    input.textContent = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await wait(260);
    assert.equal(suggestInvoked, 1);

    // Alt+Digit2 picks second pill (macOS Option+2 produces ™ with code Digit2).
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

    // Dismissing pills shows compact manual sparkle trigger in composer-dock when composer is empty.
    fillComposerInput(input, "");
    await wait(20);
    const dismissBtn = document.querySelector('.cx-np-action[aria-label*="Dismiss"]');
    assert.ok(dismissBtn);
    dismissBtn.click();
    await wait(20);

    const dockTrigger = document.querySelector(".cx-np-dock-trigger");
    assert.ok(dockTrigger, "Compact manual trigger button should appear in composer-dock");
    dockTrigger.click();
    await wait(30);
    // Re-opens cached suggestions cleanly!
    assert.equal(document.querySelectorAll(".cx-np-pill").length, 2);

    cleanup();
  } finally {
    env.restore();
  }
});

test("normalizeSettings sanitizes malformed inputs safely", () => {
  const s = normalizeSettings({
    enabled: "yes",
    provider: "invalid",
    suggestionCount: "99",
    placement: "side",
    clickAction: "explode",
    tabAcceptFirst: "nope",
    showManualTrigger: 1,
    modelOverride: "  haiku  ",
  });
  assert.equal(s.enabled, true);
  assert.equal(s.provider, "follow");
  assert.equal(s.suggestionCount, "3");
  assert.equal(s.placement, "above");
  assert.equal(s.clickAction, "fill");
  assert.equal(s.tabAcceptFirst, true);
  assert.equal(s.showManualTrigger, true);
  assert.equal(s.modelOverride, "haiku");
});
