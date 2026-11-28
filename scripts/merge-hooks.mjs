#!/usr/bin/env node
// Merge oh-my-codex hook registrations into `<CODEX_HOME>/hooks.json`.
//
// Usage: node scripts/merge-hooks.mjs <codexHome> <hooksSourceDir>
//
// Existing entries are preserved; ours are appended once. Hooks are registered
// against copies installed under `<codexHome>/omp/hooks`, never the checkout.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [, , codexHomeArg, sourceDirArg] = process.argv;
if (!codexHomeArg || !sourceDirArg) {
	console.error("usage: node scripts/merge-hooks.mjs <codexHome> <hooksSourceDir>");
	process.exit(1);
}

const codexHome = path.resolve(codexHomeArg);
const sourceDir = path.resolve(sourceDirArg);
const targetDir = path.join(codexHome, "omp", "hooks");
mkdirSync(targetDir, { recursive: true });

const SCRIPTS = ["user-prompt.mjs", "gate.mjs", "stop-log.mjs"];
for (const name of SCRIPTS) {
	const src = path.join(sourceDir, name);
	if (existsSync(src)) copyFileSync(src, path.join(targetDir, name));
}

const hooksFile = path.join(codexHome, "hooks.json");
let config = {};
if (existsSync(hooksFile)) {
	try {
		config = JSON.parse(readFileSync(hooksFile, "utf8"));
	} catch {
		console.error(`merge-hooks: ${hooksFile} is not valid JSON; refusing to touch it`);
		process.exit(2);
	}
}
config.hooks ??= {};

const EVENTS = {
	UserPromptSubmit: "user-prompt.mjs",
	PreToolUse: "gate.mjs",
	Stop: "stop-log.mjs",
};

for (const [event, script] of Object.entries(EVENTS)) {
	const installed = path.join(targetDir, script);
	// Absolute node path (hooks run without the caller PATH). No quoting: every
	// path here is space-free, and cmd.exe mangles quoted executables passed through
	// `cmd /c`. sh gets forward slashes, cmd.exe gets the native form.
	const posix = (p) => p.replaceAll("\\", "/");
	const command = `${posix(process.execPath)} ${posix(installed)}`;
	const commandWindows = `${process.execPath} ${installed}`;
	const list = config.hooks[event] ?? [];
	const fresh = { hooks: [{ type: "command", command, commandWindows, timeout: 10 }] };
	config.hooks[event] = list.filter((entry) => !JSON.stringify(entry).includes(script));
	config.hooks[event].push(fresh);
}

writeFileSync(hooksFile, `${JSON.stringify(config, null, 2)}\n`);
console.log(`merge-hooks: ${hooksFile} updated (${Object.keys(EVENTS).join(", ")})`);