#!/usr/bin/env node
// Oh My Pi style status line for the Codex CLI footer.
//
// Mirrors OMP's `full` status-line preset: same field order, same Nerd Font
// glyphs, same palette, plus context bar, git branch and rate-limit usage.
// Speaks MCP over stdio (newline-delimited JSON-RPC) and answers
// `resources/read` for the advertised statusline URI.
//
// Palette: OMP_PALETTE=dark for the obsidian set; anything else (default) uses
// the light-catppuccin set. install scripts write this env for you.

import { execFileSync } from "node:child_process";
import os from "node:os";

const URI = "ui://omp-statusline/footer";
const TOOL = {
	name: "statusline",
	title: "Oh My Pi Statusline",
	description: "Oh My Pi style status line: session, tokens, cache, rate, cost, context, git, time.",
	inputSchema: { type: "object", properties: {} },
	_meta: { "openai/ui": { entrypoints: [{ type: "statusline", resourceUri: URI }] } },
};

const PALETTES = {
	light: {
		bg: "#dce0e8", sep: "#bcc0cc", brand: "#8839ef", model: "#ea76cb", mode: "#8839ef",
		path: "#179299", host: "#6c6f85", name: "#8839ef", spend: "#209fb5", out: "#8839ef",
		rate: "#209fb5", cache: "#209fb5", cost: "#e64553", ctx: "#7287fd", ctxWarn: "#df8e1d",
		ctxErr: "#d20f39", time: "#8839ef", gitClean: "#40a02b", gitDirty: "#df8e1d",
	},
	dark: {
		bg: "#1a1816", sep: "#4a4642", brand: "#9d7aff", model: "#9d7aff", mode: "#5cd9ff",
		path: "#5cd9ff", host: "#9e9a95", name: "#b8b4af", spend: "#ffc942", out: "#5cd9ff",
		rate: "#5cd9ff", cache: "#9e9a95", cost: "#ffc942", ctx: "#9e9a95", ctxWarn: "#ffc942",
		ctxErr: "#ff5570", time: "#9d7aff", gitClean: "#52e8a0", gitDirty: "#ff8c42",
	},
};
const C = PALETTES[process.env.OMP_PALETTE === "dark" ? "dark" : "light"];

// Nerd Font glyphs, codepoints read off OMP's own renderer (symbolPreset: nerd).
const G = {
	brand: "\u{F0D57}", model: "\u{EC19}", thinking: "\u{F0AA3}", mode: "\u{F2D2}",
	path: "\u{F115}", name: "\u{F0051}", cache: "\u{F1C0}", input: "\u{F090}",
	output: "\u{F08B}", rate: "\u{F0E4}", context: "\u{E70F}", clock: "\u{F017}",
	branch: "\u{F126}",
};
const BAR = "▰";
const EMPTY = "▱";

const RATE_WINDOW_MS = 5000;
const GIT_CACHE_MS = 10000;
const GIT_TIMEOUT_MS = 300;
const threads = new Map();
const gitCache = new Map();

function fmt(value) {
	if (!Number.isFinite(value) || value <= 0) return "0";
	const unit = value >= 1e9 ? [1e9, "B"] : value >= 1e6 ? [1e6, "M"] : value >= 1e3 ? [1e3, "K"] : null;
	if (!unit) return String(Math.round(value));
	const scaled = value / unit[0];
	return `${(scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1)).replace(/\.0$/, "")}${unit[1]}`;
}

function duration(ms) {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	if (h > 0) return `${h}h${m}m`;
	if (m > 0) return `${m}m${s}s`;
	return `${s}s`;
}

function clock(date) {
	const pad = (n) => String(n).padStart(2, "0");
	return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function shortPath(cwd) {
	const home = os.homedir();
	const shown = cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd;
	return shown.length > 40 ? `…${shown.slice(-39)}` : shown;
}

function gitInfo(cwd) {
	if (!cwd) return null;
	const now = Date.now();
	const cached = gitCache.get(cwd);
	if (cached && now - cached.at < GIT_CACHE_MS) return cached.data;
	let data = null;
	try {
		const branch = execFileSync("git", ["-C", cwd, "branch", "--show-current"], {
			timeout: GIT_TIMEOUT_MS, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
		}).trim();
		if (branch) {
			const porcelain = execFileSync("git", ["-C", cwd, "status", "--porcelain"], {
				timeout: GIT_TIMEOUT_MS, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
			});
			const lines = porcelain.split("\n").filter(Boolean);
			data = {
				branch,
				unstaged: lines.filter((l) => /^.[MADRCU]/.test(l)).length,
				staged: lines.filter((l) => /^[MADRCU]/.test(l)).length,
				untracked: lines.filter((l) => l.startsWith("??")).length,
			};
		}
	} catch {
		data = null;
	}
	gitCache.set(cwd, { at: now, data });
	return data;
}

function sample(threadId, outputTokens, now) {
	let state = threads.get(threadId);
	if (!state) {
		state = { firstSeen: now, samples: [] };
		threads.set(threadId, state);
		if (threads.size > 64) {
			const oldest = [...threads.entries()].sort((a, b) => a[1].firstSeen - b[1].firstSeen)[0];
			threads.delete(oldest[0]);
		}
	}
	state.samples.push({ t: now, tokens: outputTokens });
	const cutoff = now - RATE_WINDOW_MS;
	while (state.samples.length > 1 && state.samples[0].t < cutoff) state.samples.shift();
	return state;
}

function rateOf(state, now) {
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
	return { type: "text", props: { color }, children: [value] };
}

function badge(value, color) {
	return { type: "badge", props: { color }, children: [value] };
}

function render(state) {
	const thread = state?.thread ?? {};
	const account = state?.account ?? {};
	const usage = thread.usage ?? {};
	const total = usage.total ?? {};
	const context = usage.context ?? {};
	const now = Date.now();
	const threadId = String(thread.id ?? "unknown");

	const input = Number(total.other_input_tokens ?? 0);
	const output = Number(total.output_tokens ?? 0);
	const cacheRead = Number(total.cache_read_input_tokens ?? 0);
	const cacheWrite = Number(total.cache_write_input_tokens ?? 0);
	const totalInput = Number(total.total_input_tokens ?? input + cacheRead + cacheWrite);
	const cost = Number(usage.cost?.total_cost_usd ?? 0);
	const windowSize = Number(context.context_window_size ?? 0);
	const usedTokens = Number(context.used_tokens ?? 0);

	const perf = sample(threadId, output, now);
	const rate = rateOf(perf, now);

	const parts = [text(G.brand, C.brand)];

	const agentState = String(thread.agent?.state ?? "").trim();
	if (agentState && agentState !== "ready") parts.push(text(`● ${agentState}`, C.ctxWarn));

	const modelName = String(thread.model?.display_name ?? "").trim();
	if (modelName) {
		const level = String(thread.model?.reasoning_level ?? "").trim();
		parts.push(text(`${G.model} ${modelName}${level ? ` · ${G.thinking} ${level}` : ""}`, C.model));
	}

	const modeName = String(thread.permissions?.display_name ?? "").trim();
	if (modeName) parts.push(text(`${G.mode} ${modeName}`, C.mode));

	const cwd = String(thread.workspace?.cwd ?? "").trim();
	if (cwd) {
		parts.push(text(`${G.path} ${shortPath(cwd)}`, C.path));
		const git = gitInfo(cwd);
		if (git?.branch) {
			const dirty = git.unstaged + git.staged + git.untracked > 0;
			const marks = [
				git.unstaged ? `*${git.unstaged}` : "",
				git.staged ? `+${git.staged}` : "",
				git.untracked ? `?${git.untracked}` : "",
			].filter(Boolean).join(" ");
			parts.push(text(`${G.branch} ${git.branch}${marks ? ` ${marks}` : ""}`, dirty ? C.gitDirty : C.gitClean));
		}
	}

	const name = String(thread.name ?? "").trim();
	if (name) parts.push(text(`${G.name} ${name}`, C.name));

	if (totalInput > 0 && cacheRead > 0) {
		parts.push(text(`${G.cache} ${((cacheRead / totalInput) * 100).toFixed(2)}%`, C.cache));
	}
	if (input > 0) parts.push(text(`${G.input} ${fmt(input)}`, C.spend));
	if (output > 0) parts.push(text(`${G.output} ${fmt(output)}`, C.out));
	if (rate) parts.push(text(`${G.rate} ${rate.toFixed(1)} tok/s`, C.rate));
	if (cacheRead > 0) parts.push(text(`${G.cache} ${fmt(cacheRead)}`, C.cache));
	if (Number.isFinite(cost) && cost > 0) parts.push(text(`$${cost.toFixed(2)}`, C.cost));

	if (windowSize > 0 && usedTokens > 0) {
		const percent = (usedTokens / windowSize) * 100;
		const color = percent >= 90 ? C.ctxErr : percent >= 70 ? C.ctxWarn : C.ctx;
		const filled = Math.max(0, Math.min(6, Math.round((percent / 100) * 6)));
		const bar = BAR.repeat(filled) + EMPTY.repeat(6 - filled);
		parts.push(text(`${G.context} ${bar} ${percent.toFixed(1)}%/${fmt(windowSize)}`, color));
	} else if (usedTokens > 0) {
		parts.push(text(`${G.context} ${fmt(usedTokens)}`, C.ctx));
	}

	const limit = account?.rate_limits?.[0]?.primary_limit?.used_percent;
	if (Number.isFinite(Number(limit)) && Number(limit) > 0) {
		parts.push(text(`▲ ${Number(limit).toFixed(0)}%`, Number(limit) >= 80 ? C.ctxErr : C.ctxWarn));
	}

	parts.push(text(`${G.clock} ${duration(now - perf.firstSeen)}`, C.time));
	parts.push(text(`${G.clock} ${clock(new Date(now))}`, C.time));

	if (parts.length === 0) return null;

	const children = [];
	parts.forEach((part, index) => {
		if (index > 0) children.push(text(" · ", C.sep));
		children.push(part);
	});

	return {
		type: "row",
		props: { gap: 1, wrap: "wrap", background: C.bg },
		children,
	};
}

function respond(method, params) {
	if (method === "initialize") {
		return {
			protocolVersion: "2025-06-18",
			capabilities: { tools: {}, resources: {} },
			serverInfo: { name: "omp-statusline", version: "1.2.0" },
		};
	}
	if (method === "ping") return {};
	if (method === "tools/list") return { tools: [TOOL] };
	if (method === "tools/call") {
		if (params?.name !== TOOL.name) throw new Error("Unknown tool name");
		return { content: [{ type: "text", text: `The statusline resource is ${URI}.` }] };
	}
	if (method === "resources/list") return { resources: [{ name: "footer", uri: URI, mimeType: "application/json" }] };
	if (method === "resources/templates/list") return { resourceTemplates: [] };
	if (method === "resources/read") {
		if (params?.uri !== URI) throw new Error("Unknown resource URI");
		const state = params?._meta?.["com.openai/codex-statusline-state"] ?? {};
		let tree = null;
		try {
			tree = render(state);
		} catch (error) {
			process.stderr.write(`omp-statusline render error: ${error?.message ?? error}\n`);
		}
		return { contents: [{ uri: URI, mimeType: "application/json", text: JSON.stringify(tree) }] };
	}
	throw new Error(`Method not found: ${method}`);
}

function send(message) {
	process.stdout.write(`${JSON.stringify(message)}\n`);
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
	if (request.id === undefined) return;
	try {
		send({ jsonrpc: "2.0", id: request.id, result: respond(request.method, request.params ?? {}) });
	} catch (error) {
		send({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: error?.message ?? "Method not found" } });
	}
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	let index;
	while ((index = buffer.indexOf("\n")) >= 0) {
		const line = buffer.slice(0, index).trim();
		buffer = buffer.slice(index + 1);
		if (line) handleLine(line);
	}
});