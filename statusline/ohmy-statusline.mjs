#!/usr/bin/env node
// Compact status line for the Codex CLI footer.
// Speaks newline-delimited JSON-RPC (MCP over stdio) and renders a
// right-aligned metrics row from the Codex statusline snapshot.

import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const URI = "ui://ohmy-statusline/footer";
const TOOL = {
  name: "statusline",
  title: "Oh My Codex Statusline",
  description: "Show a compact metrics status line in the Codex footer.",
  inputSchema: { type: "object", properties: {} },
  _meta: {
    "openai/ui": {
      entrypoints: [{ type: "statusline", resourceUri: URI }],
    },
  },
};

const RATE_WINDOW_MS = 5000;
const GIT_CACHE_MS = 10000;
const GIT_TIMEOUT_MS = 300;
// Default: a compact metrics row. Set OHMY_STATUSLINE_FULL=1 for the full
// left-hand segments (host, model, path, git).
const COMPACT = process.env.OHMY_STATUSLINE_FULL !== "1";
const STATUS_BG = "#e0e0e0";
const C = {
  session: "#5a8080",
  model: "#875f87",
  path: "#005f87",
  gitClean: "#005f00",
  gitDirty: "#af5f00",
  mode: "#5a8080",
  cacheHit: "#005f5f",
  input: "#005f5f",
  output: "#af5faf",
  rate: "#af5faf",
  cacheRead: "#005f5f",
  cost: "#af5faf",
  context: "#5f5f87",
  contextWarn: "#9a7326",
  contextError: "#aa5555",
  meta: "#6c6c6c",
  sep: "#808080",
};
// Nerd Font symbols used by the compact status line: cache U+F1C0,
// input U+F090, output U+F08B, throughput U+F0E4, context U+E70F,
// auto U+F0068, clock U+F017.
const I = {
  cache: "\uF1C0",
  input: "\uF090",
  output: "\uF08B",
  rate: "\uF0E4",
  context: "\uE70F",
  auto: "\u{F0068}",
  clock: "\uF017",
  model: "\uEC19",
  branch: "\uF126",
  folder: "\uF115",
  host: "\uF109",
};

/** @type {Map<string, {firstSeen: number, samples: {t: number, tokens: number}[]}>} */
const threadStates = new Map();
const gitCache = new Map();

function formatNumber(value) {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const unit = value >= 1e9 ? [1e9, "B"] : value >= 1e6 ? [1e6, "M"] : value >= 1e3 ? [1e3, "K"] : null;
  if (!unit) return String(Math.round(value));
  const scaled = value / unit[0];
  const text = scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1);
  return `${text.replace(/\.0$/, "")}${unit[1]}`;
}

function formatRate(value) {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return value.toFixed(1);
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 1000) return null;
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d${hours > 0 ? `${hours}h` : ""}`;
  if (hours > 0) return `${hours}h${minutes > 0 ? `${minutes}m` : ""}`;
  if (minutes > 0) return `${minutes}m${seconds > 0 ? `${seconds}s` : ""}`;
  return `${seconds}s`;
}

function clockText(now) {
  const date = new Date(now);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function clean(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
}

function shortenHome(cwd, home) {
  if (!cwd) return "";
  const normalized = path.normalize(cwd);
  const homePath = path.normalize(home);
  if (normalized === homePath) return "~";
  const prefix = homePath.endsWith(path.sep) ? homePath : `${homePath}${path.sep}`;
  const short = normalized.startsWith(prefix) ? `~${normalized.slice(homePath.length)}` : normalized;
  return short.length > 50 ? `…${short.slice(-49)}` : short;
}

function readGit(cwd) {
  const now = Date.now();
  const cached = gitCache.get(cwd);
  if (cached && now - cached.at < GIT_CACHE_MS) return cached.data;

  let data = null;
  const result = spawnSync(
    "git",
    ["-C", cwd, "status", "--porcelain=v2", "--branch"],
    { encoding: "utf8", timeout: GIT_TIMEOUT_MS, windowsHide: true },
  );
  if (!result.error && result.status === 0 && typeof result.stdout === "string") {
    let branch = null;
    let staged = 0;
    let unstaged = 0;
    let untracked = 0;
    for (const line of result.stdout.split(/\r?\n/)) {
      if (line.startsWith("# branch.head ")) {
        branch = line.slice("# branch.head ".length).trim();
      } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
        const xy = line.slice(2, 4);
        if (xy[0] && xy[0] !== "." && xy[0] !== "?") staged += 1;
        if (xy[1] && xy[1] !== "." && xy[1] !== "?") unstaged += 1;
      } else if (line.startsWith("? ")) {
        untracked += 1;
      } else if (line.startsWith("u ")) {
        unstaged += 1;
      }
    }
    if (branch === "(detached)") branch = "detached";
    data = { branch, staged, unstaged, untracked };
  }

  gitCache.set(cwd, { at: now, data });
  return data;
}

function threadState(threadId, now, tokens) {
  let state = threadStates.get(threadId);
  if (!state) {
    state = { firstSeen: now, samples: [] };
    threadStates.set(threadId, state);
    if (threadStates.size > 64) {
      const oldest = [...threadStates.entries()].sort((a, b) => a[1].firstSeen - b[1].firstSeen)[0];
      threadStates.delete(oldest[0]);
    }
  }
  state.samples.push({ t: now, tokens });
  const cutoff = now - RATE_WINDOW_MS;
  while (state.samples.length > 1 && state.samples[0].t < cutoff) state.samples.shift();
  return state;
}

function tokenRate(state, now) {
  if (state.samples.length < 2) return null;
  const first = state.samples[0];
  const last = state.samples[state.samples.length - 1];
  const elapsed = last.t - first.t;
  if (elapsed < 1000) return null;
  const delta = last.tokens - first.tokens;
  if (delta <= 0) return null;
  return (delta / elapsed) * 1000;
}

function text(value, color) {
  return { type: "text", props: color ? { color } : undefined, children: [String(value)] };
}

const DOT = { type: "text", props: { color: C.sep }, children: ["·"] };

function appendSegment(segments, key, color) {
  if (!key) return;
  segments.push(text(key, color));
  segments.push(DOT);
}

function render(state) {
  const thread = state?.thread ?? {};
  const usage = thread.usage ?? {};
  const context = usage.context ?? {};
  const total = usage.total ?? {};
  const now = Date.now();
  const cwd = thread.workspace?.cwd ?? "";
  const home = os.homedir();

  const otherInput = Number(total.other_input_tokens ?? 0);
  const outputTokens = Number(total.output_tokens ?? 0);
  const cacheRead = Number(total.cache_read_input_tokens ?? 0);
  const cacheWrite = Number(total.cache_write_input_tokens ?? 0);
  const totalInput = Number(total.total_input_tokens ?? otherInput + cacheRead + cacheWrite);
  const tokens = otherInput + outputTokens;
  const threadId = String(thread.id ?? "unknown");
  const perf = threadState(threadId, now, tokens);

  const segments = [];

  if (!COMPACT) {
    appendSegment(segments, `${I.host} ${clean(os.hostname())}`, C.meta);

    const modelName = clean(thread.model?.display_name).replace(/\s*\([^)]*\)\s*$/, "");
    if (modelName) {
      const level = clean(thread.model?.reasoning_level);
      appendSegment(segments, `${I.model} ${modelName}${level ? ` · ${level}` : ""}`, C.model);
    }

    const permissionName = clean(thread.permissions?.display_name);
    if (permissionName) {
      appendSegment(segments, `◻ ${permissionName}`, C.mode);
    }

    const shownCwd = shortenHome(cwd, home);
    if (shownCwd) appendSegment(segments, `${I.folder} ${shownCwd}`, C.path);

    if (cwd) {
      const git = readGit(cwd);
      if (git?.branch) {
        const counts = [
          git.unstaged > 0 ? `*${git.unstaged}` : "",
          git.staged > 0 ? `+${git.staged}` : "",
          git.untracked > 0 ? `?${git.untracked}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        const dirty = counts.length > 0;
        appendSegment(segments, `${I.branch} ${git.branch}${counts ? ` ${counts}` : ""}`, dirty ? C.gitDirty : C.gitClean);
      }
    }
  }

  const threadName = clean(thread.name);
  if (threadName) appendSegment(segments, threadName, C.session);

  if (totalInput > 0 && cacheRead > 0) {
    const hitRate = (cacheRead / totalInput) * 100;
    appendSegment(segments, `${I.cache} ${hitRate.toFixed(2)}%`, C.cacheHit);
  }

  if (otherInput > 0) appendSegment(segments, `${I.input} ${formatNumber(otherInput)}`, C.input);
  if (outputTokens > 0) appendSegment(segments, `${I.output} ${formatNumber(outputTokens)}`, C.output);

  const rate = tokenRate(perf, now);
  if (rate) appendSegment(segments, `${I.rate} ${formatRate(rate)} tok/s`, C.rate);

  if (cacheRead > 0) appendSegment(segments, `${I.cache} ${formatNumber(cacheRead)}`, C.cacheRead);

  const cost = Number(usage.cost?.total_cost_usd ?? 0);
  if (Number.isFinite(cost) && cost > 0) {
    appendSegment(segments, `$${cost.toFixed(2)}`, C.cost);
  }

  const windowSize = Number(context.context_window_size ?? 0);
  const usedTokens = Number(context.used_tokens ?? 0);
  if (windowSize > 0) {
    const percent = (usedTokens / windowSize) * 100;
    const color = percent >= 90 ? C.contextError : percent >= 70 ? C.contextWarn : C.context;
    appendSegment(segments, `${I.context} ${percent.toFixed(1)}%/${formatNumber(windowSize)} ${I.auto}`, color);
  } else if (usedTokens > 0) {
    appendSegment(segments, `${I.context} ${formatNumber(usedTokens)}/? ${I.auto}`, C.context);
  }

  const elapsed = formatDuration(now - perf.firstSeen);
  if (elapsed) appendSegment(segments, `${I.clock} ${elapsed}`, C.meta);

  appendSegment(segments, `${I.clock} ${clockText(now)}`, C.meta);

  while (segments.length > 0 && segments[segments.length - 1] === DOT) segments.pop();
  if (segments.length === 0) return null;

  return {
    type: "row",
    props: { gap: 1, wrap: "nowrap", justify: "end", background: STATUS_BG },
    children: segments,
  };
}

function resource(uri, mimeType, textValue) {
  return { contents: [{ uri, mimeType, text: textValue }] };
}

function respond(method, params) {
  if (method === "initialize") {
    return {
      protocolVersion: "2025-06-18",
      capabilities: { tools: {}, resources: {} },
      serverInfo: { name: "ohmy-statusline", version: "1.0" },
    };
  }
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: [TOOL] };
  if (method === "tools/call") {
    if (params?.name !== TOOL.name) throw new Error("Unknown tool name");
    return { content: [{ type: "text", text: `The statusline resource is ${URI}.` }] };
  }
  if (method === "resources/list") {
    return { resources: [{ name: "footer", uri: URI, mimeType: "application/json" }] };
  }
  if (method === "resources/templates/list") return { resourceTemplates: [] };
  if (method === "resources/read") {
    if (params?.uri !== URI) throw new Error("Unknown resource URI");
    const state = params?._meta?.["com.openai/codex-statusline-state"] ?? {};
    let tree = null;
    try {
      tree = render(state);
    } catch (error) {
      process.stderr.write(`ohmy-statusline render error: ${error?.message ?? error}\n`);
    }
    return resource(URI, "application/json", JSON.stringify(tree));
  }
  throw new Error(`Method not found: ${method}`);
}

function main() {
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      handleLine(line);
    }
  });
}

function handleLine(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (!request || typeof request !== "object" || typeof request.method !== "string") {
    send({ jsonrpc: "2.0", id: request?.id ?? null, error: { code: -32600, message: "Invalid request" } });
    return;
  }
  if (request.id === undefined) return; // notification

  try {
    const result = respond(request.method, request.params ?? {});
    send({ jsonrpc: "2.0", id: request.id, result });
  } catch (error) {
    send({
      jsonrpc: "2.0",
      id: request.id,
      error: { code: -32601, message: error?.message ?? "Method not found" },
    });
  }
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

main();
