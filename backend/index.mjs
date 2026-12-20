import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const VALID_PROVIDERS = new Set(["follow", "claude", "codex", "opencode"]);
const ALL_CLI_PROVIDERS = ["claude", "codex", "opencode"];
const MAX_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 1200;
const MAX_LAST_ASSISTANT_CHARS = 2200;
const MAX_TOTAL_CONTEXT_CHARS = 6500;
const MAX_SUGGESTION_CHARS = 160;
const MAX_BUFFER_BYTES = 512 * 1024;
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
    join(home, ".npm-global", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".volta", "bin"),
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
      ? [`${name}.cmd`, `${name}.exe`, `${name}.bat`, name]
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

const VALID_ROLES = new Set(["user", "assistant", "tool", "tool_error"]);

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

  // Iterate from newest to oldest so the latest assistant turn always keeps maximum detail.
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

export function buildSuggestionPrompts({
  messages,
  count = 3,
  title = "",
  locale = "",
}) {
  const clampedCount = Math.max(1, Math.min(3, Number(count) || 3));
  const systemPrompt = [
    "You predict the user's most likely next message in an ongoing AI coding/chat conversation.",
    `Return ONLY valid JSON matching {"suggestions": string[]} with 1 to ${clampedCount} items (prefer ${clampedCount} when clearly distinct next steps exist).`,
    "Rules:",
    "- Write strictly from the USER's perspective (exact text the user would send next to the assistant).",
    "- Match the conversation language automatically (e.g., natural Simplified Chinese if the user writes in Chinese, English if in English).",
    "- Keep each suggestion crisp, natural, and directly actionable (roughly 4–24 words or 6–28 Chinese characters). Avoid stiff filler like '好的，谢谢你，请你帮我…'.",
    "- Order suggestions by likelihood with distinct intents: (1) the single most likely direct next step / approval / answer to the assistant's question, (2) verification, testing, review, or targeted refinement, (3) alternative direction or wrap-up (commit, docs, explain).",
    "- If the assistant just asked a concrete question or offered choices, make the suggestions direct answers to those choices.",
    "- If a recent tool error or specific edited file/command appears in the transcript, ground suggestions in those exact facts.",
    "- Do NOT include numbering, bullet prefixes, markdown fences, or explanations.",
    "- Do NOT invent file paths, commands, or facts not supported by the transcript.",
  ].join("\n");

  const lines = [];
  if (title && typeof title === "string" && title.trim()) {
    lines.push(`Conversation title: ${title.trim().slice(0, 140)}`);
  }
  if (locale && typeof locale === "string" && locale.trim()) {
    lines.push(`UI locale hint (only use if conversation language is ambiguous): ${locale.trim().slice(0, 20)}`);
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
    // Strip markdown code fence if present.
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
    const msg = typeof parsed.result === "string" && parsed.result.trim()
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

export function createSuggestionEngine({
  dataDir = "",
  spawnFn = spawn,
  findBinaryFn = findCliBinary,
  nowFn = Date.now,
} = {}) {
  const cooldownUntil = new Map();
  const unsupportedModels = new Set();
  let activeRun = null;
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

  function cancelActive(reason = "superseded") {
    if (!activeRun) return false;
    const run = activeRun;
    activeRun = null;
    run.cancelled = true;
    run.cancelReason = reason;
    if (run.child) killProcessTree(run.child);
    return true;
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

    const providerPreference =
      typeof params.provider === "string" && VALID_PROVIDERS.has(params.provider)
        ? params.provider
        : "follow";
    const harnessId = typeof params.harnessId === "string" ? params.harnessId : "";
    const modelOverride = sanitizeModelOverride(params.modelOverride);
    const forceRefresh = Boolean(params.forceRefresh);
    const timeoutMs = Math.max(
      MIN_TIMEOUT_MS,
      Math.min(MAX_TIMEOUT_MS, (Number(params.timeoutSec) || 30) * 1000),
    );

    cancelActive("superseded");
    const runState = { child: null, cancelled: false, cancelReason: null };
    activeRun = runState;

    const prompts = buildSuggestionPrompts({
      messages,
      count,
      title: typeof params.title === "string" ? params.title : "",
      locale: typeof params.locale === "string" ? params.locale : "",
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

        let result;
        if (provider === "claude") {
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
          return {
            ok: true,
            suggestions: result.suggestions,
            provider,
            elapsedMs: Math.max(0, nowFn() - startedAt),
          };
        }

        tried.push({ provider, reason: result.reason || "error", message: result.message || "" });
        if (result.reason === "no_credential" && providerPreference === "follow") {
          cooldownUntil.set(provider, nowFn() + PROVIDER_COOLDOWN_MS);
        }
      }

      const lastFailure = tried[tried.length - 1];
      return {
        ok: false,
        reason: lastFailure?.reason || "no-provider",
        message: lastFailure?.message || "No authenticated local CLI provider succeeded",
        tried,
        elapsedMs: Math.max(0, nowFn() - startedAt),
      };
    } finally {
      if (activeRun === runState) activeRun = null;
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
    return { providers };
  }

  function dispose() {
    disposed = true;
    cancelActive("dispose");
  }

  return {
    suggest,
    cancel: () => ({ cancelled: cancelActive("client") }),
    probeProviders,
    dispose,
  };
}

export function activate(ctx) {
  const dataDir = ctx && typeof ctx.dataDir === "string" && ctx.dataDir.length > 0 ? ctx.dataDir : "";
  const engine = createSuggestionEngine({ dataDir });

  ctx.handle("suggest", async (params) => engine.suggest(params && typeof params === "object" ? params : {}));
  ctx.handle("cancel", async () => engine.cancel());
  ctx.handle("probeProviders", async () => engine.probeProviders());

  return () => engine.dispose();
}
