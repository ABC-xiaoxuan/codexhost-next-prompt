import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const VALID_PROVIDERS = new Set(["follow", "agy", "claude", "codex", "opencode"]);
const VALID_REPLY_STYLES = new Set(["auto", "concise", "detailed"]);
const ALL_CLI_PROVIDERS = ["agy", "claude", "codex", "opencode"];
const VALID_ROLES = new Set(["user", "assistant", "tool", "tool_error"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 1200;
const MAX_LAST_ASSISTANT_CHARS = 2200;
const MAX_TOTAL_CONTEXT_CHARS = 6500;
const MAX_SUGGESTION_CHARS = 160;
const MAX_CUSTOM_GUIDANCE_CHARS = 240;
const MAX_BUFFER_BYTES = 512 * 1024;
const MAX_DISK_CACHE_ENTRIES = 32;
const MAX_CONCURRENT_JOBS = 2;
const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 60_000;
const PROVIDER_COOLDOWN_MS = 5 * 60_000;
const MODEL_OVERRIDE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/@#+-]{0,119}$/;

function buildExtraBinDirs(home = homedir()) {
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || "";
    const localAppData = process.env.LOCALAPPDATA || "";
    return [
      appData ? join(appData, "npm") : "",
      localAppData ? join(localAppData, "Programs", "claude") : "",
      join(home, ".local", "bin"),
      join(home, ".bun", "bin"),
      join(home, ".volta", "bin"),
      join(home, ".cargo", "bin"),
    ].filter(Boolean);
  }
  return [
    join(home, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/opt/local/bin",
    join(home, ".npm-global", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".volta", "bin"),
    join(home, ".local", "share", "mise", "shims"),
    join(home, ".asdf", "shims"),
    join(home, ".local", "share", "fnm", "aliases", "default", "bin"),
    join(home, ".fnm", "aliases", "default", "bin"),
    join(home, ".cargo", "bin"),
    "/usr/bin",
    "/bin",
  ];
}

export function buildSearchPath(envPath = process.env.PATH || "", home = homedir()) {
  const seen = new Set();
  const dirs = [];
  for (const part of [...envPath.split(delimiter), ...buildExtraBinDirs(home)]) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    dirs.push(trimmed);
  }
  return dirs.join(delimiter);
}

async function isExecutable(filePath) {
  try {
    await access(
      filePath,
      process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK,
    );
    return true;
  } catch {
    return false;
  }
}

export async function findCliBinary(name, { envPath = process.env.PATH || "", home = homedir() } = {}) {
  const searchDirs = buildSearchPath(envPath, home).split(delimiter).filter(Boolean);
  const candidates =
    process.platform === "win32"
      ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name]
      : [name];

  for (const dir of searchDirs) {
    for (const candidate of candidates) {
      const fullPath = join(dir, candidate);
      if (await isExecutable(fullPath)) {
        return fullPath;
      }
    }
  }
  return null;
}

export function mapHarnessToProvider(harnessId = "") {
  const normalized = String(harnessId || "").toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("antigravity") || normalized === "agy" || normalized.startsWith("agy-") || normalized.includes("gemini")) {
    return "agy";
  }
  if (normalized.includes("claude")) return "claude";
  if (normalized.includes("codex") || normalized.includes("openai")) return "codex";
  if (normalized.includes("opencode")) return "opencode";
  return null;
}

export function resolveProviderOrder(providerPreference = "follow", harnessId = "") {
  const pref = VALID_PROVIDERS.has(providerPreference) ? providerPreference : "follow";
  if (pref !== "follow") {
    return [pref];
  }
  const preferred = mapHarnessToProvider(harnessId);
  if (!preferred) {
    return [...ALL_CLI_PROVIDERS];
  }
  return [preferred, ...ALL_CLI_PROVIDERS.filter((item) => item !== preferred)];
}

function clampTextKeepEnds(text, maxChars) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").trim();
  if (normalized.length <= maxChars) return normalized;
  const headChars = Math.floor(maxChars * 0.35);
  const tailChars = Math.max(80, maxChars - headChars - 24);
  return `${normalized.slice(0, headChars)}\n…[truncated]…\n${normalized.slice(-tailChars)}`;
}

export function sanitizeMessages(rawMessages, maxMessages = MAX_MESSAGES) {
  if (!Array.isArray(rawMessages)) return [];
  const limit = Math.max(1, Math.min(MAX_MESSAGES, Number(maxMessages) || 8));
  const filtered = [];
  for (const item of rawMessages) {
    if (!item || typeof item !== "object") continue;
    const role = typeof item.role === "string" && VALID_ROLES.has(item.role) ? item.role : null;
    if (!role) continue;
    const text = typeof item.text === "string" ? item.text.trim() : "";
    if (!text) continue;
    filtered.push({ role, text });
  }
  const sliced = filtered.slice(-limit);
  const result = [];
  let remaining = MAX_TOTAL_CONTEXT_CHARS;

  for (let i = sliced.length - 1; i >= 0; i--) {
    const item = sliced[i];
    const isLatestAssistant = i === sliced.length - 1 && item.role === "assistant";
    const perLimit = isLatestAssistant
      ? MAX_LAST_ASSISTANT_CHARS
      : item.role === "tool"
        ? 260
        : item.role === "tool_error"
          ? 420
          : MAX_MESSAGE_CHARS;
    const budget = Math.min(perLimit, remaining);
    if (budget < 80) break;
    const text = clampTextKeepEnds(item.text, budget);
    remaining -= text.length;
    result.unshift({ role: item.role, text });
  }
  return result;
}

export function extractActivityHighlights(messages) {
  const touchedFiles = [];
  const seenFiles = new Set();
  const toolErrors = [];
  let ranTests = false;
  let editedCode = false;

  for (const msg of messages) {
    if (msg.role === "tool") {
      if (/(?:^|[\s_/.-])(edit|write|patch|create|update|replace|apply_patch)(?:$|[\s_/.(-])/i.test(msg.text)) {
        editedCode = true;
      }
      if (/(?:^|[\s_/.-])(tests?|vitest|jest|pytest|cargo test|go test|npm test)(?:$|[\s_/.(-])/i.test(msg.text)) {
        ranTests = true;
      }
      const fileMatch = msg.text.match(/\(([^()\n]{2,120}\.[a-zA-Z0-9]{1,10})\)/);
      if (fileMatch?.[1]) {
        const f = fileMatch[1].trim();
        if (!seenFiles.has(f) && touchedFiles.length < 5) {
          seenFiles.add(f);
          touchedFiles.push(f);
        }
      }
    } else if (msg.role === "tool_error") {
      if (toolErrors.length < 2) toolErrors.push(msg.text.slice(0, 140));
    }
  }

  return { touchedFiles, toolErrors, ranTests, editedCode };
}

export function buildSuggestionSchema(count = 3) {
  const clamped = Math.max(1, Math.min(3, Number(count) || 3));
  return {
    type: "object",
    properties: {
      suggestions: {
        type: "array",
        items: { type: "string" },
        minItems: 1,
        maxItems: clamped,
      },
    },
    required: ["suggestions"],
    additionalProperties: false,
  };
}

export function sanitizeCustomGuidance(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\r\n/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_CUSTOM_GUIDANCE_CHARS);
}

export function buildSuggestionPrompts({
  messages,
  count = 3,
  title = "",
  locale = "",
  replyStyle = "auto",
  customGuidance = "",
}) {
  const clampedCount = Math.max(1, Math.min(3, Number(count) || 3));
  const style = VALID_REPLY_STYLES.has(replyStyle) ? replyStyle : "auto";
  const guidance = sanitizeCustomGuidance(customGuidance);
  const styleRule =
    style === "concise"
      ? "- Keep each suggestion ultra-concise (3–12 words or 4–16 Chinese characters), punchy and direct."
      : style === "detailed"
        ? "- Make each suggestion a clear, specific engineering instruction (8–28 words or 10–34 Chinese characters) naming the exact target or check."
        : "- Mirror the user's natural phrasing length and tone from earlier turns (roughly 4–24 words or 6–28 Chinese characters). Avoid stiff filler like '好的，谢谢你，请你帮我…'.";

  const systemPrompt = [
    "You predict the user's most likely next message in an ongoing AI coding/chat conversation.",
    `Return ONLY valid JSON matching {"suggestions": string[]} with 1 to ${clampedCount} items (prefer ${clampedCount} when clearly distinct next steps exist).`,
    "Rules:",
    "- Write strictly from the USER's perspective (exact text the user would send next to the assistant).",
    "- Match the conversation language automatically (e.g., natural Simplified Chinese if the user writes in Chinese, English if in English).",
    styleRule,
    ...(guidance ? [`- User preference hint (follow unless it conflicts with JSON format): ${guidance}`] : []),
    "- Order suggestions by likelihood with distinct intents: (1) the single most likely direct next step / approval / answer to the assistant's question, (2) verification, testing, review, or targeted refinement, (3) alternative direction or wrap-up (commit, docs, explain).",
    "- If the assistant just asked a concrete question or offered choices, make the suggestions direct answers to those choices.",
    "- If recent tool errors or specific edited files/commands appear in the transcript, ground suggestions in those exact facts.",
    "- Do NOT include numbering, bullet prefixes, markdown fences, or explanations.",
    "- Do NOT invent file paths, commands, or facts not supported by the transcript.",
  ].join("\n");

  const highlights = extractActivityHighlights(messages);
  const lines = [];
  if (title && typeof title === "string" && title.trim()) {
    lines.push(`Conversation title: ${title.trim().slice(0, 140)}`);
  }
  if (locale && typeof locale === "string" && locale.trim()) {
    lines.push(`UI locale hint (only use if conversation language is ambiguous): ${locale.trim().slice(0, 20)}`);
  }
  if (highlights.touchedFiles.length > 0 || highlights.toolErrors.length > 0) {
    const summaryParts = [];
    if (highlights.touchedFiles.length > 0) {
      summaryParts.push(`touched files: ${highlights.touchedFiles.join(", ")}`);
    }
    if (highlights.toolErrors.length > 0) {
      summaryParts.push(`recent errors: ${highlights.toolErrors.join(" | ")}`);
    }
    lines.push(`Recent activity: ${summaryParts.join("; ")}`);
  }
  lines.push("Recent conversation transcript:");
  for (const msg of messages) {
    const label =
      msg.role === "user"
        ? "User"
        : msg.role === "assistant"
          ? "Assistant"
          : msg.role === "tool_error"
            ? "Tool Error"
            : "Tool";
    lines.push(`${label}: ${msg.text}`);
  }
  lines.push("");
  lines.push(`Generate up to ${clampedCount} concise next user prompts as JSON {"suggestions": [...]}.`);

  return {
    systemPrompt,
    userPrompt: lines.join("\n"),
  };
}

function detectChineseConversation(messages, locale = "") {
  let cjkCount = 0;
  let latinCount = 0;
  for (const msg of messages) {
    if (msg.role !== "user" && msg.role !== "assistant") continue;
    const cjk = msg.text.match(/[\u4e00-\u9fff]/g);
    const latin = msg.text.match(/[a-zA-Z]{2,}/g);
    cjkCount += cjk ? cjk.length : 0;
    latinCount += latin ? latin.length : 0;
  }
  if (cjkCount >= 4) return true;
  if (latinCount >= 6 && cjkCount === 0) return false;
  return String(locale || "").toLowerCase().startsWith("zh");
}

/**
 * Context-grounded local fallback suggestions used only when all CLI providers
 * fail/timeout and `fallbackToHeuristics` is enabled.
 */
export function generateHeuristicSuggestions({ messages, count = 3, locale = "" }) {
  const maxItems = Math.max(1, Math.min(3, Number(count) || 3));
  const isZh = detectChineseConversation(messages, locale);
  const highlights = extractActivityHighlights(messages);

  let lastAssistant = "";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistant = messages[i].text;
      break;
    }
  }
  const tail = lastAssistant.slice(-600);
  const hasQuestion = /[?？]\s*$/.test(tail.trim()) || /(要不要|是否|需要我|倾向|选择|方案|would you like|should i|which option|do you want)/i.test(tail);
  const hasPlan = /(方案|计划|步骤|架构|设计|plan|proposal|approach|design|step 1)/i.test(tail);
  const hasDone = /(完成|已修复|已修改|已实现|通过|打包|done|fixed|implemented|passed|completed|created|updated)/i.test(tail);

  const candidates = [];

  if (highlights.toolErrors.length > 0) {
    candidates.push(
      isZh ? "排查并修复刚才的报错，然后重新验证" : "Fix the error above and re-run verification",
      isZh ? "解释一下报错的根本原因" : "Explain the root cause of that error",
      isZh ? "先回退这一步，换个更稳妥的实现" : "Revert this step and try a safer approach",
    );
  } else if (hasQuestion && hasPlan) {
    candidates.push(
      isZh ? "按推荐方案直接开始实现" : "Go ahead with the recommended approach",
      isZh ? "先检查下边界情况和潜在风险" : "Check edge cases and potential risks first",
      isZh ? "给出更精简的改动方案" : "Propose a simpler alternative",
    );
  } else if (hasQuestion) {
    candidates.push(
      isZh ? "好的，按推荐的继续" : "Yes, go ahead with the recommended option",
      isZh ? "先看看具体改动范围再决定" : "Show the exact scope of changes first",
      isZh ? "详细说明一下各方案的利弊" : "Explain the trade-offs of each option",
    );
  } else if (highlights.editedCode || hasDone) {
    if (!highlights.ranTests) {
      candidates.push(isZh ? "跑一下测试验证这次改动" : "Run the test suite to verify the changes");
    }
    candidates.push(
      isZh ? "检查一下边界情况和代码细节" : "Review edge cases and diff details",
      isZh ? "没问题，帮我提交一个 git commit" : "Looks good, create a git commit",
      isZh ? "总结一下这次改动和使用方式" : "Summarize the changes and how to use them",
    );
  } else if (hasPlan) {
    candidates.push(
      isZh ? "按这个方案开始实现" : "Start implementing this plan",
      isZh ? "补充下边界场景和异常处理" : "Cover edge cases and error handling",
      isZh ? "精简一下实现，先做最小可用版本" : "Simplify this into a minimal first version",
    );
  } else {
    candidates.push(
      isZh ? "继续下一步" : "Continue to the next step",
      isZh ? "检查下有没有遗漏的边界情况" : "Check for any missed edge cases",
      isZh ? "总结一下目前的结论和下一步计划" : "Summarize the findings and next steps",
    );
  }

  return normalizeSuggestionList(candidates, maxItems);
}

export function normalizeSuggestionList(rawList, count = 3) {
  const maxItems = Math.max(1, Math.min(3, Number(count) || 3));
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];

  for (const item of rawList) {
    if (typeof item !== "string") continue;
    let text = item
      .replace(/\r\n/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^(?:[-*•]\s*|\d+[.)、]\s*)/u, "")
      .trim();

    if (
      (text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")) ||
      (text.startsWith("“") && text.endsWith("”"))
    ) {
      text = text.slice(1, -1).trim();
    }
    if (!text || text.length < 2) continue;
    if (text.length > MAX_SUGGESTION_CHARS) {
      text = `${text.slice(0, MAX_SUGGESTION_CHARS - 1).trim()}…`;
    }
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= maxItems) break;
  }

  return out;
}

function tryParseJsonObject(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continue
      }
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function extractSuggestionsFromText(text, count = 3) {
  const parsed = tryParseJsonObject(text);
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.suggestions)) {
      return normalizeSuggestionList(parsed.suggestions, count);
    }
    if (parsed.structured_output && Array.isArray(parsed.structured_output.suggestions)) {
      return normalizeSuggestionList(parsed.structured_output.suggestions, count);
    }
  }
  return [];
}

export function parseClaudeJsonEnvelope(stdout, count = 3) {
  const parsed = tryParseJsonObject(stdout);
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, reason: "invalid-output", message: "Claude CLI returned non-JSON output" };
  }
  if (parsed.is_error === true) {
    const apiErr = typeof parsed.api_error === "string" ? parsed.api_error : "";
    const msg =
      typeof parsed.result === "string" && parsed.result.trim()
        ? parsed.result.trim()
        : apiErr || "Claude CLI reported an error";
    const reason =
      apiErr === "no_credential" || /not logged in|\/login|auth|credential/i.test(msg)
        ? "no_credential"
        : "cli-error";
    return { ok: false, reason, message: msg };
  }

  if (parsed.structured_output && Array.isArray(parsed.structured_output.suggestions)) {
    const suggestions = normalizeSuggestionList(parsed.structured_output.suggestions, count);
    if (suggestions.length > 0) return { ok: true, suggestions };
  }

  if (typeof parsed.result === "string") {
    const suggestions = extractSuggestionsFromText(parsed.result, count);
    if (suggestions.length > 0) return { ok: true, suggestions };
  }

  if (Array.isArray(parsed.suggestions)) {
    const suggestions = normalizeSuggestionList(parsed.suggestions, count);
    if (suggestions.length > 0) return { ok: true, suggestions };
  }

  return { ok: false, reason: "empty-output", message: "Claude CLI returned no valid suggestions" };
}

export function parseAgyJsonEnvelope(stdout, count = 3) {
  const parsed = tryParseJsonObject(stdout);
  if (!parsed || typeof parsed !== "object") {
    return {
      ok: false,
      reason: "invalid-output",
      message: "Antigravity CLI returned non-JSON output",
      conversationId: null,
    };
  }

  const rawConvId = typeof parsed.conversation_id === "string" ? parsed.conversation_id.trim() : "";
  const conversationId = UUID_RE.test(rawConvId) ? rawConvId : null;
  const status = typeof parsed.status === "string" ? parsed.status.toUpperCase() : "";

  if (status && status !== "SUCCESS" && status !== "OK") {
    const errText =
      (typeof parsed.error === "string" ? parsed.error : "") ||
      (typeof parsed.message === "string" ? parsed.message : "") ||
      (typeof parsed.response === "string" ? parsed.response : "") ||
      `Antigravity CLI status: ${status}`;
    const reason = /not logged in|login|auth|credential|unauthorized|unauthenticated|401/i.test(errText)
      ? "no_credential"
      : "cli-error";
    return { ok: false, reason, message: errText.slice(0, 300), conversationId };
  }

  if (parsed.structured_output && Array.isArray(parsed.structured_output.suggestions)) {
    const suggestions = normalizeSuggestionList(parsed.structured_output.suggestions, count);
    if (suggestions.length > 0) return { ok: true, suggestions, conversationId };
  }

  if (typeof parsed.response === "string") {
    const suggestions = extractSuggestionsFromText(parsed.response, count);
    if (suggestions.length > 0) return { ok: true, suggestions, conversationId };
  }

  if (Array.isArray(parsed.suggestions)) {
    const suggestions = normalizeSuggestionList(parsed.suggestions, count);
    if (suggestions.length > 0) return { ok: true, suggestions, conversationId };
  }

  return {
    ok: false,
    reason: "empty-output",
    message: "Antigravity CLI returned no valid suggestions",
    conversationId,
  };
}

export function parseOpenCodeOutput(stdout, count = 3) {
  const direct = extractSuggestionsFromText(stdout, count);
  if (direct.length > 0) return { ok: true, suggestions: direct };

  const lines = String(stdout || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const textParts = [];
  for (const line of lines) {
    const obj = tryParseJsonObject(line);
    if (!obj || typeof obj !== "object") continue;
    if (Array.isArray(obj.suggestions)) {
      const suggestions = normalizeSuggestionList(obj.suggestions, count);
      if (suggestions.length > 0) return { ok: true, suggestions };
    }
    if (typeof obj.text === "string") textParts.push(obj.text);
    else if (typeof obj.part?.text === "string") textParts.push(obj.part.text);
    else if (typeof obj.content === "string") textParts.push(obj.content);
  }

  if (textParts.length > 0) {
    const combined = extractSuggestionsFromText(textParts.join("\n"), count);
    if (combined.length > 0) return { ok: true, suggestions: combined };
  }

  return { ok: false, reason: "empty-output", message: "OpenCode CLI returned no valid suggestions" };
}

function sanitizeModelOverride(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || !MODEL_OVERRIDE_RE.test(trimmed)) return "";
  return trimmed;
}

function isModelUnsupportedError(text) {
  return /model[_ -]?not[_ -]?found|unknown model|unsupported model|invalid model|model .* does not exist|not available for your/i.test(
    String(text || ""),
  );
}

function createDiskCache(dataDir) {
  const entries = new Map();
  let loaded = false;
  const cachePath = dataDir ? join(dataDir, "suggestion-cache-v1.json") : "";

  async function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    if (!cachePath) return;
    try {
      const raw = await readFile(cachePath, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.entries)) return;
      for (const item of parsed.entries.slice(-MAX_DISK_CACHE_ENTRIES)) {
        if (
          item &&
          typeof item.sessionId === "string" &&
          item.sessionId &&
          Array.isArray(item.suggestions) &&
          item.suggestions.length > 0
        ) {
          entries.set(item.sessionId, {
            seq: Number(item.seq) || 0,
            suggestions: item.suggestions.filter((s) => typeof s === "string").slice(0, 3),
            provider: typeof item.provider === "string" ? item.provider : "",
            elapsedMs: Number(item.elapsedMs) || 0,
            fallback: Boolean(item.fallback),
            updatedAt: Number(item.updatedAt) || 0,
          });
        }
      }
    } catch {
      // Missing or corrupted cache file is ignored safely.
    }
  }

  async function flush() {
    if (!cachePath || !dataDir) return;
    try {
      await mkdir(dataDir, { recursive: true });
      const payload = JSON.stringify({
        version: 1,
        entries: [...entries.entries()].map(([sessionId, val]) => ({ sessionId, ...val })),
      });
      const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmpPath, payload, "utf8");
      await rename(tmpPath, cachePath);
    } catch {
      // Non-fatal: in-memory cache still works.
    }
  }

  return {
    async get(sessionId, seq = 0) {
      await ensureLoaded();
      if (!sessionId || typeof sessionId !== "string") return null;
      const hit = entries.get(sessionId);
      if (!hit) return null;
      if (seq > 0 && hit.seq > 0 && hit.seq !== seq) return null;
      return hit;
    },
    async set(sessionId, value) {
      await ensureLoaded();
      if (!sessionId || typeof sessionId !== "string") return;
      if (entries.has(sessionId)) entries.delete(sessionId);
      entries.set(sessionId, value);
      while (entries.size > MAX_DISK_CACHE_ENTRIES) {
        const oldest = entries.keys().next().value;
        entries.delete(oldest);
      }
      await flush();
    },
    async clear() {
      await ensureLoaded();
      entries.clear();
      await flush();
    },
    async size() {
      await ensureLoaded();
      return entries.size;
    },
  };
}

export function createSuggestionEngine({
  dataDir = "",
  spawnFn = spawn,
  findBinaryFn = findCliBinary,
  nowFn = Date.now,
} = {}) {
  const cooldownUntil = new Map();
  const unsupportedModels = new Set();
  const diskCache = createDiskCache(dataDir);
  const jobs = new Map();
  const activeRuns = new Map(); // runKey -> runState
  let jobCounter = 0;
  let runCounter = 0;
  let disposed = false;

  function killProcessTree(child) {
    if (!child || child.killed) return;
    try {
      child.kill("SIGTERM");
    } catch {
      return;
    }
    const timer = setTimeout(() => {
      try {
        if (!child.killed) child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }, 1500);
    if (typeof timer.unref === "function") timer.unref();
  }

  function cancelRunByKey(runKey, reason = "superseded") {
    const run = activeRuns.get(runKey);
    if (!run) return false;
    activeRuns.delete(runKey);
    run.cancelled = true;
    run.cancelReason = reason;
    if (run.child) killProcessTree(run.child);
    return true;
  }

  function cancelRuns({ jobId = "", sessionId = "", excludeJobId = "", reason = "client" } = {}) {
    let cancelledAny = false;
    for (const [key, run] of [...activeRuns.entries()]) {
      if (excludeJobId && run.jobId === excludeJobId) continue;
      const match =
        (jobId && run.jobId === jobId) ||
        (sessionId && run.sessionId === sessionId) ||
        (!jobId && !sessionId);
      if (match) {
        if (cancelRunByKey(key, reason)) cancelledAny = true;
      }
    }
    for (const job of jobs.values()) {
      if (job.status !== "pending") continue;
      if (excludeJobId && job.jobId === excludeJobId) continue;
      const match =
        (jobId && job.jobId === jobId) ||
        (sessionId && job.sessionId === sessionId) ||
        (!jobId && !sessionId);
      if (match) {
        job.status = "done";
        job.result = { ok: false, reason: "cancelled", message: "Cancelled" };
        cancelledAny = true;
      }
    }
    return cancelledAny;
  }

  function evictExcessRuns(incomingSessionId = "", excludeJobId = "") {
    // First cancel any older run belonging to the exact same session.
    if (incomingSessionId) {
      cancelRuns({ sessionId: incomingSessionId, excludeJobId, reason: "superseded" });
    }
    // Enforce bounded concurrency (MAX_CONCURRENT_JOBS) by cancelling oldest pending run(s).
    while (activeRuns.size >= MAX_CONCURRENT_JOBS) {
      const oldestKey = activeRuns.keys().next().value;
      const oldestRun = activeRuns.get(oldestKey);
      cancelRunByKey(oldestKey, "superseded");
      if (oldestRun?.jobId && oldestRun.jobId !== excludeJobId && jobs.has(oldestRun.jobId)) {
        const oldJob = jobs.get(oldestRun.jobId);
        if (oldJob.status === "pending") {
          oldJob.status = "done";
          oldJob.result = { ok: false, reason: "cancelled", message: "Superseded" };
        }
      }
    }
  }

  function runCliProcess(binary, args, { stdinText = "", timeoutMs = DEFAULT_TIMEOUT_MS, runState }) {
    return new Promise((resolvePromise) => {
      if (disposed || runState.cancelled) {
        resolvePromise({ ok: false, reason: "cancelled", message: "Cancelled" });
        return;
      }

      const env = {
        ...process.env,
        PATH: buildSearchPath(process.env.PATH || ""),
        NO_COLOR: "1",
        CI: "1",
      };

      let child;
      try {
        child = spawnFn(binary, args, {
          cwd: tmpdir(),
          env,
          shell: false,
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (error) {
        resolvePromise({
          ok: false,
          reason: "spawn-error",
          message: error instanceof Error ? error.message : String(error),
        });
        return;
      }

      runState.child = child;
      const stdoutChunks = [];
      const stderrChunks = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let settled = false;
      let timedOut = false;

      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutTimer);
        if (runState.child === child) runState.child = null;
        resolvePromise(result);
      };

      const timeoutTimer = setTimeout(() => {
        timedOut = true;
        killProcessTree(child);
      }, timeoutMs);
      if (typeof timeoutTimer.unref === "function") timeoutTimer.unref();

      child.stdout?.on("data", (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (stdoutBytes + buf.length <= MAX_BUFFER_BYTES) {
          stdoutChunks.push(buf);
          stdoutBytes += buf.length;
        }
      });

      child.stderr?.on("data", (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (stderrBytes + buf.length <= MAX_BUFFER_BYTES) {
          stderrChunks.push(buf);
          stderrBytes += buf.length;
        }
      });

      child.on("error", (error) => {
        finish({
          ok: false,
          reason: "spawn-error",
          message: error instanceof Error ? error.message : String(error),
        });
      });

      child.on("close", (code, signal) => {
        const stdout = Buffer.concat(stdoutChunks).toString("utf8");
        const stderr = Buffer.concat(stderrChunks).toString("utf8");
        if (runState.cancelled || disposed) {
          finish({ ok: false, reason: "cancelled", message: "Cancelled" });
          return;
        }
        if (timedOut) {
          finish({ ok: false, reason: "timeout", message: `Timed out after ${Math.round(timeoutMs / 1000)}s` });
          return;
        }
        finish({
          ok: code === 0,
          code,
          signal,
          stdout,
          stderr,
          reason: code === 0 ? "ok" : "non-zero-exit",
          message: stderr.trim().slice(0, 300) || `Exited with code ${String(code)}`,
        });
      });

      try {
        if (child.stdin) {
          child.stdin.on("error", () => undefined);
          child.stdin.end(stdinText);
        }
      } catch {
        // ignore broken pipe on fast-failing CLI
      }
    });
  }

  function cleanupAgyConversation(binary, conversationId) {
    if (!binary || !conversationId || !UUID_RE.test(conversationId)) return;
    try {
      const env = {
        ...process.env,
        PATH: buildSearchPath(process.env.PATH || ""),
        NO_COLOR: "1",
        CI: "1",
      };
      const child = spawnFn(binary, ["conversations", "clean", "--yes", conversationId], {
        cwd: tmpdir(),
        env,
        shell: false,
        stdio: "ignore",
        windowsHide: true,
      });
      child.on?.("error", () => undefined);
      child.unref?.();
    } catch {
      // Best-effort cleanup of ephemeral suggestion conversation.
    }
  }

  async function invokeAgy({ binary, prompts, schema, count, modelOverride, timeoutMs, runState }) {
    const combinedPrompt = `${prompts.systemPrompt}\n\n${prompts.userPrompt}`;
    const modelCacheKey = modelOverride ? `agy:${modelOverride}` : "";
    const effectiveModel =
      modelOverride && !unsupportedModels.has(modelCacheKey) ? modelOverride : "";
    const timeoutArg = `${Math.max(5, Math.ceil(timeoutMs / 1000))}s`;

    const runOnce = async (model) => {
      const args = [
        "--effort",
        "low",
        "--disable-slash-commands",
        "--sandbox",
        "--output-format",
        "json",
        "--json-schema",
        JSON.stringify(schema),
        "--print-timeout",
        timeoutArg,
      ];
      if (model) {
        args.push("--model", model);
      }
      args.push("--print", combinedPrompt);

      const proc = await runCliProcess(binary, args, {
        stdinText: "",
        timeoutMs,
        runState,
      });
      if (proc.reason === "cancelled" || proc.reason === "timeout" || proc.reason === "spawn-error") {
        return { proc, parsed: proc };
      }

      const parsed = parseAgyJsonEnvelope(proc.stdout || "", count);
      if (parsed.conversationId) {
        cleanupAgyConversation(binary, parsed.conversationId);
      }
      if (parsed.ok) return { proc, parsed };

      const combinedErr = `${proc.stderr || ""} ${proc.stdout || ""} ${parsed.message || ""}`;
      if (/not logged in|agy login|login|unauthenticated|unauthorized|no_credential|eligibility|401/i.test(combinedErr)) {
        return {
          proc,
          parsed: { ok: false, reason: "no_credential", message: parsed.message || proc.message },
        };
      }
      return { proc, parsed };
    };

    const first = await runOnce(effectiveModel);
    if (first.parsed.ok || first.parsed.reason === "cancelled" || first.parsed.reason === "no_credential") {
      return first.parsed;
    }

    if (
      effectiveModel &&
      isModelUnsupportedError(`${first.parsed.message || ""} ${first.proc?.stderr || ""}`)
    ) {
      unsupportedModels.add(modelCacheKey);
      const retry = await runOnce("");
      return retry.parsed;
    }

    return first.parsed;
  }

  async function invokeClaude({ binary, prompts, schema, count, modelOverride, timeoutMs, runState }) {
    const preferredModel = modelOverride || "haiku";
    const modelCacheKey = `claude:${preferredModel}`;
    const effectiveModel = unsupportedModels.has(modelCacheKey) ? "" : preferredModel;

    const runOnce = async (model) => {
      const args = [
        "-p",
        ...(model ? ["--model", model] : []),
        "--effort",
        "low",
        "--no-session-persistence",
        "--tools",
        "",
        "--disable-slash-commands",
        "--strict-mcp-config",
        "--output-format",
        "json",
        "--json-schema",
        JSON.stringify(schema),
        "--system-prompt",
        prompts.systemPrompt,
      ];

      const proc = await runCliProcess(binary, args, {
        stdinText: prompts.userPrompt,
        timeoutMs,
        runState,
      });
      if (proc.reason === "cancelled" || proc.reason === "timeout" || proc.reason === "spawn-error") {
        return { proc, parsed: proc };
      }

      const parsed = parseClaudeJsonEnvelope(proc.stdout || "", count);
      if (parsed.ok) return { proc, parsed };

      if (
        !proc.ok &&
        /not logged in|\/login|no_credential|unauthorized|authentication/i.test(
          `${proc.stderr || ""} ${proc.stdout || ""}`,
        )
      ) {
        return { proc, parsed: { ok: false, reason: "no_credential", message: parsed.message || proc.message } };
      }
      return { proc, parsed };
    };

    const first = await runOnce(effectiveModel);
    if (first.parsed.ok || first.parsed.reason === "cancelled" || first.parsed.reason === "no_credential") {
      return first.parsed;
    }

    if (
      effectiveModel &&
      isModelUnsupportedError(`${first.parsed.message || ""} ${first.proc?.stderr || ""}`)
    ) {
      unsupportedModels.add(modelCacheKey);
      const retry = await runOnce("");
      return retry.parsed;
    }

    return first.parsed;
  }

  async function invokeCodex({ binary, prompts, schema, count, modelOverride, timeoutMs, runState }) {
    let tempBase = tmpdir();
    if (dataDir) {
      try {
        await mkdir(dataDir, { recursive: true });
        tempBase = dataDir;
      } catch {
        tempBase = tmpdir();
      }
    }
    const workDir = await mkdtemp(join(tempBase, "codexhost-next-prompt-"));
    const schemaPath = join(workDir, "schema.json");
    const outPath = join(workDir, "output.json");

    try {
      await writeFile(schemaPath, JSON.stringify(schema), "utf8");
      const combinedPrompt = `${prompts.systemPrompt}\n\n${prompts.userPrompt}`;
      const modelCacheKey = modelOverride ? `codex:${modelOverride}` : "";
      const effectiveModel =
        modelOverride && !unsupportedModels.has(modelCacheKey) ? modelOverride : "";

      const runOnce = async (model) => {
        const args = [
          "exec",
          "--ephemeral",
          "--skip-git-repo-check",
          "--ignore-rules",
          "-s",
          "read-only",
          "-c",
          'model_reasoning_effort="low"',
          "-c",
          "mcp_servers={}",
          "--output-schema",
          schemaPath,
          "-o",
          outPath,
        ];
        if (model) {
          args.push("-m", model);
        }
        args.push("-");

        const proc = await runCliProcess(binary, args, {
          stdinText: combinedPrompt,
          timeoutMs,
          runState,
        });

        if (proc.reason === "cancelled" || proc.reason === "timeout" || proc.reason === "spawn-error") {
          return { proc, result: proc };
        }

        let rawOutput = "";
        try {
          rawOutput = await readFile(outPath, "utf8");
        } catch {
          rawOutput = "";
        }

        if (rawOutput.trim()) {
          const suggestions = extractSuggestionsFromText(rawOutput, count);
          if (suggestions.length > 0) return { proc, result: { ok: true, suggestions } };
        }

        const fromStdout = extractSuggestionsFromText(proc.stdout || "", count);
        if (fromStdout.length > 0) return { proc, result: { ok: true, suggestions: fromStdout } };

        const combinedErr = `${proc.stderr || ""} ${proc.stdout || ""}`;
        if (/not logged in|login|unauthorized|api key|401/i.test(combinedErr)) {
          return {
            proc,
            result: { ok: false, reason: "no_credential", message: proc.message || "Codex CLI not authenticated" },
          };
        }
        return {
          proc,
          result: {
            ok: false,
            reason: proc.ok ? "empty-output" : "cli-error",
            message: proc.message || "Codex CLI returned no valid suggestions",
          },
        };
      };

      const first = await runOnce(effectiveModel);
      if (first.result.ok || first.result.reason === "cancelled" || first.result.reason === "no_credential") {
        return first.result;
      }

      if (
        effectiveModel &&
        isModelUnsupportedError(`${first.result.message || ""} ${first.proc?.stderr || ""}`)
      ) {
        unsupportedModels.add(modelCacheKey);
        const retry = await runOnce("");
        return retry.result;
      }

      return first.result;
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async function invokeOpenCode({ binary, prompts, count, modelOverride, timeoutMs, runState }) {
    const combinedPrompt = `${prompts.systemPrompt}\n\n${prompts.userPrompt}`;
    const args = ["run", "--archived", "--format", "json"];
    if (modelOverride) {
      args.push("-m", modelOverride);
    }
    args.push(combinedPrompt);

    const proc = await runCliProcess(binary, args, {
      stdinText: "",
      timeoutMs,
      runState,
    });
    if (proc.reason === "cancelled" || proc.reason === "timeout" || proc.reason === "spawn-error") {
      return proc;
    }

    const parsed = parseOpenCodeOutput(proc.stdout || "", count);
    if (parsed.ok) return parsed;

    const combinedErr = `${proc.stderr || ""} ${proc.stdout || ""}`;
    if (/not logged in|unauthorized|api key|no provider|401/i.test(combinedErr)) {
      return { ok: false, reason: "no_credential", message: proc.message || "OpenCode CLI not authenticated" };
    }
    return parsed;
  }

  async function suggest(params = {}) {
    if (disposed) {
      return { ok: false, reason: "disposed", message: "Backend disposed" };
    }

    const startedAt = nowFn();
    const count = Math.max(1, Math.min(3, Number(params.count) || 3));
    const maxMessages = Math.max(1, Math.min(MAX_MESSAGES, Number(params.contextMessages) || 8));
    const messages = sanitizeMessages(params.messages, maxMessages);
    if (messages.length === 0) {
      return { ok: false, reason: "no-context", message: "No conversation messages provided" };
    }

    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const seq = Number(params.seq) || 0;
    const forceRefresh = Boolean(params.forceRefresh);
    const fallbackToHeuristics = params.fallbackToHeuristics !== false;
    const locale = typeof params.locale === "string" ? params.locale : "";
    const replyStyle =
      typeof params.replyStyle === "string" && VALID_REPLY_STYLES.has(params.replyStyle)
        ? params.replyStyle
        : "auto";

    if (!forceRefresh && sessionId && seq > 0) {
      const cached = await diskCache.get(sessionId, seq);
      if (cached && cached.suggestions.length > 0 && !cached.fallback) {
        return {
          ok: true,
          suggestions: cached.suggestions.slice(0, count),
          provider: cached.provider,
          elapsedMs: cached.elapsedMs || 0,
          cached: true,
          fallback: false,
        };
      }
    }

    const providerPreference =
      typeof params.provider === "string" && VALID_PROVIDERS.has(params.provider)
        ? params.provider
        : "follow";
    const harnessId = typeof params.harnessId === "string" ? params.harnessId : "";
    const modelOverride = sanitizeModelOverride(params.modelOverride);
    const timeoutMs = Math.max(
      MIN_TIMEOUT_MS,
      Math.min(MAX_TIMEOUT_MS, (Number(params.timeoutSec) || 30) * 1000),
    );

    const runKey = `run-${++runCounter}`;
    const jobId = typeof params._jobId === "string" ? params._jobId : "";
    evictExcessRuns(sessionId, jobId);
    const runState = {
      runKey,
      jobId,
      sessionId,
      child: null,
      cancelled: false,
      cancelReason: null,
    };
    activeRuns.set(runKey, runState);

    const prompts = buildSuggestionPrompts({
      messages,
      count,
      title: typeof params.title === "string" ? params.title : "",
      locale,
      replyStyle,
      customGuidance: typeof params.customGuidance === "string" ? params.customGuidance : "",
    });
    const schema = buildSuggestionSchema(count);
    const order = resolveProviderOrder(providerPreference, harnessId);
    const tried = [];

    try {
      for (const provider of order) {
        if (runState.cancelled || disposed) {
          return { ok: false, reason: "cancelled", message: "Cancelled", tried };
        }

        const now = nowFn();
        const blockedUntil = cooldownUntil.get(provider) || 0;
        if (!forceRefresh && providerPreference === "follow" && blockedUntil > now) {
          tried.push({ provider, reason: "cooldown" });
          continue;
        }

        const binary = await findBinaryFn(provider);
        if (!binary) {
          tried.push({ provider, reason: "not-installed" });
          if (providerPreference === "follow") {
            cooldownUntil.set(provider, now + PROVIDER_COOLDOWN_MS);
          }
          continue;
        }

        if (typeof params._onProvider === "function") {
          try {
            params._onProvider(provider);
          } catch {
            // ignore
          }
        }

        let result;
        if (provider === "agy") {
          result = await invokeAgy({
            binary,
            prompts,
            schema,
            count,
            modelOverride,
            timeoutMs,
            runState,
          });
        } else if (provider === "claude") {
          result = await invokeClaude({
            binary,
            prompts,
            schema,
            count,
            modelOverride,
            timeoutMs,
            runState,
          });
        } else if (provider === "codex") {
          result = await invokeCodex({
            binary,
            prompts,
            schema,
            count,
            modelOverride,
            timeoutMs,
            runState,
          });
        } else {
          result = await invokeOpenCode({
            binary,
            prompts,
            count,
            modelOverride,
            timeoutMs,
            runState,
          });
        }

        if (runState.cancelled || result.reason === "cancelled") {
          return { ok: false, reason: "cancelled", message: "Cancelled", tried };
        }

        if (result.ok && Array.isArray(result.suggestions) && result.suggestions.length > 0) {
          cooldownUntil.delete(provider);
          const elapsedMs = Math.max(0, nowFn() - startedAt);
          if (sessionId) {
            await diskCache.set(sessionId, {
              seq,
              suggestions: result.suggestions,
              provider,
              elapsedMs,
              fallback: false,
              updatedAt: nowFn(),
            });
          }
          return {
            ok: true,
            suggestions: result.suggestions,
            provider,
            elapsedMs,
            fallback: false,
          };
        }

        tried.push({ provider, reason: result.reason || "error", message: result.message || "" });
        if (result.reason === "no_credential" && providerPreference === "follow") {
          cooldownUntil.set(provider, nowFn() + PROVIDER_COOLDOWN_MS);
        }
      }

      const lastFailure = tried[tried.length - 1];
      if (fallbackToHeuristics) {
        const heuristic = generateHeuristicSuggestions({ messages, count, locale });
        if (heuristic.length > 0) {
          return {
            ok: true,
            suggestions: heuristic,
            provider: "local-fallback",
            fallback: true,
            fallbackReason: lastFailure?.reason || "no-provider",
            elapsedMs: Math.max(0, nowFn() - startedAt),
            tried,
          };
        }
      }

      return {
        ok: false,
        reason: lastFailure?.reason || "no-provider",
        message: lastFailure?.message || "No authenticated local CLI provider succeeded",
        tried,
        elapsedMs: Math.max(0, nowFn() - startedAt),
      };
    } finally {
      if (activeRuns.get(runKey) === runState) activeRuns.delete(runKey);
    }
  }

  async function probeProviders() {
    const providers = {};
    for (const provider of ALL_CLI_PROVIDERS) {
      const binary = await findBinaryFn(provider);
      providers[provider] = {
        installed: Boolean(binary),
        binary: binary || null,
        cooldownMsRemaining: Math.max(0, (cooldownUntil.get(provider) || 0) - nowFn()),
      };
    }
    return {
      providers,
      cacheEntries: await diskCache.size(),
      unsupportedModels: [...unsupportedModels],
    };
  }

  async function getCached(params = {}) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const seq = Number(params.seq) || 0;
    const hit = await diskCache.get(sessionId, seq);
    return hit ? { hit: true, entry: hit } : { hit: false, entry: null };
  }

  async function clearCache() {
    await diskCache.clear();
    return { cleared: true, cacheEntries: 0 };
  }

  function resetCooldowns() {
    cooldownUntil.clear();
    unsupportedModels.clear();
    return { reset: true };
  }

  function pruneJobs() {
    while (jobs.size > 16) {
      const oldestKey = jobs.keys().next().value;
      jobs.delete(oldestKey);
    }
  }

  async function startSuggest(params = {}) {
    if (disposed) {
      return { status: "done", result: { ok: false, reason: "disposed", message: "Backend disposed" } };
    }

    const count = Math.max(1, Math.min(3, Number(params.count) || 3));
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const seq = Number(params.seq) || 0;
    const forceRefresh = Boolean(params.forceRefresh);

    // Fast path: return disk-cached suggestions immediately in <2ms without starting a job.
    if (!forceRefresh && sessionId && seq > 0) {
      const cached = await diskCache.get(sessionId, seq);
      if (cached && cached.suggestions.length > 0 && !cached.fallback) {
        return {
          status: "done",
          result: {
            ok: true,
            suggestions: cached.suggestions.slice(0, count),
            provider: cached.provider,
            elapsedMs: cached.elapsedMs || 0,
            cached: true,
            fallback: false,
          },
        };
      }
    }

    // Fast path 2: deduplicate identical in-flight (sessionId, seq) requests across multiple tabs/devices!
    if (!forceRefresh && sessionId && seq > 0) {
      for (const existing of jobs.values()) {
        if (
          existing.status === "pending" &&
          existing.sessionId === sessionId &&
          existing.seq === seq
        ) {
          return {
            status: "pending",
            jobId: existing.jobId,
            activeProvider: existing.activeProvider,
            deduplicated: true,
          };
        }
      }
    }

    const jobId = `job-${nowFn()}-${++jobCounter}`;
    const job = {
      jobId,
      sessionId,
      seq,
      status: "pending",
      startedAt: nowFn(),
      activeProvider: "",
      result: null,
    };
    jobs.set(jobId, job);
    pruneJobs();

    // Run asynchronously so startSuggest returns immediately (<5ms), avoiding Host IPC timeouts.
    void suggest({
      ...params,
      _jobId: jobId,
      _onProvider: (provider) => {
        job.activeProvider = provider;
      },
    })
      .then((result) => {
        if (job.status === "pending") {
          job.status = "done";
          job.result = result;
        }
      })
      .catch((error) => {
        if (job.status === "pending") {
          job.status = "done";
          job.result = {
            ok: false,
            reason: "internal-error",
            message: error instanceof Error ? error.message : String(error),
          };
        }
      });

    return {
      status: "pending",
      jobId,
      activeProvider: job.activeProvider,
    };
  }

  function pollSuggest(params = {}) {
    const jobId = typeof params.jobId === "string" ? params.jobId.trim() : "";
    if (!jobId) return { status: "missing" };
    const job = jobs.get(jobId);
    if (!job) return { status: "missing" };
    if (job.status === "done") {
      return {
        status: "done",
        result: job.result,
      };
    }
    return {
      status: "pending",
      jobId,
      activeProvider: job.activeProvider,
      elapsedMs: Math.max(0, nowFn() - job.startedAt),
    };
  }

  async function startTestSuggest(params = {}) {
    const locale = typeof params.locale === "string" ? params.locale : "zh-CN";
    const isZh = locale.toLowerCase().startsWith("zh");
    return startSuggest({
      ...params,
      sessionId: "",
      seq: 0,
      forceRefresh: true,
      fallbackToHeuristics: false,
      count: 3,
      messages: isZh
        ? [
            { role: "user", text: "帮我优化登录接口的错误提示并补上单元测试" },
            { role: "tool", text: "edit_file (src/auth/login.ts)" },
            { role: "assistant", text: "已经完善了登录接口的错误码提示，并在 tests/login.test.ts 补充了 5 条单元测试。" },
          ]
        : [
            { role: "user", text: "Improve login error messages and add unit tests" },
            { role: "tool", text: "edit_file (src/auth/login.ts)" },
            { role: "assistant", text: "Updated login error messages and added 5 unit tests in tests/login.test.ts." },
          ],
    });
  }

  async function testSuggest(params = {}) {
    const locale = typeof params.locale === "string" ? params.locale : "zh-CN";
    const isZh = locale.toLowerCase().startsWith("zh");
    return suggest({
      ...params,
      sessionId: "",
      seq: 0,
      forceRefresh: true,
      fallbackToHeuristics: false,
      count: 3,
      messages: isZh
        ? [
            { role: "user", text: "帮我优化登录接口的错误提示并补上单元测试" },
            { role: "tool", text: "edit_file (src/auth/login.ts)" },
            { role: "assistant", text: "已经完善了登录接口的错误码提示，并在 tests/login.test.ts 补充了 5 条单元测试。" },
          ]
        : [
            { role: "user", text: "Improve login error messages and add unit tests" },
            { role: "tool", text: "edit_file (src/auth/login.ts)" },
            { role: "assistant", text: "Updated login error messages and added 5 unit tests in tests/login.test.ts." },
          ],
    });
  }

  function dispose() {
    disposed = true;
    cancelRuns({ reason: "dispose" });
    jobs.clear();
  }

  return {
    suggest,
    startSuggest,
    pollSuggest,
    startTestSuggest,
    getCached,
    clearCache,
    resetCooldowns,
    testSuggest,
    cancel: (params = {}) => {
      const jobId = params && typeof params.jobId === "string" ? params.jobId : "";
      const sessionId = params && typeof params.sessionId === "string" ? params.sessionId : "";
      return { cancelled: cancelRuns({ jobId, sessionId, reason: "client" }) };
    },
    probeProviders,
    dispose,
  };
}

export function activate(ctx) {
  const dataDir = ctx && typeof ctx.dataDir === "string" && ctx.dataDir.length > 0 ? ctx.dataDir : "";
  const engine = createSuggestionEngine({ dataDir });

  ctx.handle("suggest", async (params) => engine.suggest(params && typeof params === "object" ? params : {}));
  ctx.handle("startSuggest", async (params) => engine.startSuggest(params && typeof params === "object" ? params : {}));
  ctx.handle("pollSuggest", async (params) => engine.pollSuggest(params && typeof params === "object" ? params : {}));
  ctx.handle("startTestSuggest", async (params) => engine.startTestSuggest(params && typeof params === "object" ? params : {}));
  ctx.handle("getCached", async (params) => engine.getCached(params && typeof params === "object" ? params : {}));
  ctx.handle("clearCache", async () => engine.clearCache());
  ctx.handle("resetCooldowns", async () => engine.resetCooldowns());
  ctx.handle("testSuggest", async (params) => engine.testSuggest(params && typeof params === "object" ? params : {}));
  ctx.handle("cancel", async (params) => engine.cancel(params && typeof params === "object" ? params : {}));
  ctx.handle("probeProviders", async () => engine.probeProviders());

  return () => engine.dispose();
}
