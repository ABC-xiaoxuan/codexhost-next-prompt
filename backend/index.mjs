import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

const ALL_CLI_PROVIDERS = ["agy", "claude", "codex", "opencode", "gemini", "cursor-agent"];
const VALID_PROVIDERS = new Set(["follow", "local-http", ...ALL_CLI_PROVIDERS]);
const VALID_REPLY_STYLES = new Set(["auto", "concise", "detailed"]);
const VALID_FOCUS_INTENTS = new Set([
  "verify",
  "commit_release",
  "review_edge",
  "deep_dive",
  "alternatives",
  "next_action",
]);
const VALID_ROLES = new Set(["user", "assistant", "tool", "tool_error"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 1200;
const MAX_LAST_ASSISTANT_CHARS = 2200;
const MAX_TOTAL_CONTEXT_CHARS = 6500;
const MAX_SUGGESTION_CHARS = 160;
const MAX_CUSTOM_GUIDANCE_CHARS = 240;
const MAX_DRAFT_CHARS = 300;
const MAX_SELECTED_TEXT_CHARS = 800;
const MAX_CUSTOM_STEER_CHARS = 120;
const MAX_EXCLUDED_SUGGESTIONS = 8;
const MAX_WORKSPACE_PREFS = 40;
const GIT_PROBE_TIMEOUT_MS = 350;
const GIT_PROBE_CACHE_MS = 8_000;
const MAX_BUFFER_BYTES = 512 * 1024;
const MAX_DISK_CACHE_ENTRIES = 32;
const MAX_PINNED_PROMPTS = 12;
const MAX_MUTED_SESSIONS = 100;
const MAX_FEEDBACK_HISTORY = 60;
const MAX_RECENT_ERRORS = 5;
const MAX_CONCURRENT_JOBS = 2;
const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 60_000;
const PROVIDER_COOLDOWN_MS = 5 * 60_000;
const MODEL_OVERRIDE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/@#+-]{0,119}$/;
const DEFAULT_LOCAL_HTTP_URL = "http://127.0.0.1:11434/v1/chat/completions";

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

/**
 * Safely resolve Windows npm .cmd/.bat shims to direct `node <script.js>` invocations
 * without enabling a shell wrapper (avoids Node CVE-2024-27980 EINVAL & shell injection).
 */
export async function resolveWindowsCmdShim(cmdPath, { readFileFn = readFile, accessFn = isExecutable } = {}) {
  if (!cmdPath || !/\.(cmd|bat)$/i.test(cmdPath)) {
    return { binary: cmdPath, prefixArgs: [] };
  }
  try {
    const content = await readFileFn(cmdPath, "utf8");
    const cmdDir = dirname(cmdPath);
    const match = content.match(/"?(?:%dp0%|%~dp0)[\\/]*([^"\r\n]+?\.(?:m?js|cjs))"?/i);
    if (match?.[1]) {
      const relScript = match[1].replace(/\\/g, "/");
      const candidate = resolve(cmdDir, relScript);
      if (await accessFn(candidate)) {
        return { binary: process.execPath, prefixArgs: [candidate] };
      }
    }
  } catch {
    // Fall back to original path if shim parsing fails.
  }
  return { binary: cmdPath, prefixArgs: [] };
}

export function mapHarnessToProvider(harnessId = "") {
  const normalized = String(harnessId || "").toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("antigravity") || normalized === "agy" || normalized.startsWith("agy-")) {
    return "agy";
  }
  if (normalized.includes("claude")) return "claude";
  if (normalized.includes("codex") || normalized.includes("openai")) return "codex";
  if (normalized.includes("opencode")) return "opencode";
  if (normalized.includes("gemini")) return "gemini";
  if (normalized.includes("cursor")) return "cursor-agent";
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
    const entry = { role, text };
    if (typeof item.turn === "number" && Number.isFinite(item.turn) && item.turn > 0) {
      entry.turn = Math.trunc(item.turn);
    }
    filtered.push(entry);
  }
  // Layered sampling: preserve up to `limit` user/assistant dialogue turns so bursts of
  // tool calls can never evict the user's actual request from the context window.
  const dialogIndices = [];
  for (let i = 0; i < filtered.length; i++) {
    if (filtered[i].role === "user" || filtered[i].role === "assistant") {
      dialogIndices.push(i);
    }
  }
  let sliced;
  if (dialogIndices.length > 0) {
    const keepDialogSet = new Set(dialogIndices.slice(-limit));
    const earliestDialogIdx = dialogIndices[Math.max(0, dialogIndices.length - limit)];
    const toolIndices = [];
    const seenToolKeys = new Set();
    for (let i = filtered.length - 1; i >= earliestDialogIdx; i--) {
      const item = filtered[i];
      if (item.role !== "tool" && item.role !== "tool_error") continue;
      const key = `${item.role}:${item.text.slice(0, 80).toLowerCase()}`;
      if (seenToolKeys.has(key)) continue;
      seenToolKeys.add(key);
      toolIndices.push(i);
      if (toolIndices.length >= 6) break;
    }
    const keepSet = new Set([...keepDialogSet, ...toolIndices]);
    sliced = filtered.filter((_, idx) => keepSet.has(idx));
  } else {
    sliced = filtered.slice(-limit);
  }

  const result = [];
  let remaining = MAX_TOTAL_CONTEXT_CHARS;

  for (let i = sliced.length - 1; i >= 0; i--) {
    const item = sliced[i];
    const isLatestAssistant = i === sliced.length - 1 && item.role === "assistant";
    const perLimit = isLatestAssistant
      ? MAX_LAST_ASSISTANT_CHARS
      : item.role === "tool"
        ? 220
        : item.role === "tool_error"
          ? 380
          : MAX_MESSAGE_CHARS;
    const budget = Math.min(perLimit, remaining);
    if (budget < 80) break;
    const text = clampTextKeepEnds(item.text, budget);
    remaining -= text.length;
    const out = { role: item.role, text };
    if (item.turn) out.turn = item.turn;
    result.unshift(out);
  }
  return result;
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
 * Stable content-based turn fingerprint independent of CodexHost's ephemeral in-memory `seq`
 * (which resets to 2^40 on host restarts, page reloads, or idle view evictions).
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

export function classifyPromptIntent(text) {
  const s = String(text || "").trim();
  if (!s) return "general";
  if (/(?:git\s+commit|commit|push|release|发版|发布|打\s*tag|同步市场|\bpr\b|pull request)/i.test(s)) {
    return "commit_release";
  }
  if (/(?:测试|单测|验证|跑一下|vitest|jest|pytest|npm test|lint|build|打包|构建|编译|\bci\b|run tests?|verify)/i.test(s)) {
    return "verify";
  }
  if (/(?:边界|细节|代码细节|review|diff|风险|排查|漏洞|性能分析|检查|edge cases?|audit)/i.test(s)) {
    return "review_edge";
  }
  if (/(?:解释|原因|总结|文档|readme|日报|notion|梳理|说明|explain|summarize|docs?)/i.test(s)) {
    return "explain_doc";
  }
  if (/^(?:按「|选\s*[1-4A-D]|方案|option\s+[A-D]|go with:)/i.test(s)) {
    return "select_choice";
  }
  if (/(?:继续|推进|实现|修复|修改|加上|补上|重构|优化|开始|fix|implement|continue|proceed|refactor|optimize|add\b)/i.test(s)) {
    return "implement";
  }
  return "general";
}

function sanitizeFeedbackSample(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length < 2 || cleaned.length > 48) return "";
  // Never persist anything resembling an API key, token, URL, or secret path.
  if (/(?:https?:\/\/|sk-[a-zA-Z0-9]{10,}|ghp_[a-zA-Z0-9]{10,}|bearer\s+|password|secret|token\s*[:=])/i.test(cleaned)) {
    return "";
  }
  return cleaned;
}

function stripFencedCodeBlocks(text) {
  if (typeof text !== "string") return "";
  return text.replace(/```[\s\S]*?(?:```|$)/g, "\n");
}

export function extractTrailingQuestion(assistantText) {
  if (typeof assistantText !== "string" || !assistantText.trim()) return "";
  const tail = stripFencedCodeBlocks(assistantText).slice(-500).trim();
  const lines = tail.split(/\r?\n/).map((l) => cleanChoiceText(l)).filter(Boolean);
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) {
    const line = lines[i];
    if (/[?？]\s*$/.test(line) && line.length >= 4 && line.length <= 130) {
      return line;
    }
  }
  return "";
}

export function extractPendingOffers(assistantText) {
  if (typeof assistantText !== "string" || !assistantText.trim()) return [];
  const tail = stripFencedCodeBlocks(assistantText).slice(-700);
  const offers = [];
  const patterns = [
    /(?:如果你需要|如果需要|需要的话|要不要|也可以|下一步可以|接下来可以)[，,：:\s]*(?:我(?:可以|帮你|顺便|直接)?|直接)?([^。\n！？!?]{4,44})/g,
    /(?:would you like me to|i can also|next,? we can|shall i)\s+([^.\n!?]{4,64})/gi,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(tail)) !== null && offers.length < 2) {
      const cleaned = cleanChoiceText(match[1]).replace(/^(?:帮你|为你|顺便|去)\s*/, "").trim();
      if (cleaned.length >= 4 && !offers.includes(cleaned)) {
        offers.push(cleaned);
      }
    }
  }
  return offers;
}

export function sanitizeDraftText(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\r\n/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_DRAFT_CHARS);
}

export function sanitizeSelectedText(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_SELECTED_TEXT_CHARS);
}

export function sanitizeCustomSteer(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_CUSTOM_STEER_CHARS);
}

export function parseGitStatusPorcelain(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const lines = stdout.replace(/\r\n/g, "\n").split("\n").filter(Boolean);
  if (lines.length === 0) return null;

  let branch = "";
  let ahead = 0;
  let behind = 0;
  let dirtyCount = 0;
  let untrackedCount = 0;
  let conflictCount = 0;
  const changedFiles = [];
  const seenFiles = new Set();

  for (const line of lines) {
    if (line.startsWith("## ")) {
      const header = line.slice(3).trim();
      const branchPart = header.split("...")[0].replace(/^No commits yet on\s+/i, "").trim();
      if (branchPart && !branchPart.startsWith("HEAD")) branch = branchPart.slice(0, 60);
      const aheadMatch = header.match(/\bahead\s+(\d+)/i);
      const behindMatch = header.match(/\bbehind\s+(\d+)/i);
      if (aheadMatch) ahead = Number(aheadMatch[1]) || 0;
      if (behindMatch) behind = Number(behindMatch[1]) || 0;
      continue;
    }
    if (line.length < 3) continue;
    const x = line[0];
    const y = line[1];
    const filePath = line.slice(3).trim().split(" -> ").pop().replace(/^"|"$/g, "").trim();
    if (x === "?" && y === "?") {
      untrackedCount += 1;
      dirtyCount += 1;
    } else if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) {
      conflictCount += 1;
      dirtyCount += 1;
    } else {
      dirtyCount += 1;
    }
    if (filePath && !seenFiles.has(filePath) && changedFiles.length < 5) {
      seenFiles.add(filePath);
      changedFiles.push(shortTargetLabel(filePath));
    }
  }

  return {
    branch,
    ahead,
    behind,
    dirtyCount,
    untrackedCount,
    conflictCount,
    changedFiles,
    isClean: dirtyCount === 0,
  };
}

/**
 * Incrementally extract completed string entries from a partial JSON stream
 * shaped like `{"suggestions": ["first item", "second...` so the UI can show
 * suggestion #1 the instant it finishes streaming.
 */
export function extractPartialSuggestionsFromJsonStream(rawText, count = 3) {
  if (typeof rawText !== "string" || rawText.length < 8) return [];
  const maxItems = Math.max(1, Math.min(3, Number(count) || 3));
  const keyMatch = /"suggestions"\s*:\s*\[/i.exec(rawText);
  if (!keyMatch) return [];
  let i = keyMatch.index + keyMatch[0].length;
  const n = rawText.length;
  const items = [];

  while (i < n && items.length < maxItems) {
    while (i < n && /[\s,]/.test(rawText[i])) i += 1;
    if (i >= n || rawText[i] === "]") break;
    if (rawText[i] !== '"') break;
    let j = i + 1;
    let escaped = false;
    let closed = false;
    while (j < n) {
      const ch = rawText[j];
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        closed = true;
        break;
      }
      j += 1;
    }
    if (!closed) break;
    const rawJsonStr = rawText.slice(i, j + 1);
    try {
      const parsed = JSON.parse(rawJsonStr);
      if (typeof parsed === "string" && parsed.trim().length >= 2) {
        items.push(parsed);
      }
    } catch {
      // Ignore malformed partial escape
    }
    i = j + 1;
  }
  return normalizeSuggestionList(items, maxItems);
}

export function sanitizeExcludeSuggestions(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_SUGGESTION_CHARS);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_EXCLUDED_SUGGESTIONS) break;
  }
  return out;
}

function normalizeDedupKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\s`'"“”‘’.,，。!！?？;；:：、\-—–()（）【】[\]]+/g, "");
}

function buildCharBigrams(normText) {
  const grams = new Set();
  for (let i = 0; i < normText.length - 1; i++) {
    grams.add(normText.slice(i, i + 2));
  }
  return grams;
}

function isTooSimilarSuggestion(keyA, keyB) {
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  const shorter = keyA.length <= keyB.length ? keyA : keyB;
  const longer = keyA.length > keyB.length ? keyA : keyB;
  if (shorter.length >= 8 && longer.includes(shorter) && shorter.length / longer.length >= 0.72) {
    return true;
  }
  if (shorter.length >= 8) {
    const gramsA = buildCharBigrams(keyA);
    const gramsB = buildCharBigrams(keyB);
    let overlap = 0;
    for (const g of gramsA) {
      if (gramsB.has(g)) overlap += 1;
    }
    const union = gramsA.size + gramsB.size - overlap;
    if (union > 0 && overlap / union >= 0.72) {
      return true;
    }
  }
  return false;
}

function filterExcludedSuggestions(suggestions, excludeList, maxItems) {
  if (!Array.isArray(suggestions) || suggestions.length === 0) return [];
  if (!Array.isArray(excludeList) || excludeList.length === 0) {
    return suggestions.slice(0, maxItems);
  }
  const excludedKeys = excludeList.map(normalizeDedupKey).filter(Boolean);
  const kept = suggestions.filter((item) => {
    const itemKey = normalizeDedupKey(item);
    return !excludedKeys.some((exKey) => isTooSimilarSuggestion(itemKey, exKey));
  });
  return (kept.length > 0 ? kept : suggestions).slice(0, maxItems);
}

function shortTargetLabel(rawPath) {
  const cleaned = String(rawPath || "").trim().replace(/^['"`]|['"`]$/g, "");
  if (!cleaned) return "";
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  if (parts.length >= 2) {
    const tail = `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    return tail.length <= 36 ? tail : parts[parts.length - 1].slice(0, 32);
  }
  return cleaned.slice(0, 36);
}

function extractMentionedTargets(messages) {
  const targets = [];
  const seen = new Set();
  const add = (raw) => {
    const label = shortTargetLabel(raw);
    if (!label || label.length < 2 || label.length > 36) return;
    if (/^(?:true|false|null|undefined|ok|yes|no|\d+(?:\.\d+)?|v?\d+\.\d+\.\d+)$/i.test(label)) return;
    if (/^https?:\/\//i.test(label)) return;
    const key = label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(label);
  };

  // Focus on the last 3 user/assistant messages for currently active symbols/files
  const recent = messages.filter((m) => m.role === "user" || m.role === "assistant").slice(-3).reverse();
  for (const msg of recent) {
    const text = msg.text.slice(-1600);
    // 1. Backticked files, identifiers, or short commands
    for (const match of text.matchAll(/`([^`\n]{2,48})`/g)) {
      const token = match[1].trim();
      if (!token || /\s{2,}/.test(token) || token.includes("\n")) continue;
      if (/^[a-zA-Z0-9_./:@-]{2,42}$/.test(token) || /\.[a-zA-Z0-9]{1,6}$/.test(token)) {
        add(token);
        if (targets.length >= 4) return targets;
      }
    }
    // 2. Explicit file paths with common extensions
    for (const match of text.matchAll(
      /\b([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.(?:mjs|cjs|js|jsx|ts|tsx|py|go|rs|java|css|scss|html|json|md|yml|yaml|sql|sh))\b/g,
    )) {
      add(match[1]);
      if (targets.length >= 4) return targets;
    }
  }
  return targets;
}

function extractOpenItems(assistantText) {
  if (typeof assistantText !== "string" || !assistantText.trim()) return [];
  const tail = stripFencedCodeBlocks(assistantText).slice(-900);
  const items = [];
  const patterns = [
    /(?:后续可以|接下来可以|还可以|待确认|待处理|未完成|暂未|遗留|需要注意)[：:，,\s]*([^。\n！？!?]{4,46})/g,
    /(?:todo|follow[- ]?up|next step|remaining|note that)[：:,\s]+([^.\n!?]{4,68})/gi,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(tail)) !== null && items.length < 2) {
      const cleaned = cleanChoiceText(match[1]).replace(/^(?:继续|去|再)\s*/, "").trim();
      if (cleaned.length >= 4 && !items.includes(cleaned)) {
        items.push(cleaned);
      }
    }
  }
  return items;
}

function extractErrorHint(toolErrors, lastAssistant) {
  const source = (toolErrors && toolErrors[0]) || "";
  if (source) {
    const codeMatch = source.match(/\b((?:Type|Reference|Syntax|Range)Error|ENOENT|EACCES|ECONNREFUSED|EINVAL|HTTP\s*\d{3}|40[134]|50[023]|exit code \d+)[^,\n]{0,28}/i);
    if (codeMatch) return codeMatch[0].trim().slice(0, 38);
    const firstPart = source.split(/[\r\n]/)[0].replace(/^[^:]+:\s*/, "").trim();
    if (firstPart.length >= 4) return firstPart.slice(0, 38);
  }
  const errMatch = String(lastAssistant || "").slice(-800).match(/\b((?:Type|Reference|Syntax|Range)Error|ENOENT|EACCES|HTTP\s*\d{3}|timeout|超时|报错|失败)[^。\n，,]{0,24}/i);
  return errMatch ? cleanChoiceText(errMatch[0]).slice(0, 38) : "";
}

export function isAuthErrorText(
  text,
  { includeNoProvider = false, includeEligibility = false } = {},
) {
  const s = String(text || "");
  if (!s.trim()) return false;
  if (
    /\b(?:not logged in|please log ?in|need to log ?in|must log ?in|log ?in (?:first|required|again|to continue)|no_credential|no credentials?|missing (?:api[_ -]?key|credentials?|auth(?:entication)?|token)|invalid (?:api[_ -]?key|credentials?|token|auth(?:entication)?)|api[_ -]?key (?:is )?(?:missing|required|not set|invalid)|unauthenticated|unauthorized|authentication (?:failed|required|error)|auth(?:entication)? failed|http\s*401|status(?:\s*code)?\s*[:=]?\s*401|401\s+unauthorized)\b/i.test(
      s,
    )
  ) {
    return true;
  }
  if (
    /(?:^|[\s(`'"])(?:\/login|(?:agy|claude|codex|gemini|cursor(?:-agent)?|opencode)\s+login)\b/i.test(
      s,
    )
  ) {
    return true;
  }
  if (includeNoProvider && /\bno provider\b/i.test(s)) return true;
  if (includeEligibility && /\beligibility\b/i.test(s)) return true;
  return false;
}

function sliceLatestTurnMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  let lastAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "assistant") {
      lastAssistantIdx = i;
      break;
    }
  }
  if (lastAssistantIdx < 0) return messages;
  const latestTurn = messages[lastAssistantIdx]?.turn;
  let startIdx = 0;
  if (typeof latestTurn === "number" && latestTurn > 0) {
    for (let i = lastAssistantIdx; i >= 0; i--) {
      const t = messages[i]?.turn;
      if (typeof t === "number" && t > 0 && t !== latestTurn) {
        startIdx = i + 1;
        break;
      }
    }
  } else {
    for (let i = lastAssistantIdx - 1; i >= 0; i--) {
      if (messages[i]?.role === "user") {
        startIdx = i;
        break;
      }
    }
  }
  return messages.slice(startIdx);
}

function hasActiveErrorSignal(assistantText) {
  if (typeof assistantText !== "string" || !assistantText.trim()) return false;
  const stripped = stripFencedCodeBlocks(assistantText).slice(-800);
  // Ignore negated/benign mentions like "没有报错", "0 失败", "异常处理", "错误提示", "排查思路".
  const cleaned = stripped
    .replace(
      /(?:没有|暂无|无|未(?:发现|出现|遇到)|零|0\s*个?|避免|防止|检查(?:下|一下)?有没有|确认有没有|不(?:会|再)?出现)(?:任何|新的)?(?:前端|控制台|线上|运行时)?(?:报错|异常|错误|失败|崩溃|告警)/g,
      " ",
    )
    .replace(/\b(?:no|zero|0|without|avoid|prevent|check(?:ing)?\s+for)\s+(?:new\s+|any\s+)?(?:errors?|exceptions?|failures?|crashes?)\b/gi, " ")
    .replace(/(?:异常处理|异常场景|异常情况|异常分支|异常兜底|异常告警|报错提示|错误提示|错误码提示|排查思路|排查流程|排查工具|排查日志|安全审查|代码审查)/g, " ");

  return /(?:出现(?:了)?(?:报错|异常|错误|崩溃)|报(?:了)?(?:个|如下)?错|触发(?:了)?(?:异常|报错)|抛出(?:了)?异常|发生(?:了)?(?:崩溃|异常|报错)|堆栈(?:信息|跟踪)?|失败原因(?:是|如下|为)|(?:构建|测试|单测|运行|执行|连接|请求|启动|编译|打包|校验|登录|认证|同步)失败|退出了?码\s*[1-9]|traceback|stack trace|unhandled exception|assertion\s+failure|failed with|exit code [1-9]|\bERR_[A-Z0-9_]+\b|\b(?:Type|Reference|Syntax|Range)Error\b|\bHTTP\s*[45]\d{2}\b)/i.test(
    cleaned,
  );
}

function isTurnResolvedCleanly(lastAssistant) {
  return /(?:已修复|已解决|已经修复|已经解决|修复完成|清理和同步完成|已全部通过|全部通过|已同步|已完成同步|fixed|resolved|all tests? passed)/i.test(
    String(lastAssistant || "").slice(-450),
  );
}

function refineSceneWithGitStatus(scene, gitStatus) {
  if (gitStatus && gitStatus.conflictCount > 0) {
    return "error_debug";
  }
  if (gitStatus && gitStatus.dirtyCount > 0 && scene === "general_qa") {
    return "code_change";
  }
  return scene;
}

export function detectConversationScene(messages, highlightsInput = null, gitStatus = null) {
  const highlights = highlightsInput || extractActivityHighlights(messages, { _skipScene: true });
  let lastAssistant = "";
  let lastUser = "";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!lastAssistant && messages[i].role === "assistant") lastAssistant = messages[i].text;
    if (!lastUser && messages[i].role === "user") lastUser = messages[i].text;
    if (lastAssistant && lastUser) break;
  }
  const combined = `${lastUser}\n${lastAssistant.slice(-1200)}`;
  const explicitChoices = extractExplicitChoices(lastAssistant);
  const unresolvedErrors = Array.isArray(highlights.unresolvedToolErrors)
    ? highlights.unresolvedToolErrors
    : highlights.toolErrors;

  let scene = "general_qa";
  if (
    unresolvedErrors.length > 0 ||
    (hasActiveErrorSignal(lastAssistant) && !highlights.alreadyTested && !isTurnResolvedCleanly(lastAssistant))
  ) {
    scene = "error_debug";
  } else if (
    explicitChoices.length >= 2 ||
    (Boolean(highlights.trailingQuestion) && /(?:方案|选项|倾向|选哪|拍板|确认|option|approach|which one|prefer)/i.test(lastAssistant.slice(-600)))
  ) {
    scene = "decision";
  } else {
    const hasCodeSignal =
      highlights.editedCode ||
      highlights.ranTests ||
      highlights.ranGitCommit ||
      highlights.touchedFiles.some((f) => /\.(?:mjs|cjs|js|jsx|ts|tsx|py|go|rs|java|css|scss|html|json|sql|sh)$/i.test(f)) ||
      /(?:已修改|已经修改|改完代码|写完代码|代码修改|已修复|已实现|单测|单元测试|重构|commit|diff|pull request|构建|打包|编译|npm test|vitest|pytest|implemented|fixed|refactored|unit tests?|(?:修改|修复|实现|重构|补上)[^。\n]{0,8}代码)/i.test(
        combined,
      );
    if (hasCodeSignal) {
      scene = "code_change";
    } else if (/(?:文档|readme|日报|周报|总结|报告|文案|公告|翻译|润色|归档|notion|obsidian|changelog|summary|article|draft|doc)/i.test(combined)) {
      scene = "docs_summary";
    } else if (/(?:方案|架构|设计|规划|思路|对比|权衡|流程图|拆解|选型|roadmap|architecture|design|proposal|trade-?offs?|strategy)/i.test(combined)) {
      scene = "planning_design";
    }
  }

  return refineSceneWithGitStatus(scene, gitStatus);
}

export function extractActivityHighlights(messages, opts = {}) {
  const latestTurnMessages = sliceLatestTurnMessages(messages);
  const touchedFiles = [];
  const seenFiles = new Set();
  const toolErrors = [];
  let ranTests = false;
  let editedCode = false;
  let ranGitCommit = false;
  let editToolCount = 0;
  let lastAssistant = "";
  let lastUserText = "";

  for (const msg of messages) {
    if (msg.role === "assistant") {
      lastAssistant = msg.text;
    } else if (msg.role === "user") {
      lastUserText = msg.text;
    }
  }

  // Scope tool activity & errors strictly to the latest turn so resolved errors or edits from
  // 3–5 turns ago never poison the current turn's scene detection or fallback templates.
  for (const msg of latestTurnMessages) {
    if (msg.role === "tool") {
      if (/(?:^|[\s_/.-])(edit|write|patch|create|update|replace|apply_patch)(?:$|[\s_/.(-])/i.test(msg.text)) {
        editedCode = true;
        editToolCount += 1;
      }
      if (/(?:^|[\s_/.-])(tests?|vitest|jest|pytest|cargo test|go test|npm test)(?:$|[\s_/.(-])/i.test(msg.text)) {
        ranTests = true;
      }
      if (/\bgit\s+(?:commit|push)\b/i.test(msg.text)) {
        ranGitCommit = true;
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

  const alreadyTested =
    ranTests ||
    /(?:\b\d+\/\d+\s*(?:全通过|全部通过|passed|passing)|单测.*通过|测试(?:全部)?通过|all tests? passed)/i.test(lastAssistant);
  const alreadyCommitted =
    ranGitCommit ||
    /(?:已提交|已推送|committed|pushed to|commit\s+`?[0-9a-f]{7}`?)/i.test(lastAssistant);
  const alreadyReleased =
    /(?:已发布|发布\s*`?v?\d+\.\d+|release\s+v?\d+\.\d+|同步(?:官方)?(?:插件)?市场)/i.test(lastAssistant);
  const alreadySummarized =
    /(?:改动总结|使用方式|总结如下|核心交付|summary of changes|how to use)/i.test(lastAssistant);
  const unresolvedToolErrors =
    toolErrors.length > 0 && (alreadyTested || (isTurnResolvedCleanly(lastAssistant) && !hasActiveErrorSignal(lastAssistant)))
      ? []
      : toolErrors;
  const trailingQuestion = extractTrailingQuestion(lastAssistant);
  const pendingOffers = extractPendingOffers(lastAssistant);
  const mentionedTargets = extractMentionedTargets(latestTurnMessages.length > 0 ? latestTurnMessages : messages);
  const openItems = extractOpenItems(lastAssistant);
  const errorHint = unresolvedToolErrors.length > 0 || hasActiveErrorSignal(lastAssistant)
    ? extractErrorHint(unresolvedToolErrors, lastAssistant)
    : "";

  const highlights = {
    touchedFiles,
    mentionedTargets,
    toolErrors,
    unresolvedToolErrors,
    errorHint,
    openItems,
    lastUserText,
    ranTests,
    editedCode,
    ranGitCommit,
    editToolCount,
    alreadyTested,
    alreadyCommitted,
    alreadyReleased,
    alreadySummarized,
    trailingQuestion,
    pendingOffers,
    scene: "general_qa",
  };
  if (!opts._skipScene) {
    highlights.scene = detectConversationScene(messages, highlights);
  }
  return highlights;
}

function cleanChoiceText(raw) {
  return String(raw || "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[：:]\s*$/, "");
}

/**
 * Extract explicit decision choices from the tail of an assistant's response
 * (e.g. "1. Option A / 2. Option B", "A. ... / B. ...", or "方案一：... / 方案二：...").
 */
export function extractExplicitChoices(assistantText) {
  if (typeof assistantText !== "string" || !assistantText.trim()) return [];
  const tail = stripFencedCodeBlocks(assistantText).slice(-1500);
  const lines = tail.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  const groups = {
    numbered: [],
    lettered: [],
    plan: [],
  };

  for (const line of lines) {
    // Strip optional leading markdown headings, bullets, or blockquotes
    const stripped = line.replace(/^(?:[-*•>]+\s*|#{1,4}\s+)+/, "").trim();
    if (!stripped || stripped.length > 180) continue;
    // Skip markdown table rows and diagram edges/nodes
    if (/^\|/.test(stripped) || /-->|==>|<--/.test(stripped)) continue;

    const planMatch = stripped.match(/^(?:\*\*)?(?:方案|选项|策略|方式)\s*([1-4一二三四ABCD])(?:\*\*)?\s*[：:.)、-]\s*(.+)$/i);
    if (planMatch) {
      const label = cleanChoiceText(planMatch[2]);
      if (label.length >= 2) {
        groups.plan.push({ key: planMatch[1], label });
      }
      continue;
    }

    const letterMatch = stripped.match(/^(?:\*\*)?(?:Option\s+([A-D])(?:\*\*)?\s*[.)：:-]?|([A-D])(?:\*\*)?\s*[.)：:、-])\s+(.+)$/);
    if (letterMatch) {
      const key = letterMatch[1] || letterMatch[2];
      const label = cleanChoiceText(letterMatch[3]);
      if (label.length >= 2 && !/^-->|^->/.test(label)) {
        groups.lettered.push({ key, label });
      }
      continue;
    }

    const numMatch = stripped.match(/^(?:\*\*)?([1-4])[.)、]?(\*\*)?\s*[.)、：:-]?\s*(.+)$/);
    if (numMatch && /(?:\*\*|[.)、：:-])/.test(stripped.slice(0, 6))) {
      const label = cleanChoiceText(numMatch[3]);
      // Skip obvious headings, pure URLs, or status summary items
      if (label.length >= 2 && !/^https?:\/\//i.test(label) && !/^(?:Git\s+提交|状态说明|验证结果|影响面)/i.test(label)) {
        groups.numbered.push({ key: numMatch[1], label });
      }
    }
  }

  // Prefer explicit plan/option lists first, then lettered options, then numbered lists (when asking/offering choices).
  const tailEnd = tail.slice(-500);
  const hasExplicitQuestion = /[?？]/.test(tailEnd);
  const hasChoiceLanguage =
    /(?:哪[个种一]|倾向|想选|更偏好|优先选|选择哪个|which\s+(?:option|one|approach)|prefer|choose\s+(?:between|one)|would you like)/i.test(tail);
  const looksLikeCompletedSummary =
    /(?:改动总结|核心交付|已完成|本次(?:修复|改动|完善)|changelog|summary of changes)/i.test(tail) &&
    !hasExplicitQuestion;
  const numberedLookCompleted =
    groups.numbered.length > 0 &&
    groups.numbered.filter((item) => /^(?:已|修复了|新增了|完成了|补齐了|fixed|added|updated|completed)/i.test(item.label)).length >=
      Math.ceil(groups.numbered.length / 2);

  let picked = [];
  if (groups.plan.length >= 2) {
    picked = groups.plan.slice(0, 3);
  } else if (groups.lettered.length >= 2) {
    picked = groups.lettered.slice(0, 3);
  } else if (
    groups.numbered.length >= 2 &&
    groups.numbered.length <= 4 &&
    (hasExplicitQuestion || hasChoiceLanguage) &&
    !looksLikeCompletedSummary &&
    !numberedLookCompleted
  ) {
    picked = groups.numbered.slice(0, 3);
  }

  return picked.map((item) => {
    // Keep concise headline part before long parenthetical/dash explanation
    const concise = item.label.split(/\s+[—–-]{1,2}\s+|(?<=[。！？；])\s*/)[0].trim() || item.label;
    const clipped = concise.length > 48 ? `${concise.slice(0, 47).trim()}…` : concise;
    return { key: item.key, label: clipped };
  });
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
  workspaceGuidance = "",
  learnedHint = "",
  focusIntent = "",
  customSteer = "",
  workspaceContext = null,
  gitStatus = null,
  excludeSuggestions = [],
  draftText = "",
  selectedText = "",
  forceRefresh = false,
}) {
  const clampedCount = Math.max(1, Math.min(3, Number(count) || 3));
  const style = VALID_REPLY_STYLES.has(replyStyle) ? replyStyle : "auto";
  const globalGuidance = sanitizeCustomGuidance(customGuidance);
  const projectGuidance = sanitizeCustomGuidance(workspaceGuidance);
  const guidance = [projectGuidance, globalGuidance].filter(Boolean).join(" | ").slice(0, MAX_CUSTOM_GUIDANCE_CHARS * 2);
  const validFocus = VALID_FOCUS_INTENTS.has(focusIntent) ? focusIntent : "";
  const steer = sanitizeCustomSteer(customSteer);
  const cleanedDraft = sanitizeDraftText(draftText);
  const cleanedSelection = cleanedDraft ? "" : sanitizeSelectedText(selectedText);
  const excluded = sanitizeExcludeSuggestions(excludeSuggestions);

  const focusRule =
    validFocus === "verify"
      ? "- DIRECTION OVERRIDE: Focus ALL suggestions strictly on testing, verification, build/lint checks, or regression validation for the recent work."
      : validFocus === "commit_release"
        ? "- DIRECTION OVERRIDE: Focus ALL suggestions strictly on wrapping up: git commit/push, changelog/release packaging, deployment, or syncing engineering notes."
        : validFocus === "review_edge"
          ? "- DIRECTION OVERRIDE: Focus ALL suggestions strictly on deep review, edge cases, race conditions, error handling, security, or targeted optimization."
          : validFocus === "deep_dive"
            ? "- DIRECTION OVERRIDE: Focus ALL suggestions on digging deeper into specifics, root mechanics, concrete examples, or detailed design breakdown of the current topic."
            : validFocus === "alternatives"
              ? "- DIRECTION OVERRIDE: Focus ALL suggestions on alternative angles, simpler approaches, trade-off comparisons, or challenging current assumptions."
              : validFocus === "next_action"
                ? "- DIRECTION OVERRIDE: Focus ALL suggestions on converging to a concrete decision, actionable step-by-step plan, or final deliverable."
                : "";
  const steerRule = steer
    ? `- ONE-OFF USER STEERING OVERRIDE: Follow this exact user-specified direction for ALL suggestions: "${steer}".`
    : "";
  const styleRule =
    style === "concise"
      ? "- Keep each suggestion ultra-concise (3–12 words or 4–16 Chinese characters), punchy and direct."
      : style === "detailed"
        ? "- Make each suggestion a clear, specific engineering instruction (8–28 words or 10–34 Chinese characters) naming the exact target or check."
        : "- Mirror the user's natural phrasing length and tone from earlier turns (roughly 4–24 words or 6–28 Chinese characters). Avoid stiff filler like '好的，谢谢你，请你帮我…'.";

  let lastAssistant = "";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistant = messages[i].text;
      break;
    }
  }
  const explicitChoices = extractExplicitChoices(lastAssistant);

  const highlights = extractActivityHighlights(messages);
  const scene = refineSceneWithGitStatus(highlights.scene, gitStatus);

  const completedActions = [];
  if (highlights.alreadyTested) completedActions.push("tests already passed");
  if (highlights.alreadyCommitted || (gitStatus && gitStatus.isClean && gitStatus.ahead === 0)) {
    completedActions.push("git workspace is clean / already committed");
  }
  if (highlights.alreadyReleased) completedActions.push("already released/published");
  if (highlights.alreadySummarized) completedActions.push("already summarized changes");

  const sceneRule =
    scene === "error_debug"
      ? "- Scene: Error debugging. Ground each suggestion in the concrete failure/stack/cause from the transcript (e.g., reproducing, isolating a specific cause, applying a targeted fix, or checking an alternative path)."
      : scene === "decision"
        ? "- Scene: Decision / option selection. Focus on choosing a concrete option, adding a constraint/condition to a proposal, or probing a specific trade-off."
        : scene === "code_change"
          ? "- Scene: Active code changes. Anchor suggestions in the concrete files, features, or unresolved items discussed—do NOT mechanically output generic 'run tests / check edge cases / git commit' when specific feature follow-ups exist."
          : scene === "planning_design"
            ? "- Scene: Architecture / planning discussion (no code edits yet). Focus on refining specific design modules, questioning assumptions, comparing trade-offs, or confirming scope before implementation. Do NOT suggest git commit or running unit tests."
            : scene === "docs_summary"
              ? "- Scene: Documentation / writing / summary. Focus on audience, structure, missing sections, tone, examples, or concrete edits to the draft. Do NOT suggest git commit or running unit tests unless explicitly mentioned."
              : "- Scene: General Q&A / exploration. Follow the specific subject matter naturally (deeper follow-up, concrete example, comparison, or practical application). NEVER suggest unrelated coding clichés like 'run tests' or 'git commit'.";

  const systemPrompt = cleanedDraft
    ? [
        "You complete and refine a user's partial draft message in an ongoing AI conversation.",
        `Return ONLY valid JSON matching {"suggestions": string[]} with 1 to ${clampedCount} complete, ready-to-send user messages.`,
        "Rules:",
        "- Keep the user's core intent and starting direction from their partial draft; expand, finish, or sharpen it using exact context from the conversation.",
        "- Match the draft's language and natural phrasing style.",
        styleRule,
        ...(focusRule ? [focusRule] : []),
        ...(steerRule ? [steerRule] : []),
        ...(guidance ? [`- User preference hint: ${guidance}`] : []),
        "- Give distinct useful completions: (1) the most natural direct continuation of the draft, (2) a sharper version anchored to specific entities/files/details from the transcript, (3) an alternative phrasing with an added constraint, example, or verification step.",
        ...(excluded.length > 0
          ? [`- Do NOT repeat or closely paraphrase these already-shown candidates: ${excluded.map((s) => `"${s}"`).join(" | ")}.`]
          : []),
        "- Do NOT include numbering, bullet prefixes, markdown fences, or explanations.",
        "- Do NOT invent file paths, commands, or facts not supported by the transcript.",
      ].join("\n")
    : cleanedSelection
      ? [
          "You predict the user's most likely follow-up messages focused specifically on an excerpt the user highlighted in the conversation.",
          `Return ONLY valid JSON matching {"suggestions": string[]} with 1 to ${clampedCount} concise, ready-to-send user messages.`,
          "Rules:",
          "- Write strictly from the USER's perspective and anchor EVERY suggestion directly to the highlighted excerpt.",
          "- Match the conversation language automatically.",
          styleRule,
          ...(focusRule ? [focusRule] : []),
          ...(steerRule ? [steerRule] : []),
          ...(guidance ? [`- User preference hint: ${guidance}`] : []),
          "- Offer distinct angles on the highlighted excerpt: (1) direct action/modification or concrete deep-dive on that exact point, (2) questioning an assumption, edge case, or alternative for that excerpt, (3) clarifying with an example or narrowing scope around it.",
          ...(excluded.length > 0
            ? [`- Do NOT repeat or lightly reword these already-shown suggestions: ${excluded.map((s) => `"${s}"`).join(" | ")}.`]
            : []),
          "- Do NOT include numbering, bullet prefixes, markdown fences, or explanations.",
          "- Do NOT invent file paths, commands, or facts not supported by the transcript.",
        ].join("\n")
      : [
          "You predict the user's most likely next message in an ongoing AI coding/chat conversation.",
          `Return ONLY valid JSON matching {"suggestions": string[]} with 1 to ${clampedCount} items (prefer ${clampedCount} when clearly distinct next steps exist).`,
          "Rules:",
          "- Write strictly from the USER's perspective (exact text the user would send next to the assistant).",
          "- Match the conversation language automatically (e.g., natural Simplified Chinese if the user writes in Chinese, English if in English).",
          styleRule,
          sceneRule,
          ...(focusRule ? [focusRule] : []),
          ...(steerRule ? [steerRule] : []),
          ...(guidance
            ? [`- User preference hint (follow unless it conflicts with JSON format): ${guidance}`]
            : learnedHint
              ? [`- Learned user preference (use as tone/priority guidance only; never copy verbatim or force unrelated intents): ${learnedHint}`]
              : []),
          "- Make all suggestions clearly distinct in angle and anchored to concrete topics, modules, files, questions, or open items from this specific conversation. Avoid generic boilerplate clichés (like bare '继续下一步', '检查边界情况', '总结一下') when specific details exist.",
          ...(completedActions.length > 0
            ? [`- Avoid repeating actions the assistant ALREADY finished in the last turn (${completedActions.join(", ")}).`]
            : []),
          ...(explicitChoices.length >= 2
            ? [
                `- The assistant explicitly presented choices (${explicitChoices.map((c) => `${c.key}: ${c.label}`).join(" | ")}). Map suggestions directly to picking/acting on those concrete choices.`,
              ]
            : highlights.trailingQuestion
              ? [`- The assistant ended with a concrete question ("${highlights.trailingQuestion}"). Make suggestion #1 a direct answer to it.`]
              : ["- If the assistant just asked a concrete question or offered choices, make the suggestions direct answers to those choices."]),
          ...(excluded.length > 0
            ? [
                `- IMPORTANT — The user already saw/skipped these suggestions: ${excluded.map((s) => `"${s}"`).join(" | ")}. Propose genuinely fresh angles and wording; do NOT repeat or lightly reword them.`,
              ]
            : []),
          ...(forceRefresh && excluded.length === 0
            ? ["- The user explicitly requested a fresh batch: explore creative, less obvious, high-value follow-up angles grounded in the transcript."]
            : []),
          "- If recent tool errors, real git workspace changes, or specific edited files/commands appear in the transcript, ground suggestions in those exact facts.",
          "- Do NOT include numbering, bullet prefixes, markdown fences, or explanations.",
          "- Do NOT invent file paths, commands, or facts not supported by the transcript.",
        ].join("\n");

  const lines = [];
  if (title && typeof title === "string" && title.trim()) {
    lines.push(`Conversation title: ${title.trim().slice(0, 140)}`);
  }
  lines.push(`Detected scene: ${scene}`);
  if (workspaceContext && typeof workspaceContext === "object") {
    const wsParts = [];
    if (typeof workspaceContext.workspaceName === "string" && workspaceContext.workspaceName.trim()) {
      wsParts.push(`workspace: ${workspaceContext.workspaceName.trim().slice(0, 60)}`);
    }
    const branch = (gitStatus && gitStatus.branch) || workspaceContext.gitBranch;
    if (typeof branch === "string" && branch.trim()) {
      wsParts.push(`branch: ${branch.trim().slice(0, 60)}`);
    }
    if (wsParts.length > 0) lines.push(`Workspace context: ${wsParts.join(", ")}`);
  }
  if (gitStatus) {
    const gitParts = [];
    if (gitStatus.conflictCount > 0) {
      gitParts.push(`${gitStatus.conflictCount} merge conflict(s)`);
    }
    if (gitStatus.isClean) {
      gitParts.push("working tree clean");
    } else {
      gitParts.push(
        `${gitStatus.dirtyCount} uncommitted change(s)${gitStatus.changedFiles.length > 0 ? ` (${gitStatus.changedFiles.join(", ")})` : ""}`,
      );
    }
    if (gitStatus.ahead > 0) gitParts.push(`${gitStatus.ahead} unpushed commit(s)`);
    if (gitStatus.behind > 0) gitParts.push(`${gitStatus.behind} commit(s) behind upstream`);
    lines.push(`Live git status: ${gitParts.join(", ")}`);
  }
  if (locale && typeof locale === "string" && locale.trim()) {
    lines.push(`UI locale hint (only use if conversation language is ambiguous): ${locale.trim().slice(0, 20)}`);
  }
  if (
    highlights.touchedFiles.length > 0 ||
    highlights.mentionedTargets.length > 0 ||
    highlights.unresolvedToolErrors.length > 0 ||
    highlights.editedCode ||
    highlights.pendingOffers.length > 0 ||
    highlights.openItems.length > 0
  ) {
    const summaryParts = [];
    if (highlights.touchedFiles.length > 0) {
      summaryParts.push(`touched files: ${highlights.touchedFiles.join(", ")}`);
    }
    if (highlights.mentionedTargets.length > 0) {
      summaryParts.push(`key entities: ${highlights.mentionedTargets.join(", ")}`);
    }
    if (highlights.editedCode || completedActions.length > 0) {
      summaryParts.push(
        `code edits: ${highlights.editToolCount}, tests passed: ${highlights.alreadyTested ? "yes" : "no"}, committed: ${highlights.alreadyCommitted ? "yes" : "no"}${highlights.alreadyReleased ? ", released: yes" : ""}`,
      );
    }
    if (highlights.pendingOffers.length > 0) {
      summaryParts.push(`assistant offered: ${highlights.pendingOffers.join(" | ")}`);
    }
    if (highlights.openItems.length > 0) {
      summaryParts.push(`open items: ${highlights.openItems.join(" | ")}`);
    }
    if (highlights.unresolvedToolErrors.length > 0) {
      summaryParts.push(`recent errors: ${highlights.unresolvedToolErrors.join(" | ")}`);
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
  if (cleanedDraft) {
    lines.push(`User's current partial draft in composer: "${cleanedDraft}"`);
    lines.push(`Complete/refine this draft into up to ${clampedCount} ready-to-send prompts as JSON {"suggestions": [...]}.`);
  } else if (cleanedSelection) {
    lines.push(`User highlighted excerpt from the conversation:\n"""\n${cleanedSelection}\n"""`);
    lines.push(`Generate up to ${clampedCount} concise follow-up prompts specifically targeting this highlighted excerpt as JSON {"suggestions": [...]}.`);
  } else {
    lines.push(`Generate up to ${clampedCount} concise, context-specific next user prompts as JSON {"suggestions": [...]}.`);
  }

  return {
    systemPrompt,
    userPrompt: lines.join("\n"),
    scene,
  };
}

function detectChineseConversation(messages, locale = "", draftText = "") {
  let cjkCount = 0;
  let latinCount = 0;
  const checkText = (txt) => {
    const cjk = txt.match(/[\u4e00-\u9fff]/g);
    const latin = txt.match(/[a-zA-Z]{2,}/g);
    cjkCount += cjk ? cjk.length : 0;
    latinCount += latin ? latin.length : 0;
  };
  if (draftText) checkText(draftText);
  if (cjkCount >= 2) return true;
  for (const msg of messages) {
    if (msg.role !== "user" && msg.role !== "assistant") continue;
    checkText(msg.text);
  }
  if (cjkCount >= 4) return true;
  if (latinCount >= 6 && cjkCount === 0) return false;
  return String(locale || "").toLowerCase().startsWith("zh");
}

/**
 * Determine whether local heuristic preview is concretely grounded in explicit turn choices,
 * pending assistant offers, unresolved latest-turn errors, or explicit user input — avoiding
 * flashing generic boilerplate templates for 15+ seconds while the real AI CLI is running.
 */
export function isGroundedPreviewContext({
  messages,
  draftText = "",
  selectedText = "",
  customSteer = "",
  gitStatus = null,
} = {}) {
  if (sanitizeDraftText(draftText) || sanitizeSelectedText(selectedText) || sanitizeCustomSteer(customSteer)) {
    return true;
  }
  if (gitStatus && gitStatus.conflictCount > 0) return true;
  if (!Array.isArray(messages) || messages.length === 0) return false;
  let lastAssistant = "";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "assistant") {
      lastAssistant = messages[i].text || "";
      break;
    }
  }
  if (!lastAssistant.trim()) return false;
  const explicitChoices = extractExplicitChoices(lastAssistant);
  if (explicitChoices.length >= 2) return true;
  const highlights = extractActivityHighlights(messages);
  if (highlights.unresolvedToolErrors.length > 0) return true;
  if (highlights.pendingOffers.length > 0 && Boolean(highlights.trailingQuestion)) return true;
  return false;
}

/**
 * Context-grounded local suggestions used both for instant progressive previews
 * and for offline/timeout fallback when `fallbackToHeuristics` is enabled.
 */
export function generateHeuristicSuggestions({
  messages,
  count = 3,
  locale = "",
  intentWeights = null,
  focusIntent = "",
  customSteer = "",
  excludeSuggestions = [],
  draftText = "",
  selectedText = "",
  gitStatus = null,
}) {
  const maxItems = Math.max(1, Math.min(3, Number(count) || 3));
  const cleanedDraft = sanitizeDraftText(draftText);
  const cleanedSelection = cleanedDraft ? "" : sanitizeSelectedText(selectedText);
  const steer = sanitizeCustomSteer(customSteer);
  const excluded = sanitizeExcludeSuggestions(excludeSuggestions);
  const isZh = detectChineseConversation(messages, locale, cleanedDraft || cleanedSelection || steer);
  const highlights = extractActivityHighlights(messages);
  const validFocus = VALID_FOCUS_INTENTS.has(focusIntent) ? focusIntent : "";

  const primaryTarget =
    (gitStatus?.changedFiles?.[0] || "") ||
    (highlights.touchedFiles[0] ? shortTargetLabel(highlights.touchedFiles[0]) : "") ||
    highlights.mentionedTargets[0] ||
    "";
  const secondaryTarget =
    (gitStatus?.changedFiles?.[1] || "") ||
    (highlights.touchedFiles[1] ? shortTargetLabel(highlights.touchedFiles[1]) : "") ||
    highlights.mentionedTargets.find((t) => t !== primaryTarget) ||
    "";

  if (cleanedDraft) {
    const draftBase = cleanedDraft.replace(/[，,。.\s]+$/, "");
    const draftCandidates = isZh
      ? [
          primaryTarget
            ? `${draftBase}，重点结合 ${primaryTarget} 的具体逻辑一起处理`
            : `${draftBase}，顺便给出具体的执行步骤`,
          `${draftBase}，并说明可能影响的边界情况`,
          highlights.scene === "code_change" || highlights.scene === "error_debug"
            ? `${draftBase}，改完后顺便跑下验证确认没回退`
            : `${draftBase}，顺便对比一下有没有更简洁的做法`,
        ]
      : [
          primaryTarget
            ? `${draftBase}, specifically grounded in ${primaryTarget}`
            : `${draftBase}, with concrete steps and details`,
          `${draftBase}, and call out any edge cases or trade-offs`,
          highlights.scene === "code_change" || highlights.scene === "error_debug"
            ? `${draftBase}, then verify there are no regressions`
            : `${draftBase}, and compare any simpler alternatives`,
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(draftCandidates, 6), excluded, maxItems);
  }

  if (cleanedSelection) {
    const snippet = cleanedSelection.replace(/\s+/g, " ").trim();
    const shortSnippet = snippet.length > 26 ? `${snippet.slice(0, 25).trim()}…` : snippet;
    const selCandidates = isZh
      ? [
          `针对「${shortSnippet}」这部分，再详细展开讲讲具体实现和细节`,
          `把「${shortSnippet}」这里优化一下，有没有更稳妥的做法？`,
          `关于「${shortSnippet}」，举个具体例子或边界场景说明一下`,
          `先只聚焦「${shortSnippet}」这一块，帮我直接改完并验证`,
        ]
      : [
          `Dig deeper into "${shortSnippet}" with exact mechanics and details`,
          `Refine "${shortSnippet}" — is there a cleaner or safer approach?`,
          `Walk through a concrete example or edge case for "${shortSnippet}"`,
          `Focus specifically on "${shortSnippet}" and apply the change first`,
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(selCandidates, 6), excluded, maxItems);
  }

  if (steer) {
    const steerCandidates = isZh
      ? [
          primaryTarget
            ? `结合 ${primaryTarget}，按「${steer}」的方向重新调整并给出具体方案`
            : `按「${steer}」的方向重新梳理一下具体方案`,
          `从「${steer}」的角度检查刚才的结论还有哪些可优化点`,
          `围绕「${steer}」给出最直接可落地的下一步建议`,
        ]
      : [
          primaryTarget
            ? `Rework ${primaryTarget} with a focus on: ${steer}`
            : `Re-evaluate the approach with a focus on: ${steer}`,
          `Audit the previous output specifically from the angle of: ${steer}`,
          `Give the most actionable next step prioritized for: ${steer}`,
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(steerCandidates, 6), excluded, maxItems);
  }

  if (gitStatus && gitStatus.conflictCount > 0) {
    const conflictCandidates = isZh
      ? [
          `先排查并解决当前 ${gitStatus.conflictCount} 处 git 合并冲突`,
          "查看冲突文件的 diff，确认保留哪一侧改动再继续",
          "解决完冲突后跑一遍单测确认没有引入回退",
        ]
      : [
          `Resolve the ${gitStatus.conflictCount} active git merge conflict(s) first`,
          "Inspect the conflict diff to decide which side to keep",
          "Re-run tests right after resolving the merge conflicts",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(conflictCandidates, 6), excluded, maxItems);
  }

  if (validFocus === "verify") {
    const list = isZh
      ? [
          primaryTarget
            ? `跑一遍单测，重点验证 ${primaryTarget} 的改动和边界覆盖`
            : "跑一遍完整单测并检查边界用例覆盖",
          "构建打包并做一次端到端回归验证",
          primaryTarget
            ? `给 ${primaryTarget} 补充关键异常场景的自动化测试`
            : "补充关键异常场景的自动化测试",
          "检查一下构建产物和实际运行日志有没有告警",
        ]
      : [
          primaryTarget
            ? `Run tests focusing on ${primaryTarget} and edge-case coverage`
            : "Run the full test suite and check edge-case coverage",
          "Build the package and run end-to-end verification",
          primaryTarget
            ? `Add regression tests for failure paths in ${primaryTarget}`
            : "Add automated regression tests for failure paths",
          "Verify build output and runtime logs for warnings",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(list, 6), excluded, maxItems);
  }
  if (validFocus === "commit_release") {
    const list = isZh
      ? [
          "没问题，帮我提交 git commit 并推送",
          "打包发一个新版本 Release 并同步更新文档",
          "把这次改动与验证结果记录到工程日报",
          "检查下 git status 和 diff，确认没混入多余文件后再提交",
        ]
      : [
          "Looks good, commit and push the changes",
          "Cut a new release and update README/changelog",
          "Summarize this delivery for the engineering log",
          "Review git status and diff before committing",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(list, 6), excluded, maxItems);
  }
  if (validFocus === "review_edge") {
    const list = isZh
      ? [
          primaryTarget
            ? `重点审查 ${primaryTarget} 的边界情况、竞态条件和异常处理`
            : "逐行检查边界情况、竞态条件和异常处理",
          "审查一下整体逻辑细节，看有没有潜在风险或遗漏",
          "分析下性能和兼容性方面还有哪些隐患",
          "有没有哪块假设在极端输入下会失效？",
        ]
      : [
          primaryTarget
            ? `Audit edge cases, race conditions, and error handling in ${primaryTarget}`
            : "Audit edge cases, race conditions, and error handling",
          "Review the details closely for hidden risks or gaps",
          "Check performance and compatibility risks",
          "Which assumptions could break under extreme inputs?",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(list, 6), excluded, maxItems);
  }
  if (validFocus === "deep_dive") {
    const list = isZh
      ? [
          primaryTarget
            ? `把 ${primaryTarget} 这块的底层逻辑和关键细节再拆解清楚`
            : "把刚才最核心的那部分原理和细节再拆细讲讲",
          "结合一个具体例子走一遍完整流程",
          "这里面最容易踩坑的地方是哪几处？",
          "把每个环节的输入输出和约束条件列出来",
        ]
      : [
          primaryTarget
            ? `Walk through the exact mechanics and edge details of ${primaryTarget}`
            : "Break down the core mechanism in more detail",
          "Walk through a concrete end-to-end example",
          "What are the trickiest pitfalls to watch out for here?",
          "List the exact inputs, outputs, and constraints for each step",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(list, 6), excluded, maxItems);
  }
  if (validFocus === "alternatives") {
    const list = isZh
      ? [
          primaryTarget
            ? `围绕 ${primaryTarget} 换个更简洁的实现思路对比一下`
            : "有没有更轻、改动更小的替代方案？对比下利弊",
          "如果不按刚才那个假设走，反过来设计会怎样？",
          "站在长期可维护性的角度，哪种做法更推荐？",
          "把几个备选方案按成本和收益排个优先级",
        ]
      : [
          primaryTarget
            ? `Compare a simpler alternative approach for ${primaryTarget}`
            : "Is there a simpler, lower-risk alternative? Compare trade-offs",
          "What if we challenge the main assumption and design it the other way?",
          "Which approach holds up best for long-term maintainability?",
          "Rank the candidate approaches by effort vs. impact",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(list, 6), excluded, maxItems);
  }
  if (validFocus === "next_action") {
    const list = isZh
      ? [
          "按刚才的结论定稿，列出接下来分步执行的行动清单",
          "先把最关键的 MVP 第一步落下来，其余延后",
          "明确下还有哪些需要我拍板的点，拍完直接推进",
          "把核心结论浓缩成一版可直接复用的说明",
        ]
      : [
          "Lock in this decision and list concrete next steps in order",
          "Start with the smallest high-impact MVP step first",
          "Call out any remaining open decisions so we can proceed",
          "Distill the final conclusion into a concise actionable brief",
        ];
    return filterExcludedSuggestions(normalizeSuggestionList(list, 6), excluded, maxItems);
  }

  let lastAssistant = "";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistant = messages[i].text;
      break;
    }
  }

  const explicitChoices = extractExplicitChoices(lastAssistant);
  const tail = lastAssistant.slice(-600);
  const hasQuestion =
    Boolean(highlights.trailingQuestion) ||
    /[?？]\s*$/.test(tail.trim()) ||
    /(要不要|是否|需要我|倾向|选择哪个|would you like|should i|which option|do you want)/i.test(tail);
  const hasPlan = /(方案|计划|步骤|架构|设计|plan|proposal|approach|design|step 1)/i.test(tail);
  const hasDone = /(完成|已修复|已修改|已实现|通过|打包|发布|done|fixed|implemented|passed|completed|created|updated|released)/i.test(tail);

  const candidates = [];

  if (highlights.unresolvedToolErrors.length > 0 || highlights.scene === "error_debug") {
    const errText = highlights.errorHint;
    candidates.push(
      isZh
        ? errText
          ? `排查并修复「${errText}」报错，然后重新验证`
          : "排查并修复刚才的报错，然后重新验证"
        : errText
          ? `Fix the error (${errText}) and re-verify`
          : "Fix the error above and re-run verification",
      isZh
        ? primaryTarget
          ? `定位一下 ${primaryTarget} 触发这个异常的根本原因`
          : "解释一下报错的根本原因"
        : primaryTarget
          ? `Trace the root cause of this failure in ${primaryTarget}`
          : "Explain the root cause of that error",
      isZh ? "先回退这一步，换个更稳妥的实现" : "Revert this step and try a safer approach",
      isZh ? "加点日志或最小复现用例先把问题锁死" : "Add a minimal repro or logging to isolate the bug",
      isZh
        ? primaryTarget
          ? `检查下 ${primaryTarget} 依赖配置或环境条件有没有异常`
          : "检查下相关配置和运行环境有没有异常"
        : primaryTarget
          ? `Check config or environment assumptions around ${primaryTarget}`
          : "Check environment and config assumptions behind this failure",
    );
  } else if (explicitChoices.length >= 2) {
    for (const choice of explicitChoices.slice(0, maxItems)) {
      candidates.push(isZh ? `按「${choice.label}」推进` : `Go with: ${choice.label}`);
    }
    candidates.push(
      isZh ? "对比一下这两个方案的优缺点再决定" : "Compare the trade-offs of these options first",
      isZh ? "能不能把前两个方案的优点结合一下？" : "Can we combine the best parts of the top options?",
    );
  } else if (highlights.pendingOffers.length > 0 && hasQuestion) {
    for (const offer of highlights.pendingOffers.slice(0, 2)) {
      candidates.push(isZh ? `好的，直接${offer}` : `Yes, go ahead and ${offer}`);
    }
    candidates.push(
      isZh
        ? primaryTarget
          ? `先不用，先看看 ${primaryTarget} 的细节再决定`
          : "先不用，先看下细节和影响范围再决定"
        : primaryTarget
          ? `Hold off for now — let's check ${primaryTarget} details first`
          : "Hold off for now, check the details first",
    );
  } else if (highlights.openItems.length > 0 && !hasQuestion) {
    for (const item of highlights.openItems.slice(0, 2)) {
      candidates.push(isZh ? `顺便把「${item}」也处理了` : `Let's also handle: ${item}`);
    }
    if (highlights.scene === "code_change") {
      if (!highlights.alreadyTested) {
        candidates.push(
          isZh
            ? primaryTarget
              ? `跑一下测试验证 ${primaryTarget} 的改动`
              : "跑一下测试验证这次改动"
            : primaryTarget
              ? `Run tests to verify the ${primaryTarget} changes`
              : "Run the test suite to verify the changes",
        );
      }
      if (!highlights.alreadyCommitted) {
        candidates.push(isZh ? "没问题，帮我提交一个 git commit" : "Looks good, create a git commit");
      }
    } else {
      candidates.push(
        isZh ? "展开讲讲刚才提到的关键权衡点" : "Expand on the key trade-offs mentioned above",
      );
    }
  } else if (hasQuestion && hasPlan) {
    candidates.push(
      isZh ? "按推荐方案直接开始实现" : "Go ahead with the recommended approach",
      isZh
        ? primaryTarget
          ? `先确认下 ${primaryTarget} 这块的边界情况和风险`
          : "先检查下边界情况和潜在风险"
        : primaryTarget
          ? `Check edge cases and risks around ${primaryTarget} first`
          : "Check edge cases and potential risks first",
      isZh ? "给出更精简的改动方案" : "Propose a simpler alternative",
    );
  } else if (hasQuestion) {
    candidates.push(
      isZh ? "好的，按推荐的继续" : "Yes, go ahead with the recommended option",
      isZh
        ? primaryTarget
          ? `先看看涉及 ${primaryTarget} 的具体改动范围再决定`
          : "先看看具体改动范围再决定"
        : primaryTarget
          ? `Show the exact impact on ${primaryTarget} first`
          : "Show the exact scope of changes first",
      isZh ? "详细说明一下各方案的利弊" : "Explain the trade-offs of each option",
    );
  } else if (highlights.alreadyReleased) {
    candidates.push(
      isZh ? "把这次发版记录同步到工程日报" : "Log this release in the engineering notes",
      isZh ? "整理一段简短的发版公告文案" : "Draft a short release announcement",
      isZh ? "梳理下后续版本还有哪些值得优化的点" : "Outline next improvements for the upcoming version",
    );
  } else if (highlights.scene === "code_change" && (highlights.editedCode || hasDone)) {
    if (!highlights.alreadyTested) {
      candidates.push(
        isZh
          ? primaryTarget
            ? `跑一下测试验证 ${primaryTarget} 的改动`
            : "跑一下测试验证这次改动"
          : primaryTarget
            ? `Run tests to verify the changes in ${primaryTarget}`
            : "Run the test suite to verify the changes",
      );
    }
    candidates.push(
      isZh
        ? primaryTarget
          ? `检查下 ${primaryTarget}${secondaryTarget ? ` 和 ${secondaryTarget}` : ""} 的边界情况`
          : "检查一下边界情况和代码细节"
        : primaryTarget
          ? `Review edge cases and diff details in ${primaryTarget}`
          : "Review edge cases and diff details",
    );
    const gitCleanNoPush = Boolean(gitStatus && gitStatus.isClean && gitStatus.ahead === 0);
    if (!highlights.alreadyCommitted && !gitCleanNoPush) {
      candidates.push(
        isZh
          ? gitStatus?.isClean && gitStatus?.ahead > 0
            ? `把本地领先的 ${gitStatus.ahead} 个提交推送到远端`
            : "没问题，帮我提交一个 git commit"
          : gitStatus?.isClean && gitStatus?.ahead > 0
            ? `Push the ${gitStatus.ahead} local commit(s) to remote`
            : "Looks good, create a git commit",
      );
    } else {
      candidates.push(
        isZh ? "继续下一步优化" : "Proceed to the next improvement",
      );
    }
    if (!highlights.alreadySummarized) {
      candidates.push(
        isZh ? "总结一下这次改动和使用方式" : "Summarize the changes and how to use them",
      );
    } else {
      candidates.push(
        isZh ? "梳理下还有哪些值得继续完善的细节" : "Check what else can be polished further",
      );
    }
  } else if (highlights.scene === "docs_summary") {
    candidates.push(
      isZh ? "再精简一下措辞，让重点更一眼看懂" : "Tighten the wording so key takeaways stand out faster",
      isZh ? "补充一个具体使用场景或示例" : "Add a concrete usage example",
      isZh ? "换个更偏面向读者的结构重新排一下" : "Reorganize this for clearer reader flow",
      isZh ? "检查下有没有遗漏关键信息或前提条件" : "Check if any key details or prerequisites are missing",
    );
  } else if (highlights.scene === "planning_design" || hasPlan) {
    candidates.push(
      isZh
        ? primaryTarget
          ? `把 ${primaryTarget} 这部分方案再细化一下`
          : "按这个方案开始推进第一步"
        : primaryTarget
          ? `Flesh out the design details for ${primaryTarget}`
          : "Start implementing the first step of this plan",
      isZh ? "有没有更轻量、复杂度更低的替代做法？" : "Is there a lighter, lower-complexity alternative?",
      isZh ? "梳理下这套方案最容易踩坑的边界场景" : "Highlight the riskiest edge cases in this design",
      isZh ? "拆成可独立验证的小步骤分批落地" : "Break this into independently verifiable milestones",
    );
  } else {
    candidates.push(
      isZh
        ? primaryTarget
          ? `结合 ${primaryTarget} 举个具体例子再展开讲讲`
          : "举个具体例子把刚才这点再展开讲讲"
        : primaryTarget
          ? `Walk through a concrete example involving ${primaryTarget}`
          : "Walk through a concrete example to make this clearer",
      isZh ? "对比一下不同做法各自的适用场景" : "Compare when each approach makes the most sense",
      isZh ? "如果要直接落地，最关键的第一步是什么？" : "What is the most practical first step to apply this?",
      isZh ? "这里面还有哪些常见误区需要注意？" : "What common pitfalls should I watch out for here?",
    );
  }

  let ranked = normalizeSuggestionList(candidates, Math.max(maxItems, 8));
  // Subtle preference-aware re-ranking when user has established learned intent weights (never override error/choice slot #1).
  if (
    intentWeights &&
    typeof intentWeights === "object" &&
    highlights.unresolvedToolErrors.length === 0 &&
    explicitChoices.length < 2 &&
    ranked.length > 1
  ) {
    ranked = ranked
      .map((text, idx) => {
        const intent = classifyPromptIntent(text);
        const weight = Number(intentWeights[intent]) || 0;
        // Base positional score keeps contextual order dominant unless user strongly prefers an intent.
        const score = (ranked.length - idx) * 2 + Math.max(-2, Math.min(3, weight));
        return { text, idx, score };
      })
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((item) => item.text);
  }

  return filterExcludedSuggestions(ranked, excluded, maxItems);
}

export function normalizeSuggestionList(rawList, count = 3) {
  const maxItems = Math.max(1, Math.min(8, Number(count) || 3));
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
  if (typeof text !== "string" || !text.trim()) return [];
  const parsed = tryParseJsonObject(text);
  if (Array.isArray(parsed)) {
    const fromArr = normalizeSuggestionList(parsed, count);
    if (fromArr.length > 0) return fromArr;
  } else if (parsed && typeof parsed === "object") {
    for (const key of ["suggestions", "prompts", "replies", "options"]) {
      if (Array.isArray(parsed[key])) {
        const fromObj = normalizeSuggestionList(parsed[key], count);
        if (fromObj.length > 0) return fromObj;
      }
    }
    if (parsed.structured_output && Array.isArray(parsed.structured_output.suggestions)) {
      const fromStructured = normalizeSuggestionList(parsed.structured_output.suggestions, count);
      if (fromStructured.length > 0) return fromStructured;
    }
  }

  // Rescue truncated JSON objects (e.g. max_tokens cutoff mid-array)
  const partial = extractPartialSuggestionsFromJsonStream(text, count);
  if (partial.length > 0) return partial;

  // Try extracting an embedded JSON string array like ["...", "..."]
  const trimmed = text.trim();
  const firstBracket = trimmed.indexOf("[");
  const lastBracket = trimmed.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket && !trimmed.startsWith("{")) {
    try {
      const arr = JSON.parse(trimmed.slice(firstBracket, lastBracket + 1));
      if (Array.isArray(arr) && arr.every((item) => typeof item === "string")) {
        const fromEmbedded = normalizeSuggestionList(arr, count);
        if (fromEmbedded.length > 0) return fromEmbedded;
      }
    } catch {
      // fall through
    }
  }

  // Safe fallback for non-JSON-schema CLIs that occasionally reply with a plain numbered/bulleted list.
  // Never match JSON/JSONL envelopes, CLI help text, auth errors, or stack traces.
  const looksStructuredOrError =
    /^[\[{]/.test(trimmed) ||
    /"(?:type|event|error|is_error|status|conversation_id)"\s*:/.test(trimmed) ||
    /\b(?:usage:|options:|traceback|stack trace|syntaxerror|typeerror|enoent|eacces|econnrefused)\b/i.test(trimmed) ||
    isAuthErrorText(trimmed, { includeNoProvider: true, includeEligibility: true });

  if (!looksStructuredOrError) {
    const cleanText = stripFencedCodeBlocks(trimmed);
    const bulletItems = [];
    for (const rawLine of cleanText.split(/\r?\n/)) {
      const line = rawLine.trim();
      const match = line.match(/^(?:[-*•]\s+|\d+[.)、]\s+)(.+)$/);
      if (!match?.[1]) continue;
      const item = match[1].trim();
      if (item.length < 3 || item.length > 150) continue;
      if (/^(?:--|at\s+\S+\s*\(|https?:\/\/|error[:\s])/i.test(item)) continue;
      bulletItems.push(item);
    }
    const minNeeded = Math.max(1, Number(count) || 3) === 1 ? 1 : 2;
    if (bulletItems.length >= minNeeded) {
      return normalizeSuggestionList(bulletItems, count);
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
      apiErr === "no_credential" || isAuthErrorText(msg)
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
    const reason = isAuthErrorText(errText, { includeEligibility: true })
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

export function parseGenericCliOutput(stdout, count = 3, label = "CLI") {
  const direct = extractSuggestionsFromText(stdout, count);
  if (direct.length > 0) return { ok: true, suggestions: direct };

  const parsed = tryParseJsonObject(stdout);
  if (parsed && typeof parsed === "object") {
    for (const key of ["response", "result", "text", "content", "output"]) {
      if (typeof parsed[key] === "string") {
        const extracted = extractSuggestionsFromText(parsed[key], count);
        if (extracted.length > 0) return { ok: true, suggestions: extracted };
      }
    }
    if (typeof parsed.message?.content === "string") {
      const extracted = extractSuggestionsFromText(parsed.message.content, count);
      if (extracted.length > 0) return { ok: true, suggestions: extracted };
    }
  }
  return { ok: false, reason: "empty-output", message: `${label} returned no valid suggestions` };
}

function sanitizeModelOverride(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || !MODEL_OVERRIDE_RE.test(trimmed)) return "";
  return trimmed;
}

function sanitizeHttpEndpointUrl(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.href;
  } catch {
    return "";
  }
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
            turnFingerprint: typeof item.turnFingerprint === "string" ? item.turnFingerprint : "",
            suggestions: item.suggestions.filter((s) => typeof s === "string").slice(0, 3),
            provider: typeof item.provider === "string" ? item.provider : "",
            scene: typeof item.scene === "string" ? item.scene : "",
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
    async get(sessionId, seq = 0, turnFingerprint = "") {
      await ensureLoaded();
      if (!sessionId || typeof sessionId !== "string") return null;
      const hit = entries.get(sessionId);
      if (!hit) return null;
      const wantFp = typeof turnFingerprint === "string" ? turnFingerprint.trim() : "";
      if (wantFp) {
        if (!hit.turnFingerprint || hit.turnFingerprint !== wantFp) return null;
        return hit;
      }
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

function formatLocalDateKey(ts) {
  const d = new Date(Number(ts) || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function createStatsStore(dataDir, nowFn = Date.now) {
  let loaded = false;
  const statsPath = dataDir ? join(dataDir, "suggestion-stats-v1.json") : "";
  const state = {
    feedback: [], // { action, index, textLength, intent, scene, workspace, sample, provider, fallback, ts }
    providers: {}, // provider -> { okCount, failCount, totalLatencyMs }
    recentErrors: [], // { provider, reason, message, ts }
    dailyCalls: {}, // "YYYY-MM-DD" -> number
  };

  async function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    if (!statsPath) return;
    try {
      const raw = await readFile(statsPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (Array.isArray(parsed.feedback)) state.feedback = parsed.feedback.slice(-MAX_FEEDBACK_HISTORY);
        if (parsed.providers && typeof parsed.providers === "object") state.providers = parsed.providers;
        if (Array.isArray(parsed.recentErrors)) state.recentErrors = parsed.recentErrors.slice(-MAX_RECENT_ERRORS);
        if (parsed.dailyCalls && typeof parsed.dailyCalls === "object") state.dailyCalls = parsed.dailyCalls;
      }
    } catch {
      // Ignore missing/corrupted stats safely.
    }
  }

  function pruneDailyCalls() {
    const keys = Object.keys(state.dailyCalls).sort();
    while (keys.length > 14) {
      const oldest = keys.shift();
      delete state.dailyCalls[oldest];
    }
  }

  async function flush() {
    if (!statsPath || !dataDir) return;
    try {
      await mkdir(dataDir, { recursive: true });
      const tmpPath = `${statsPath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmpPath, JSON.stringify({ version: 1, ...state }), "utf8");
      await rename(tmpPath, statsPath);
    } catch {
      // Non-fatal
    }
  }

  return {
    async recordFeedback(entry = {}) {
      if (entry.enabled === false) return;
      await ensureLoaded();
      const action =
        entry.action === "accept" || entry.action === "send" || entry.action === "dismiss"
          ? entry.action
          : null;
      if (!action) return;
      const isFallback = Boolean(entry.fallback);
      // Never persist local heuristic/fallback templates as "authentic user phrasing samples"
      // so the preference store cannot form a self-reinforcing cliché feedback loop.
      const sample =
        action === "dismiss" || isFallback ? "" : sanitizeFeedbackSample(entry.text || entry.sample || "");
      const intent =
        typeof entry.intent === "string" && entry.intent.trim()
          ? entry.intent.trim().slice(0, 24)
          : classifyPromptIntent(entry.text || entry.sample || "");
      const scene = typeof entry.scene === "string" ? entry.scene.trim().slice(0, 24) : "";
      const workspace =
        typeof entry.workspaceName === "string" ? entry.workspaceName.trim().slice(0, 60) : "";
      state.feedback.push({
        action,
        index: Math.max(0, Math.min(2, Number(entry.index) || 0)),
        textLength: Math.max(0, Math.min(300, Number(entry.textLength) || 0)),
        intent,
        scene,
        workspace,
        sample,
        provider: typeof entry.provider === "string" ? entry.provider.slice(0, 32) : "",
        fallback: isFallback,
        ts: nowFn(),
      });
      if (state.feedback.length > MAX_FEEDBACK_HISTORY) {
        state.feedback.splice(0, state.feedback.length - MAX_FEEDBACK_HISTORY);
      }
      await flush();
    },
    async recordProviderOutcome({ provider, ok, elapsedMs = 0, reason = "", message = "" }) {
      await ensureLoaded();
      if (!provider) return;
      const dayKey = formatLocalDateKey(nowFn());
      state.dailyCalls[dayKey] = (Number(state.dailyCalls[dayKey]) || 0) + 1;
      pruneDailyCalls();

      const bucket = state.providers[provider] || { okCount: 0, failCount: 0, totalLatencyMs: 0 };
      if (ok) {
        bucket.okCount += 1;
        bucket.totalLatencyMs += Math.max(0, Number(elapsedMs) || 0);
      } else {
        bucket.failCount += 1;
        state.recentErrors.push({
          provider: String(provider).slice(0, 32),
          reason: String(reason || "error").slice(0, 40),
          message: String(message || "").replace(/\s+/g, " ").trim().slice(0, 140),
          ts: nowFn(),
        });
        if (state.recentErrors.length > MAX_RECENT_ERRORS) {
          state.recentErrors.splice(0, state.recentErrors.length - MAX_RECENT_ERRORS);
        }
      }
      state.providers[provider] = bucket;
      await flush();
    },
    async getLearnedProfile(workspaceName = "", { scene = "" } = {}) {
      await ensureLoaded();
      const ws = typeof workspaceName === "string" ? workspaceName.trim() : "";
      const accepted = state.feedback.filter((item) => item.action === "accept" || item.action === "send");
      if (accepted.length < 4) {
        return { promptHint: "", intentWeights: null, topIntents: [], brevity: "balanced", recentSamples: [] };
      }

      const isNonCodeScene = Boolean(scene && scene !== "code_change" && scene !== "error_debug");
      const codeOnlyIntents = new Set(["commit_release", "verify"]);

      // Scope preference learning strictly to the active workspace once it has enough history
      // so habits from one project do not contaminate unrelated projects.
      const wsFeedback = ws ? state.feedback.filter((item) => item.workspace === ws) : [];
      const wsAcceptedAll = wsFeedback.filter((item) => item.action === "accept" || item.action === "send");
      const scopedFeedback = ws && wsAcceptedAll.length >= 4 ? wsFeedback : state.feedback;
      const scopedAccepted = ws && wsAcceptedAll.length >= 4 ? wsAcceptedAll : accepted;

      // Compute intent affinity scores (workspace matches count 1.5x, dismiss counts -0.7x).
      const scores = {};
      const acceptCounts = {};
      const dismissCounts = {};
      for (const item of scopedFeedback) {
        const intent = typeof item.intent === "string" && item.intent ? item.intent : "general";
        if (intent === "general") continue;
        const boost = ws && item.workspace && item.workspace === ws ? 1.5 : 1;
        if (item.action === "accept" || item.action === "send") {
          scores[intent] = (scores[intent] || 0) + boost;
          acceptCounts[intent] = (acceptCounts[intent] || 0) + 1;
        } else if (item.action === "dismiss") {
          scores[intent] = (scores[intent] || 0) - 0.7 * boost;
          dismissCounts[intent] = (dismissCounts[intent] || 0) + 1;
        }
      }

      const rankedIntents = Object.entries(scores)
        .filter(([intent, score]) => {
          if (isNonCodeScene && codeOnlyIntents.has(intent)) return false;
          return score >= 1.5 && (acceptCounts[intent] || 0) >= 2;
        })
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([intent]) => intent);

      const avoidedIntents = Object.entries(dismissCounts)
        .filter(([intent, count]) => count >= 3 && (acceptCounts[intent] || 0) === 0)
        .map(([intent]) => intent)
        .slice(0, 2);

      // Brevity preference
      const lengths = scopedAccepted.map((item) => item.textLength).filter((n) => n > 0);
      let brevity = "balanced";
      if (lengths.length >= 4) {
        const avgLen = lengths.reduce((sum, n) => sum + n, 0) / lengths.length;
        if (avgLen <= 14) brevity = "short";
        else if (avgLen >= 34) brevity = "detailed";
      }

      // Collect up to 3 recent authentic (non-fallback) phrasing samples for local stats inspection ONLY.
      // Never inject verbatim historical prompts into LLM system prompts (prevents cross-project leakage
      // and repetitive echo loops on low-effort fast models).
      const recentSamples = [];
      const seenSamples = new Set();
      const authenticAccepted = accepted.filter((item) => !item.fallback);
      const wsAccepted = ws ? authenticAccepted.filter((item) => item.workspace === ws) : [];
      const orderedAccepted = [...wsAccepted.slice().reverse(), ...authenticAccepted.slice().reverse()];
      for (const item of orderedAccepted) {
        if (!item.sample || seenSamples.has(item.sample.toLowerCase())) continue;
        if (isNonCodeScene && codeOnlyIntents.has(item.intent)) continue;
        seenSamples.add(item.sample.toLowerCase());
        recentSamples.push(item.sample);
        if (recentSamples.length >= 3) break;
      }

      const parts = [];
      if (brevity === "short") {
        parts.push("User consistently chooses very short, punchy prompts (under ~15 chars).");
      } else if (brevity === "detailed") {
        parts.push("User prefers concrete, detailed engineering instructions with explicit target and verification scope.");
      }
      if (rankedIntents.length > 0) {
        parts.push(`Frequently preferred follow-up intents: ${rankedIntents.join(", ")}.`);
      }
      if (avoidedIntents.length > 0) {
        parts.push(`Rarely wanted intents: ${avoidedIntents.join(", ")}.`);
      }

      return {
        promptHint: parts.join(" "),
        intentWeights: Object.keys(scores).length > 0 ? scores : null,
        topIntents: rankedIntents,
        brevity,
        recentSamples,
      };
    },
    async getLearnedHint(workspaceName = "") {
      const profile = await this.getLearnedProfile(workspaceName);
      return profile.promptHint;
    },
    async getSummary() {
      await ensureLoaded();
      let acceptedCount = 0;
      let dismissedCount = 0;
      let firstPickCount = 0;
      const workspaces = new Set();
      const sceneBuckets = {};
      for (const item of state.feedback) {
        if (item.workspace) workspaces.add(item.workspace);
        if (item.action === "accept" || item.action === "send") {
          acceptedCount += 1;
          if (item.index === 0) firstPickCount += 1;
          if (item.scene) {
            const sb = sceneBuckets[item.scene] || { accepted: 0, firstPick: 0 };
            sb.accepted += 1;
            if (item.index === 0) sb.firstPick += 1;
            sceneBuckets[item.scene] = sb;
          }
        } else if (item.action === "dismiss") {
          dismissedCount += 1;
        }
      }
      const sceneMetrics = {};
      for (const [sceneName, sb] of Object.entries(sceneBuckets)) {
        sceneMetrics[sceneName] = {
          accepted: sb.accepted,
          firstPickRate: sb.accepted > 0 ? Math.round((sb.firstPick / sb.accepted) * 100) : 0,
        };
      }
      const providerMetrics = {};
      for (const [name, bucket] of Object.entries(state.providers)) {
        const okCount = Number(bucket?.okCount) || 0;
        const failCount = Number(bucket?.failCount) || 0;
        const total = okCount + failCount;
        const avgLatencyMs = okCount > 0 ? Math.round((Number(bucket?.totalLatencyMs) || 0) / okCount) : 0;
        const successRate = total > 0 ? Math.round((okCount / total) * 100) : 0;
        providerMetrics[name] = { okCount, failCount, avgLatencyMs, successRate };
      }
      const todayKey = formatLocalDateKey(nowFn());
      const todayCalls = Number(state.dailyCalls[todayKey]) || 0;
      const totalCalls = Object.values(state.dailyCalls).reduce((sum, n) => sum + (Number(n) || 0), 0);
      const profile = await this.getLearnedProfile("");
      return {
        acceptedCount,
        dismissedCount,
        firstPickRate: acceptedCount > 0 ? Math.round((firstPickCount / acceptedCount) * 100) : 0,
        todayCalls,
        totalCalls,
        sceneMetrics,
        workspaceCount: workspaces.size,
        learnedBrevity: profile.brevity,
        topIntents: profile.topIntents,
        recentSamples: profile.recentSamples,
        providerMetrics,
        recentErrors: [...state.recentErrors].reverse(),
      };
    },
    async clear() {
      await ensureLoaded();
      state.feedback = [];
      state.providers = {};
      state.recentErrors = [];
      state.dailyCalls = {};
      await flush();
    },
  };
}

function createPrefsStore(dataDir) {
  let loaded = false;
  const prefsPath = dataDir ? join(dataDir, "suggestion-prefs-v1.json") : "";
  const state = {
    pinnedPrompts: [], // string[] (global)
    workspacePins: {}, // workspaceName -> string[]
    workspaceGuidance: {}, // workspaceName -> string
    mutedSessions: [], // string[] (LRU order, newest at end)
  };

  function cleanPinList(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const s of raw) {
      if (typeof s !== "string") continue;
      const text = s.replace(/\s+/g, " ").trim().slice(0, MAX_SUGGESTION_CHARS);
      if (text.length < 2) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
      if (out.length >= MAX_PINNED_PROMPTS) break;
    }
    return out;
  }

  function pruneWorkspaceMap(mapObj) {
    const keys = Object.keys(mapObj);
    while (keys.length > MAX_WORKSPACE_PREFS) {
      const oldest = keys.shift();
      delete mapObj[oldest];
    }
  }

  async function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    if (!prefsPath) return;
    try {
      const raw = await readFile(prefsPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        state.pinnedPrompts = cleanPinList(parsed.pinnedPrompts);
        if (parsed.workspacePins && typeof parsed.workspacePins === "object") {
          for (const [ws, list] of Object.entries(parsed.workspacePins)) {
            const cleanWs = String(ws || "").trim().slice(0, 60);
            if (!cleanWs) continue;
            const cleaned = cleanPinList(list);
            if (cleaned.length > 0) state.workspacePins[cleanWs] = cleaned;
          }
          pruneWorkspaceMap(state.workspacePins);
        }
        if (parsed.workspaceGuidance && typeof parsed.workspaceGuidance === "object") {
          for (const [ws, hint] of Object.entries(parsed.workspaceGuidance)) {
            const cleanWs = String(ws || "").trim().slice(0, 60);
            const cleanHint = sanitizeCustomGuidance(hint);
            if (cleanWs && cleanHint) state.workspaceGuidance[cleanWs] = cleanHint;
          }
          pruneWorkspaceMap(state.workspaceGuidance);
        }
        if (Array.isArray(parsed.mutedSessions)) {
          state.mutedSessions = parsed.mutedSessions
            .filter((s) => typeof s === "string" && s.trim().length > 0)
            .map((s) => s.trim())
            .slice(-MAX_MUTED_SESSIONS);
        }
      }
    } catch {
      // Missing or corrupted prefs file is ignored safely.
    }
  }

  async function flush() {
    if (!prefsPath || !dataDir) return;
    try {
      await mkdir(dataDir, { recursive: true });
      const tmpPath = `${prefsPath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmpPath, JSON.stringify({ version: 1, ...state }), "utf8");
      await rename(tmpPath, prefsPath);
    } catch {
      // Non-fatal
    }
  }

  function snapshotPrefs() {
    const workspacePins = {};
    for (const [ws, list] of Object.entries(state.workspacePins)) {
      workspacePins[ws] = [...list];
    }
    return {
      pinnedPrompts: [...state.pinnedPrompts],
      workspacePins,
      workspaceGuidance: { ...state.workspaceGuidance },
      mutedSessions: [...state.mutedSessions],
    };
  }

  return {
    async getPrefs() {
      await ensureLoaded();
      return snapshotPrefs();
    },
    async getWorkspaceGuidance(rawWorkspaceName) {
      await ensureLoaded();
      const ws = typeof rawWorkspaceName === "string" ? rawWorkspaceName.trim().slice(0, 60) : "";
      if (!ws) return "";
      return state.workspaceGuidance[ws] || "";
    },
    async togglePin(rawText, rawWorkspaceName = "") {
      await ensureLoaded();
      const text =
        typeof rawText === "string" ? rawText.replace(/\s+/g, " ").trim().slice(0, MAX_SUGGESTION_CHARS) : "";
      const ws = typeof rawWorkspaceName === "string" ? rawWorkspaceName.trim().slice(0, 60) : "";
      if (text.length < 2) {
        return { pinned: false, scope: ws ? "workspace" : "global", ...snapshotPrefs() };
      }
      const lower = text.toLowerCase();
      let pinned = false;
      if (ws) {
        const list = state.workspacePins[ws] || [];
        const existingIdx = list.findIndex((item) => item.toLowerCase() === lower);
        if (existingIdx >= 0) {
          list.splice(existingIdx, 1);
          pinned = false;
        } else {
          list.unshift(text);
          if (list.length > MAX_PINNED_PROMPTS) list.length = MAX_PINNED_PROMPTS;
          pinned = true;
        }
        if (list.length > 0) {
          state.workspacePins[ws] = list;
          pruneWorkspaceMap(state.workspacePins);
        } else {
          delete state.workspacePins[ws];
        }
      } else {
        const existingIdx = state.pinnedPrompts.findIndex((item) => item.toLowerCase() === lower);
        if (existingIdx >= 0) {
          state.pinnedPrompts.splice(existingIdx, 1);
          pinned = false;
        } else {
          state.pinnedPrompts.unshift(text);
          if (state.pinnedPrompts.length > MAX_PINNED_PROMPTS) {
            state.pinnedPrompts.length = MAX_PINNED_PROMPTS;
          }
          pinned = true;
        }
      }
      await flush();
      return { pinned, scope: ws ? "workspace" : "global", workspaceName: ws, ...snapshotPrefs() };
    },
    async setWorkspaceGuidance(rawWorkspaceName, rawGuidance) {
      await ensureLoaded();
      const ws = typeof rawWorkspaceName === "string" ? rawWorkspaceName.trim().slice(0, 60) : "";
      if (!ws) return { updated: false, ...snapshotPrefs() };
      const clean = sanitizeCustomGuidance(rawGuidance);
      if (clean) {
        state.workspaceGuidance[ws] = clean;
        pruneWorkspaceMap(state.workspaceGuidance);
      } else {
        delete state.workspaceGuidance[ws];
      }
      await flush();
      return { updated: true, workspaceName: ws, guidance: clean, ...snapshotPrefs() };
    },
    async setSessionMuted(rawSessionId, muted) {
      await ensureLoaded();
      const sessionId = typeof rawSessionId === "string" ? rawSessionId.trim() : "";
      if (!sessionId) {
        return { muted: false, mutedSessions: [...state.mutedSessions] };
      }
      const idx = state.mutedSessions.indexOf(sessionId);
      if (idx >= 0) state.mutedSessions.splice(idx, 1);
      if (muted) {
        state.mutedSessions.push(sessionId);
        if (state.mutedSessions.length > MAX_MUTED_SESSIONS) {
          state.mutedSessions.splice(0, state.mutedSessions.length - MAX_MUTED_SESSIONS);
        }
      }
      await flush();
      return { muted: Boolean(muted), mutedSessions: [...state.mutedSessions] };
    },
    async clearMutedSessions() {
      await ensureLoaded();
      state.mutedSessions = [];
      await flush();
      return { cleared: true, mutedSessions: [] };
    },
  };
}

export function createSuggestionEngine({
  dataDir = "",
  spawnFn = spawn,
  findBinaryFn = findCliBinary,
  fetchFn = globalThis.fetch,
  probeGitFn = null,
  nowFn = Date.now,
} = {}) {
  const cooldownUntil = new Map();
  const unsupportedModels = new Set();
  const gitStatusCache = new Map(); // cwd -> { status, ts }
  const diskCache = createDiskCache(dataDir);
  const statsStore = createStatsStore(dataDir, nowFn);
  const prefsStore = createPrefsStore(dataDir);
  const jobs = new Map();
  const activeRuns = new Map(); // runKey -> runState
  let jobCounter = 0;
  let runCounter = 0;
  let disposed = false;

  async function probeGitWorkspaceStatus(rawCwd) {
    const cwd = typeof rawCwd === "string" ? rawCwd.trim() : "";
    if (!cwd || cwd.length > 500) return null;
    const cached = gitStatusCache.get(cwd);
    const now = nowFn();
    if (cached && now - cached.ts < GIT_PROBE_CACHE_MS) {
      return cached.status;
    }

    if (typeof probeGitFn === "function") {
      try {
        const res = await probeGitFn(cwd);
        gitStatusCache.set(cwd, { status: res || null, ts: nowFn() });
        return res || null;
      } catch {
        return null;
      }
    }

    const status = await new Promise((resolvePromise) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolvePromise(val);
      };

      let child;
      try {
        child = spawnFn("git", ["-C", cwd, "status", "--porcelain=v1", "-b"], {
          cwd: tmpdir(),
          env: {
            ...process.env,
            PATH: buildSearchPath(process.env.PATH || ""),
            GIT_OPTIONAL_LOCKS: "0",
            LC_ALL: "C",
          },
          shell: false,
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
        });
      } catch {
        done(null);
        return;
      }

      const chunks = [];
      let bytes = 0;
      const timer = setTimeout(() => {
        killProcessTree(child);
        done(null);
      }, GIT_PROBE_TIMEOUT_MS);
      if (typeof timer.unref === "function") timer.unref();

      child.stdout?.on("data", (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (bytes + buf.length <= 32 * 1024) {
          chunks.push(buf);
          bytes += buf.length;
        }
      });
      child.on("error", () => done(null));
      child.on("close", (code) => {
        if (code !== 0) {
          done(null);
          return;
        }
        const out = Buffer.concat(chunks).toString("utf8");
        done(parseGitStatusPorcelain(out));
      });
    });

    if (gitStatusCache.size > 24) {
      const oldest = gitStatusCache.keys().next().value;
      gitStatusCache.delete(oldest);
    }
    gitStatusCache.set(cwd, { status, ts: nowFn() });
    return status;
  }

  function killProcessTree(child) {
    if (!child || child.killed) return;
    if (process.platform === "win32" && Number.isInteger(child.pid) && child.pid > 0) {
      try {
        const killer = spawnFn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          shell: false,
          stdio: "ignore",
          windowsHide: true,
        });
        killer.on?.("error", () => undefined);
        killer.unref?.();
      } catch {
        // fall through to direct kill
      }
    }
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
    if (run.abortController) {
      try {
        run.abortController.abort();
      } catch {
        // ignore
      }
    }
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
    if (incomingSessionId) {
      cancelRuns({ sessionId: incomingSessionId, excludeJobId, reason: "superseded" });
    }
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

  async function runCliProcess(binary, args, { stdinText = "", timeoutMs = DEFAULT_TIMEOUT_MS, runState }) {
    if (disposed || runState.cancelled) {
      return { ok: false, reason: "cancelled", message: "Cancelled" };
    }

    const resolved =
      process.platform === "win32" && /\.(cmd|bat)$/i.test(binary)
        ? await resolveWindowsCmdShim(binary)
        : { binary, prefixArgs: [] };
    const spawnBinary = resolved.binary;
    const spawnArgs = [...resolved.prefixArgs, ...args];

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
        child = spawnFn(spawnBinary, spawnArgs, {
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

  async function invokeLocalHttp({
    prompts,
    count,
    modelOverride,
    localEndpointUrl,
    localEndpointModel,
    localEndpointApiKey,
    timeoutMs,
    runState,
    temperature = 0.35,
    onPartial = null,
  }) {
    if (typeof fetchFn !== "function") {
      return { ok: false, reason: "http-unavailable", message: "fetch is unavailable in backend runtime" };
    }
    const endpointUrl = sanitizeHttpEndpointUrl(localEndpointUrl) || DEFAULT_LOCAL_HTTP_URL;
    const model = sanitizeModelOverride(localEndpointModel) || modelOverride || "qwen2.5:7b";
    const apiKey = typeof localEndpointApiKey === "string" ? localEndpointApiKey.trim() : "";
    const isOllamaNative = /\/api\/chat\/?$/i.test(endpointUrl);

    const controller = new AbortController();
    runState.abortController = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    if (typeof timer.unref === "function") timer.unref();

    const buildPayload = (wantStream) =>
      isOllamaNative
        ? {
            model,
            stream: wantStream,
            format: "json",
            options: { temperature },
            messages: [
              { role: "system", content: prompts.systemPrompt },
              { role: "user", content: prompts.userPrompt },
            ],
          }
        : {
            model,
            stream: wantStream,
            temperature,
            max_tokens: 420,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompts.systemPrompt },
              { role: "user", content: prompts.userPrompt },
            ],
          };

    try {
      const headers = { "Content-Type": "application/json" };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const wantStream = typeof onPartial === "function";
      let response = await fetchFn(endpointUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(buildPayload(wantStream)),
        signal: controller.signal,
      });

      // Fallback cleanly to non-streaming if an endpoint rejects stream: true.
      if (wantStream && !response.ok && (response.status === 400 || response.status === 422 || response.status === 501)) {
        response = await fetchFn(endpointUrl, {
          method: "POST",
          headers,
          body: JSON.stringify(buildPayload(false)),
          signal: controller.signal,
        });
      }

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        const reason = response.status === 401 || response.status === 403 ? "no_credential" : "http-error";
        return {
          ok: false,
          reason,
          message: `HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ""}`,
        };
      }

      const contentType = String(response.headers?.get?.("content-type") || "").toLowerCase();
      const canReadStream =
        wantStream &&
        response.body &&
        typeof response.body.getReader === "function" &&
        !contentType.includes("application/json");

      let rawText = "";
      if (canReadStream) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let lastEmittedCount = 0;

        const handleChunkLine = (line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed === "data: [DONE]") return;
          const jsonPart = trimmed.startsWith("data:") ? trimmed.slice(5).trim() : trimmed;
          if (!jsonPart || jsonPart === "[DONE]") return;
          let parsed;
          try {
            parsed = JSON.parse(jsonPart);
          } catch {
            return;
          }
          const delta = isOllamaNative
            ? typeof parsed?.message?.content === "string"
              ? parsed.message.content
              : ""
            : typeof parsed?.choices?.[0]?.delta?.content === "string"
              ? parsed.choices[0].delta.content
              : typeof parsed?.choices?.[0]?.message?.content === "string"
                ? parsed.choices[0].message.content
                : "";
          if (delta) {
            rawText += delta;
            const partial = extractPartialSuggestionsFromJsonStream(rawText, count);
            if (partial.length > lastEmittedCount) {
              lastEmittedCount = partial.length;
              try {
                onPartial(partial);
              } catch {
                // ignore
              }
            }
          }
        };

        while (true) {
          if (runState.cancelled || disposed) {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            return { ok: false, reason: "cancelled", message: "Cancelled" };
          }
          const { done, value } = await reader.read();
          if (done) break;
          buffer += typeof value === "string" ? value : decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || "";
          for (const line of lines) handleChunkLine(line);
        }
        buffer += decoder.decode();
        if (buffer.trim()) handleChunkLine(buffer);
      } else {
        const data = await response.json();
        rawText = isOllamaNative
          ? typeof data?.message?.content === "string"
            ? data.message.content
            : ""
          : typeof data?.choices?.[0]?.message?.content === "string"
            ? data.choices[0].message.content
            : typeof data?.output_text === "string"
              ? data.output_text
              : "";
      }

      const suggestions = extractSuggestionsFromText(rawText, count);
      if (suggestions.length > 0) {
        return { ok: true, suggestions };
      }
      return { ok: false, reason: "empty-output", message: "HTTP endpoint returned no valid suggestions" };
    } catch (error) {
      if (runState.cancelled || disposed) {
        return { ok: false, reason: "cancelled", message: "Cancelled" };
      }
      if (timedOut) {
        return { ok: false, reason: "timeout", message: `Timed out after ${Math.round(timeoutMs / 1000)}s` };
      }
      return {
        ok: false,
        reason: "http-error",
        message: error instanceof Error ? error.message.slice(0, 200) : String(error),
      };
    } finally {
      clearTimeout(timer);
      if (runState.abortController === controller) runState.abortController = null;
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
      if (isAuthErrorText(combinedErr, { includeEligibility: true })) {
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
        isAuthErrorText(`${proc.stderr || ""} ${proc.stdout || ""}`)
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
        if (isAuthErrorText(combinedErr)) {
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
    if (isAuthErrorText(combinedErr, { includeNoProvider: true })) {
      return { ok: false, reason: "no_credential", message: proc.message || "OpenCode CLI not authenticated" };
    }
    return parsed;
  }

  async function invokeGemini({ binary, prompts, count, modelOverride, timeoutMs, runState }) {
    const combinedPrompt = `${prompts.systemPrompt}\n\n${prompts.userPrompt}`;
    const args = ["--output-format", "json"];
    if (modelOverride) {
      args.push("-m", modelOverride);
    }
    args.push("-p", combinedPrompt);

    const proc = await runCliProcess(binary, args, {
      stdinText: "",
      timeoutMs,
      runState,
    });
    if (proc.reason === "cancelled" || proc.reason === "timeout" || proc.reason === "spawn-error") {
      return proc;
    }

    const parsed = parseGenericCliOutput(proc.stdout || "", count, "Gemini CLI");
    if (parsed.ok) return parsed;

    const combinedErr = `${proc.stderr || ""} ${proc.stdout || ""}`;
    if (isAuthErrorText(combinedErr)) {
      return { ok: false, reason: "no_credential", message: proc.message || "Gemini CLI not authenticated" };
    }
    return parsed;
  }

  async function invokeCursorAgent({ binary, prompts, count, modelOverride, timeoutMs, runState }) {
    const combinedPrompt = `${prompts.systemPrompt}\n\n${prompts.userPrompt}`;
    const args = ["--output-format", "json"];
    if (modelOverride) {
      args.push("--model", modelOverride);
    }
    args.push("-p", combinedPrompt);

    const proc = await runCliProcess(binary, args, {
      stdinText: "",
      timeoutMs,
      runState,
    });
    if (proc.reason === "cancelled" || proc.reason === "timeout" || proc.reason === "spawn-error") {
      return proc;
    }

    const parsed = parseGenericCliOutput(proc.stdout || "", count, "Cursor Agent CLI");
    if (parsed.ok) return parsed;

    const combinedErr = `${proc.stderr || ""} ${proc.stdout || ""}`;
    if (isAuthErrorText(combinedErr)) {
      return { ok: false, reason: "no_credential", message: proc.message || "Cursor Agent CLI not authenticated" };
    }
    return parsed;
  }

  const PROVIDER_INVOKERS = {
    "local-http": invokeLocalHttp,
    agy: invokeAgy,
    claude: invokeClaude,
    codex: invokeCodex,
    opencode: invokeOpenCode,
    gemini: invokeGemini,
    "cursor-agent": invokeCursorAgent,
  };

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
    const turnFingerprint =
      (typeof params.turnFingerprint === "string" && params.turnFingerprint.trim()) ||
      computeTurnFingerprint(messages);
    const forceRefresh = Boolean(params.forceRefresh);
    const fallbackToHeuristics = params.fallbackToHeuristics !== false;
    const locale = typeof params.locale === "string" ? params.locale : "";
    const draftText = sanitizeDraftText(params.draftText);
    const selectedText = draftText ? "" : sanitizeSelectedText(params.selectedText);
    const customSteer = sanitizeCustomSteer(params.customSteer);
    const excludeSuggestions = sanitizeExcludeSuggestions(params.excludeSuggestions);
    const isDraftMode = Boolean(draftText);
    const isSelectionMode = Boolean(selectedText);
    const isEphemeralMode = isDraftMode || isSelectionMode || Boolean(customSteer);
    const replyStyle =
      typeof params.replyStyle === "string" && VALID_REPLY_STYLES.has(params.replyStyle)
        ? params.replyStyle
        : "auto";

    if (!forceRefresh && !isEphemeralMode && sessionId && (turnFingerprint || seq > 0)) {
      const cached = await diskCache.get(sessionId, seq, turnFingerprint);
      if (cached && cached.suggestions.length > 0 && !cached.fallback) {
        return {
          ok: true,
          suggestions: cached.suggestions.slice(0, count),
          provider: cached.provider,
          scene: cached.scene || "",
          turnFingerprint: cached.turnFingerprint || turnFingerprint,
          elapsedMs: cached.elapsedMs || 0,
          cached: true,
          fallback: false,
          draftMode: false,
          selectionMode: false,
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
      abortController: null,
      cancelled: false,
      cancelReason: null,
    };
    activeRuns.set(runKey, runState);

    const focusIntent =
      typeof params.focusIntent === "string" && VALID_FOCUS_INTENTS.has(params.focusIntent)
        ? params.focusIntent
        : "";
    const enableLearning = params.enablePreferenceLearning !== false;
    const workspaceContext =
      params.workspaceContext && typeof params.workspaceContext === "object" ? params.workspaceContext : null;
    const workspaceName =
      workspaceContext && typeof workspaceContext.workspaceName === "string"
        ? workspaceContext.workspaceName
        : "";
    const workspaceCwd =
      workspaceContext && typeof workspaceContext.cwd === "string" ? workspaceContext.cwd : "";
    const gitStatus = workspaceCwd ? await probeGitWorkspaceStatus(workspaceCwd) : null;
    const workspaceGuidance = workspaceName ? await prefsStore.getWorkspaceGuidance(workspaceName) : "";
    const detectedScene = detectConversationScene(messages, null, gitStatus);
    const learnedProfile = enableLearning
      ? await statsStore.getLearnedProfile(workspaceName, { scene: detectedScene })
      : { promptHint: "", intentWeights: null };
    const prompts = buildSuggestionPrompts({
      messages,
      count,
      title: typeof params.title === "string" ? params.title : "",
      locale,
      replyStyle,
      customGuidance: typeof params.customGuidance === "string" ? params.customGuidance : "",
      workspaceGuidance,
      learnedHint: learnedProfile.promptHint,
      focusIntent,
      customSteer,
      workspaceContext,
      gitStatus,
      excludeSuggestions,
      draftText,
      selectedText,
      forceRefresh,
    });
    const scene = prompts.scene || detectedScene;
    const schema = buildSuggestionSchema(count);
    const order = resolveProviderOrder(providerPreference, harnessId);
    const tried = [];
    const httpTemperature =
      forceRefresh || excludeSuggestions.length > 0 || customSteer
        ? 0.65
        : isDraftMode || isSelectionMode
          ? 0.45
          : 0.35;

    const loopStartedAt = nowFn();
    const totalBudgetMs = providerPreference === "follow" && order.length > 1 ? timeoutMs + 6_000 : timeoutMs;
    const deadlineAt = loopStartedAt + totalBudgetMs;
    let attemptedProviders = 0;

    try {
      for (const provider of order) {
        if (runState.cancelled || disposed) {
          return { ok: false, reason: "cancelled", message: "Cancelled", tried };
        }

        const now = nowFn();
        const remainingBudgetMs = deadlineAt - now;
        if (attemptedProviders > 0 && remainingBudgetMs < 5_000) {
          break;
        }

        const blockedUntil = cooldownUntil.get(provider) || 0;
        if (!forceRefresh && providerPreference === "follow" && blockedUntil > now) {
          tried.push({ provider, reason: "cooldown" });
          continue;
        }

        let binary = null;
        if (provider !== "local-http") {
          binary = await findBinaryFn(provider);
          if (!binary) {
            tried.push({ provider, reason: "not-installed" });
            if (providerPreference === "follow") {
              cooldownUntil.set(provider, now + PROVIDER_COOLDOWN_MS);
            }
            continue;
          }
        }

        if (typeof params._onProvider === "function") {
          try {
            params._onProvider(provider);
          } catch {
            // ignore
          }
        }

        const invoker = PROVIDER_INVOKERS[provider];
        if (!invoker) continue;

        attemptedProviders += 1;
        const providerTimeoutMs = Math.max(
          MIN_TIMEOUT_MS,
          Math.min(timeoutMs, Math.max(MIN_TIMEOUT_MS, deadlineAt - nowFn())),
        );
        const providerStartedAt = nowFn();
        const result = await invoker({
          binary,
          prompts,
          schema,
          count,
          modelOverride,
          localEndpointUrl: params.localEndpointUrl,
          localEndpointModel: params.localEndpointModel,
          localEndpointApiKey: params.localEndpointApiKey,
          timeoutMs: providerTimeoutMs,
          runState,
          temperature: httpTemperature,
          onPartial: typeof params._onPartial === "function" ? params._onPartial : null,
        });

        if (runState.cancelled || result.reason === "cancelled") {
          return { ok: false, reason: "cancelled", message: "Cancelled", tried };
        }

        const providerElapsedMs = Math.max(0, nowFn() - providerStartedAt);
        if (result.ok && Array.isArray(result.suggestions) && result.suggestions.length > 0) {
          const finalSuggestions = filterExcludedSuggestions(result.suggestions, excludeSuggestions, count);
          cooldownUntil.delete(provider);
          const elapsedMs = Math.max(0, nowFn() - startedAt);
          await statsStore.recordProviderOutcome({ provider, ok: true, elapsedMs: providerElapsedMs });
          if (sessionId && !isEphemeralMode) {
            await diskCache.set(sessionId, {
              seq,
              turnFingerprint,
              suggestions: finalSuggestions,
              provider,
              scene,
              elapsedMs,
              fallback: false,
              updatedAt: nowFn(),
            });
          }
          return {
            ok: true,
            suggestions: finalSuggestions,
            provider,
            scene,
            turnFingerprint,
            elapsedMs,
            fallback: false,
            draftMode: isDraftMode,
            selectionMode: isSelectionMode,
          };
        }

        await statsStore.recordProviderOutcome({
          provider,
          ok: false,
          elapsedMs: providerElapsedMs,
          reason: result.reason || "error",
          message: result.message || "",
        });
        tried.push({ provider, reason: result.reason || "error", message: result.message || "" });
        if (result.reason === "no_credential" && providerPreference === "follow") {
          cooldownUntil.set(provider, nowFn() + PROVIDER_COOLDOWN_MS);
        }
      }

      const lastFailure = tried[tried.length - 1];
      if (fallbackToHeuristics) {
        const heuristic = generateHeuristicSuggestions({
          messages,
          count,
          locale,
          intentWeights: learnedProfile.intentWeights,
          focusIntent,
          customSteer,
          excludeSuggestions,
          draftText,
          selectedText,
          gitStatus,
        });
        if (heuristic.length > 0) {
          return {
            ok: true,
            suggestions: heuristic,
            provider: "local-fallback",
            scene,
            fallback: true,
            draftMode: isDraftMode,
            selectionMode: isSelectionMode,
            fallbackReason: lastFailure?.reason || "no-provider",
            elapsedMs: Math.max(0, nowFn() - startedAt),
            tried,
          };
        }
      }

      const triedSummary = tried
        .filter((item) => item && item.provider)
        .map((item) => `${item.provider}: ${item.reason || "error"}`)
        .join(" · ");

      return {
        ok: false,
        reason: lastFailure?.reason || "no-provider",
        message: lastFailure?.message || "No authenticated local CLI provider succeeded",
        tried,
        triedSummary,
        elapsedMs: Math.max(0, nowFn() - startedAt),
      };
    } finally {
      if (activeRuns.get(runKey) === runState) activeRuns.delete(runKey);
    }
  }

  async function probeProviders(params = {}) {
    const providers = {};
    for (const provider of ALL_CLI_PROVIDERS) {
      const binary = await findBinaryFn(provider);
      providers[provider] = {
        installed: Boolean(binary),
        binary: binary || null,
        cooldownMsRemaining: Math.max(0, (cooldownUntil.get(provider) || 0) - nowFn()),
      };
    }
    const configuredUrl = sanitizeHttpEndpointUrl(params.localEndpointUrl);
    providers["local-http"] = {
      installed: Boolean(configuredUrl),
      binary: configuredUrl || DEFAULT_LOCAL_HTTP_URL,
      cooldownMsRemaining: 0,
      configured: Boolean(configuredUrl),
    };
    const stats = await statsStore.getSummary();
    const prefs = await prefsStore.getPrefs();
    return {
      providers,
      cacheEntries: await diskCache.size(),
      unsupportedModels: [...unsupportedModels],
      stats,
      mutedCount: prefs.mutedSessions.length,
      pinnedCount: prefs.pinnedPrompts.length,
    };
  }

  async function getCached(params = {}) {
    const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
    const seq = Number(params.seq) || 0;
    const turnFingerprint = typeof params.turnFingerprint === "string" ? params.turnFingerprint.trim() : "";
    const hit = await diskCache.get(sessionId, seq, turnFingerprint);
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

  async function recordFeedback(params = {}) {
    await statsStore.recordFeedback(params);
    return { recorded: true };
  }

  async function getStats() {
    return statsStore.getSummary();
  }

  async function clearStats() {
    await statsStore.clear();
    return { cleared: true };
  }

  async function getPrefs() {
    return prefsStore.getPrefs();
  }

  async function togglePin(params = {}) {
    return prefsStore.togglePin(params?.text, params?.workspaceName || "");
  }

  async function setWorkspaceGuidance(params = {}) {
    return prefsStore.setWorkspaceGuidance(params?.workspaceName || "", params?.guidance || "");
  }

  async function setSessionMuted(params = {}) {
    return prefsStore.setSessionMuted(params?.sessionId, Boolean(params?.muted));
  }

  async function clearMutedSessions() {
    return prefsStore.clearMutedSessions();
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
    const locale = typeof params.locale === "string" ? params.locale : "";
    const draftText = sanitizeDraftText(params.draftText);
    const selectedText = draftText ? "" : sanitizeSelectedText(params.selectedText);
    const customSteer = sanitizeCustomSteer(params.customSteer);
    const excludeSuggestions = sanitizeExcludeSuggestions(params.excludeSuggestions);
    const isDraftMode = Boolean(draftText);
    const isSelectionMode = Boolean(selectedText);
    const isEphemeralMode = isDraftMode || isSelectionMode || Boolean(customSteer);
    const maxMessages = Math.max(1, Math.min(MAX_MESSAGES, Number(params.contextMessages) || 8));
    const cleanedMessages = sanitizeMessages(params.messages, maxMessages);
    const turnFingerprint =
      (typeof params.turnFingerprint === "string" && params.turnFingerprint.trim()) ||
      computeTurnFingerprint(cleanedMessages);

    // Fast path: return disk-cached suggestions immediately in <2ms without starting a job.
    if (!forceRefresh && !isEphemeralMode && sessionId && (turnFingerprint || seq > 0)) {
      const cached = await diskCache.get(sessionId, seq, turnFingerprint);
      if (cached && cached.suggestions.length > 0 && !cached.fallback) {
        return {
          status: "done",
          result: {
            ok: true,
            suggestions: cached.suggestions.slice(0, count),
            provider: cached.provider,
            scene: cached.scene || "",
            turnFingerprint: cached.turnFingerprint || turnFingerprint,
            elapsedMs: cached.elapsedMs || 0,
            cached: true,
            fallback: false,
            draftMode: false,
            selectionMode: false,
          },
        };
      }
    }

    const focusIntent =
      typeof params.focusIntent === "string" && VALID_FOCUS_INTENTS.has(params.focusIntent)
        ? params.focusIntent
        : "";
    const detectedScene = cleanedMessages.length > 0 ? detectConversationScene(cleanedMessages) : "general_qa";
    const enableLearning = params.enablePreferenceLearning !== false;
    const workspaceName =
      params.workspaceContext && typeof params.workspaceContext.workspaceName === "string"
        ? params.workspaceContext.workspaceName
        : "";
    const needLocalHeuristics =
      cleanedMessages.length > 0 &&
      (params.includePreview !== false || params.fallbackToHeuristics !== false);
    const previewProfile =
      needLocalHeuristics && enableLearning
        ? await statsStore.getLearnedProfile(workspaceName, { scene: detectedScene })
        : null;
    const localSuggestions = needLocalHeuristics
      ? generateHeuristicSuggestions({
          messages: cleanedMessages,
          count,
          locale,
          intentWeights: previewProfile?.intentWeights || null,
          focusIntent,
          customSteer,
          excludeSuggestions,
          draftText,
          selectedText,
        })
      : [];
    const fallbackSuggestions = params.fallbackToHeuristics !== false ? localSuggestions : [];
    const previewWorthy =
      params.includePreview !== false &&
      isGroundedPreviewContext({
        messages: cleanedMessages,
        draftText,
        selectedText,
        customSteer,
      });
    const heuristicPreview = previewWorthy ? localSuggestions : [];

    // Fast path 2: deduplicate identical in-flight (sessionId, turnFingerprint/seq) requests across tabs/devices!
    if (!forceRefresh && !isEphemeralMode && sessionId && (turnFingerprint || seq > 0)) {
      for (const existing of jobs.values()) {
        const sameTurn =
          turnFingerprint && existing.turnFingerprint
            ? existing.turnFingerprint === turnFingerprint
            : seq > 0 && existing.seq === seq;
        if (
          existing.status === "pending" &&
          existing.sessionId === sessionId &&
          sameTurn &&
          !existing.ephemeral
        ) {
          return {
            status: "pending",
            jobId: existing.jobId,
            activeProvider: existing.activeProvider,
            scene: existing.scene || detectedScene,
            turnFingerprint: existing.turnFingerprint || turnFingerprint,
            deduplicated: true,
            heuristicPreview,
            fallbackSuggestions,
          };
        }
      }
    }

    const jobId = `job-${nowFn()}-${++jobCounter}`;
    const job = {
      jobId,
      sessionId,
      seq,
      turnFingerprint,
      scene: detectedScene,
      draftMode: isDraftMode,
      selectionMode: isSelectionMode,
      ephemeral: isEphemeralMode,
      status: "pending",
      startedAt: nowFn(),
      activeProvider: "",
      partialSuggestions: [],
      result: null,
    };
    jobs.set(jobId, job);
    pruneJobs();

    // Run asynchronously so startSuggest returns immediately (<5ms), avoiding Host IPC timeouts.
    void suggest({
      ...params,
      turnFingerprint,
      _jobId: jobId,
      _onProvider: (provider) => {
        job.activeProvider = provider;
      },
      _onPartial: (partialList) => {
        if (job.status === "pending" && Array.isArray(partialList) && partialList.length > 0) {
          job.partialSuggestions = partialList;
        }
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
      scene: detectedScene,
      turnFingerprint,
      draftMode: isDraftMode,
      selectionMode: isSelectionMode,
      heuristicPreview,
      fallbackSuggestions,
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
      partialSuggestions: job.partialSuggestions.length > 0 ? [...job.partialSuggestions] : [],
      elapsedMs: Math.max(0, nowFn() - job.startedAt),
    };
  }

  function buildSampleMessages(locale = "zh-CN") {
    const isZh = String(locale || "zh-CN").toLowerCase().startsWith("zh");
    return isZh
      ? [
          { role: "user", text: "帮我优化登录接口的错误提示并补上单元测试" },
          { role: "tool", text: "edit_file (src/auth/login.ts)" },
          { role: "assistant", text: "已经完善了登录接口的错误码提示，并在 tests/login.test.ts 补充了 5 条单元测试。" },
        ]
      : [
          { role: "user", text: "Improve login error messages and add unit tests" },
          { role: "tool", text: "edit_file (src/auth/login.ts)" },
          { role: "assistant", text: "Updated login error messages and added 5 unit tests in tests/login.test.ts." },
        ];
  }

  async function startTestSuggest(params = {}) {
    return startSuggest({
      ...params,
      sessionId: "",
      seq: 0,
      forceRefresh: true,
      fallbackToHeuristics: false,
      includePreview: false,
      count: 3,
      messages: buildSampleMessages(params.locale),
    });
  }

  async function testSuggest(params = {}) {
    return suggest({
      ...params,
      sessionId: "",
      seq: 0,
      forceRefresh: true,
      fallbackToHeuristics: false,
      count: 3,
      messages: buildSampleMessages(params.locale),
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
    recordFeedback,
    getStats,
    clearStats,
    getPrefs,
    togglePin,
    setWorkspaceGuidance,
    setSessionMuted,
    clearMutedSessions,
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
  ctx.handle("recordFeedback", async (params) => engine.recordFeedback(params && typeof params === "object" ? params : {}));
  ctx.handle("getStats", async () => engine.getStats());
  ctx.handle("clearStats", async () => engine.clearStats());
  ctx.handle("getPrefs", async () => engine.getPrefs());
  ctx.handle("togglePin", async (params) => engine.togglePin(params && typeof params === "object" ? params : {}));
  ctx.handle("setWorkspaceGuidance", async (params) =>
    engine.setWorkspaceGuidance(params && typeof params === "object" ? params : {}),
  );
  ctx.handle("setSessionMuted", async (params) => engine.setSessionMuted(params && typeof params === "object" ? params : {}));
  ctx.handle("clearMutedSessions", async () => engine.clearMutedSessions());
  ctx.handle("testSuggest", async (params) => engine.testSuggest(params && typeof params === "object" ? params : {}));
  ctx.handle("cancel", async (params) => engine.cancel(params && typeof params === "object" ? params : {}));
  ctx.handle("probeProviders", async (params) => engine.probeProviders(params && typeof params === "object" ? params : {}));

  return () => engine.dispose();
}
