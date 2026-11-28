#!/usr/bin/env node
// PreToolUse hook: audit shell commands and refuse destructive patterns.
//
// Every command is appended to `~/.codex/omp-audit.log` (JSON lines). Patterns
// that can wipe a machine are refused with a block decision. Disable with
// OMP_GATE=off.

import { appendFileSync, mkdirSync } from "node:fs";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const DESTRUCTIVE = [
	/\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+(\/(\s|$)|\/\*|~(\s|$)|\$HOME)(\s|$)/,
	/\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+\/(etc|usr|var|boot|bin|lib|home)\b/,
	/\b(mkfs|fdisk|diskpart)\b/i,
	/\bformat\s+[a-z]:/i,
	/\bdd\s+.*of=\/dev\/(sd|nvme|mmcblk)/,
	/>\s*\/dev\/(sd|nvme|mmcblk)/,
	/\b:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;?\s*:/,
];

let payload = "";
try {
	payload = readFileSync(0, "utf8");
} catch {
	process.exit(0);
}

let event = null;
try {
	event = JSON.parse(payload);
} catch {
	process.exit(0);
}

if (process.env.OMP_GATE === "off") process.exit(0);

const command = typeof event?.tool_input?.command === "string" ? event.tool_input.command : "";
if (!command) process.exit(0);

const home = process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex");
try {
	mkdirSync(home, { recursive: true });
	appendFileSync(
		path.join(home, "omp-audit.log"),
		JSON.stringify({ at: new Date().toISOString(), cwd: event?.cwd, command }) + "\n",
	);
} catch {}

if (DESTRUCTIVE.some((pattern) => pattern.test(command))) {
	process.stdout.write(
		JSON.stringify({
			decision: "block",
			reason: "omp-gate: 拒绝执行可能破坏主机的命令。设 OMP_GATE=off 可关闭。",
		}) + "\n",
	);
}