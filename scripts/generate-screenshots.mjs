import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const pluginCss = readFileSync(join(rootDir, "web", "style.css"), "utf8");
const chromeBin = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function buildHtml(dark) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 1200px;
    height: 720px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "SF Pro Text", "Segoe UI", sans-serif;
    background: ${dark ? "#0d1117" : "#f6f8fa"};
    color: ${dark ? "#e6edf3" : "#1f2328"};
  }
  .frame {
    width: 100%;
    height: 100%;
    display: grid;
    grid-template-columns: 248px 1fr;
  }
  .sidebar {
    background: ${dark ? "#11161f" : "#ffffff"};
    border-right: 1px solid ${dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"};
    padding: 20px 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 700;
    font-size: 15px;
    letter-spacing: -0.01em;
  }
  .brand-dot {
    width: 24px;
    height: 24px;
    border-radius: 7px;
    background: linear-gradient(135deg, #6366f1, #8b5cf6);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 13px;
  }
  .sec-title {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: ${dark ? "#7d8590" : "#6b7280"};
    margin-top: 8px;
  }
  .thread {
    padding: 9px 11px;
    border-radius: 9px;
    font-size: 13px;
    color: ${dark ? "#b1bac4" : "#4b5563"};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .thread.active {
    background: ${dark ? "rgba(99,102,241,0.16)" : "rgba(99,102,241,0.1)"};
    color: ${dark ? "#c7d2fe" : "#4338ca"};
    font-weight: 600;
  }
  .main {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 20px 36px 24px;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 14px;
    border-bottom: 1px solid ${dark ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.07)"};
  }
  .topbar-title {
    font-size: 15px;
    font-weight: 600;
  }
  .topbar-meta {
    display: flex;
    gap: 8px;
    font-size: 12px;
    color: ${dark ? "#8b949e" : "#6b7280"};
  }
  .chip {
    padding: 2px 9px;
    border-radius: 999px;
    background: ${dark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.05)"};
  }
  .messages {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 20px 0;
    justify-content: flex-end;
  }
  .msg-user {
    align-self: flex-end;
    max-width: 68%;
    padding: 11px 15px;
    border-radius: 14px 14px 4px 14px;
    background: ${dark ? "#1f2937" : "#eef2ff"};
    color: ${dark ? "#f3f4f6" : "#1e1b4b"};
    font-size: 13.5px;
    line-height: 1.5;
  }
  .msg-ai {
    align-self: flex-start;
    max-width: 82%;
    padding: 14px 18px;
    border-radius: 14px;
    background: ${dark ? "#161b22" : "#ffffff"};
    border: 1px solid ${dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"};
    font-size: 13.5px;
    line-height: 1.6;
  }
  .msg-ai h4 {
    margin: 0 0 8px;
    font-size: 13.5px;
    font-weight: 600;
  }
  .msg-ai ul {
    margin: 0;
    padding-left: 18px;
  }
  .msg-ai li {
    margin: 4px 0;
    color: ${dark ? "#c9d1d9" : "#374151"};
  }
  .msg-ai code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    padding: 1px 5px;
    border-radius: 5px;
    background: ${dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)"};
  }
  .tool-line {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: ${dark ? "#7ee787" : "#15803d"};
    background: ${dark ? "rgba(46,160,67,0.14)" : "rgba(22,163,74,0.1)"};
    padding: 3px 9px;
    border-radius: 999px;
    margin-bottom: 10px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .composer-seat {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .composer-box {
    border-radius: 14px;
    background: ${dark ? "#161b22" : "#ffffff"};
    border: 1px solid ${dark ? "rgba(129,140,248,0.42)" : "rgba(99,102,241,0.34)"};
    box-shadow: ${dark ? "0 6px 24px rgba(0,0,0,0.38)" : "0 6px 22px rgba(99,102,241,0.08)"};
    padding: 12px 14px 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .composer-placeholder {
    color: ${dark ? "#6e7681" : "#9ca3af"};
    font-size: 13.5px;
    min-height: 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .tab-hint {
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 6px;
    background: ${dark ? "rgba(129,140,248,0.14)" : "rgba(99,102,241,0.09)"};
    color: ${dark ? "#a5b4fc" : "#4f46e5"};
    font-weight: 500;
  }
  .composer-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: ${dark ? "#8b949e" : "#6b7280"};
  }
  .send-btn {
    padding: 5px 14px;
    border-radius: 9px;
    background: #6366f1;
    color: #fff;
    font-size: 12.5px;
    font-weight: 600;
    border: none;
  }
  .composer-dock {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px 0;
    font-size: 12px;
    color: ${dark ? "#8b949e" : "#6b7280"};
  }
  .dock-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .hover-highlight {
    background: ${dark ? "rgba(129,140,248,0.18)" : "rgba(99,102,241,0.12)"} !important;
    border-color: ${dark ? "rgba(129,140,248,0.52)" : "rgba(99,102,241,0.45)"} !important;
  }
  ${pluginCss}
  .cx-np-list { mask-image: none; -webkit-mask-image: none; padding-right: 0; }
</style>
</head>
<body ${dark ? 'data-ds-dark-theme="true"' : ""}>
  <div class="frame">
    <aside class="sidebar">
      <div class="brand"><span class="brand-dot">✦</span> CodexHost</div>
      <div class="sec-title">Active Workspace</div>
      <div class="thread active">完善登录接口错误提示与单测</div>
      <div class="thread">排查 WebSocket 重连竞态问题</div>
      <div class="thread">重构订单状态机与类型定义</div>
      <div class="thread">更新发布脚本与 CHANGELOG</div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="topbar-title">完善登录接口错误提示与单测</div>
        <div class="topbar-meta">
          <span class="chip">agy · local</span>
          <span class="chip">Next Prompt v0.7.0</span>
        </div>
      </header>
      <section class="messages">
        <div class="msg-user">帮我优化登录接口的错误码提示，顺便把单元测试补全一下</div>
        <div class="msg-ai">
          <div class="tool-line">✓ edit_file (src/auth/login.ts) · edit_file (tests/login.test.ts)</div>
          <h4>已完成登录错误提示优化与单测补充</h4>
          <ul>
            <li>在 <code>src/auth/login.ts</code> 区分了账号未注册、密码错误与限流锁定三类结构化错误码。</li>
            <li>在 <code>tests/login.test.ts</code> 新增 5 条边界用例覆盖空密码、过期 Token 与限流窗口。</li>
            <li>需要我现在直接跑一遍测试验证，还是先看完整 diff？</li>
          </ul>
        </div>
      </section>
      <section class="composer-seat" data-composer-seat>
        <div data-cx-web-ext-mount="next-prompt" data-cx-np-placement="above">
          <div class="cx-np-root" data-placement="above" data-state="ready">
            <span class="cx-np-lead">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" class="cx-np-icon">
                <path d="M8 1.6L9.45 5.65L13.5 7.1L9.45 8.55L8 12.6L6.55 8.55L2.5 7.1L6.55 5.65L8 1.6Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
              </svg>
            </span>
            <div class="cx-np-stage">
              <button class="cx-np-pill cx-np-pill--single hover-highlight" type="button">
                <span class="cx-np-label">直接跑一下 npm test 验证全部用例，确认没有回归</span>
                <kbd class="cx-np-kbd">Tab</kbd>
              </button>
              <div class="cx-np-switcher">
                <button class="cx-np-switch-btn" type="button">
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="none"><path d="M9.8 3.6L5.4 8l4.4 4.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
                <button class="cx-np-switch-count" type="button">1/3</button>
                <button class="cx-np-switch-btn" type="button">
                  <svg viewBox="0 0 16 16" width="11" height="11" fill="none"><path d="M6.2 3.6L10.6 8l-4.4 4.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
              </div>
            </div>
            <div class="cx-np-actions">
              <button class="cx-np-action cx-np-action--send" type="button">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M12.5 3.8v4.4a1.5 1.5 0 0 1-1.5 1.5H4.2M6.8 7.1L4.1 9.7l2.7 2.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <button class="cx-np-action" type="button">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M13 8a5 5 0 1 1-1.35-3.42M13 3.2v2.4h-2.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <button class="cx-np-action" type="button">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
              </button>
            </div>
          </div>
        </div>
        <div class="composer-box">
          <div class="composer-placeholder">
            <span>输入下一步指令…</span>
            <span class="tab-hint">Tab 采纳当前条 · Shift+Tab 切换 1/3 · ⌘+点击直接发送</span>
          </div>
          <div class="composer-footer">
            <span>Follow session · Local CLI</span>
            <button class="send-btn" type="button">发送</button>
          </div>
        </div>
        <div class="composer-dock">
          <div class="dock-left">
            <span>⎇ feat/auth-errors · 2 files</span>
            <span>Context 18%</span>
          </div>
          <span>Next Prompt · via agy</span>
        </div>
      </section>
    </main>
  </div>
</body>
</html>`;
}

const tmpDir = mkdtempSync(join(tmpdir(), "cx-np-shots-"));

function buildMobileHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    width: 420px;
    height: 780px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "SF Pro Text", sans-serif;
    background: #0d1117;
    color: #e6edf3;
  }
  .phone {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 16px 14px 18px;
  }
  .m-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 12px;
    border-bottom: 1px solid rgba(255,255,255,0.08);
    font-size: 14px;
    font-weight: 600;
  }
  .m-chip {
    font-size: 11px;
    font-weight: 500;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(129,140,248,0.16);
    color: #a5b4fc;
  }
  .m-messages {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 12px;
    padding: 14px 0;
  }
  .m-user {
    align-self: flex-end;
    max-width: 84%;
    padding: 10px 13px;
    border-radius: 14px 14px 4px 14px;
    background: #1f2937;
    font-size: 13px;
    line-height: 1.5;
  }
  .m-ai {
    padding: 12px 14px;
    border-radius: 14px;
    background: #161b22;
    border: 1px solid rgba(255,255,255,0.08);
    font-size: 13px;
    line-height: 1.55;
    color: #c9d1d9;
  }
  .m-tool {
    display: inline-block;
    font-size: 11px;
    color: #7ee787;
    background: rgba(46,160,67,0.14);
    padding: 2px 8px;
    border-radius: 999px;
    margin-bottom: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .m-composer {
    border-radius: 14px;
    background: #161b22;
    border: 1px solid rgba(129,140,248,0.38);
    padding: 11px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13px;
    color: #6e7681;
  }
  .m-send {
    padding: 6px 14px;
    border-radius: 9px;
    background: #6366f1;
    color: #fff;
    font-size: 12.5px;
    font-weight: 600;
    border: none;
  }
  ${pluginCss}
</style>
</head>
<body data-ds-dark-theme="true">
  <div class="phone">
    <header class="m-topbar">
      <span>✦ CodexHost Mobile</span>
      <span class="m-chip">v0.7.0 · agy</span>
    </header>
    <section class="m-messages">
      <div class="m-user">帮我排查吊坠 OBJ 导出非水密的原因并修一下</div>
      <div class="m-ai">
        <div class="m-tool">✓ edit_file (reviewer.py) · 3 P0 fixed</div>
        已完成 3 个 P0 阻塞问题修复，并定位到 OBJ 导出顶点焊接容差导致的非水密边界。需要直接跑回归验证还是先看 diff？
      </div>
    </section>
    <section data-composer-seat>
      <div data-cx-web-ext-mount="next-prompt" data-cx-np-placement="above">
        <div class="cx-np-root" data-placement="above" data-mode="switcher" data-state="ready">
          <span class="cx-np-lead">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" class="cx-np-icon">
              <path d="M8 1.6L9.45 5.65L13.5 7.1L9.45 8.55L8 12.6L6.55 8.55L2.5 7.1L6.55 5.65L8 1.6Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
            </svg>
          </span>
          <div class="cx-np-stage">
            <button class="cx-np-pill cx-np-pill--single" type="button">
              <span class="cx-np-label">先跑一下全量回归测试，确认吊坠 OBJ 导出已经完全水密</span>
              <kbd class="cx-np-kbd">Tab</kbd>
            </button>
            <div class="cx-np-switcher">
              <button class="cx-np-switch-btn" type="button"><svg viewBox="0 0 16 16" width="11" height="11" fill="none"><path d="M9.8 3.6L5.4 8l4.4 4.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
              <button class="cx-np-switch-count" type="button">1/3</button>
              <button class="cx-np-switch-btn" type="button"><svg viewBox="0 0 16 16" width="11" height="11" fill="none"><path d="M6.2 3.6L10.6 8l-4.4 4.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
            </div>
          </div>
          <div class="cx-np-actions">
            <button class="cx-np-action cx-np-action--send" type="button">
              <svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M12.5 3.8v4.4a1.5 1.5 0 0 1-1.5 1.5H4.2M6.8 7.1L4.1 9.7l2.7 2.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span class="cx-np-send-label">发送</span>
            </button>
            <button class="cx-np-action" type="button"><svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M13 8a5 5 0 1 1-1.35-3.42M13 3.2v2.4h-2.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
            <button class="cx-np-action" type="button"><svg viewBox="0 0 16 16" width="12" height="12" fill="none"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>
          </div>
        </div>
      </div>
      <div class="m-composer">
        <span>输入消息，左右滑动上方建议…</span>
        <button class="m-send" type="button">发送</button>
      </div>
    </section>
  </div>
</body>
</html>`;
}

try {
  for (const [name, dark, w, h, html] of [
    ["preview-light.png", false, 1200, 720, buildHtml(false)],
    ["preview-dark.png", true, 1200, 720, buildHtml(true)],
    ["preview-mobile.png", true, 420, 780, buildMobileHtml()],
  ]) {
    const htmlPath = join(tmpDir, `${name}.html`);
    const outPath = join(rootDir, "assets", name);
    writeFileSync(htmlPath, html, "utf8");
    execFileSync(
      chromeBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        `--window-size=${w},${h}`,
        "--force-device-scale-factor=1",
        `--screenshot=${outPath}`,
        `file://${htmlPath}`,
      ],
      { stdio: "pipe" },
    );
    const bytes = statSync(outPath).size;
    console.log(`Wrote ${outPath} (${bytes} bytes)`);
  }
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
