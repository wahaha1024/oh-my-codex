#!/usr/bin/env node
// UserPromptSubmit hook: inject `~/.codex/omp-rules.md` as extra context.
//
// Mirrors OMP's rule files: a plain markdown file whose content rides along
// with every prompt. Absent or empty file = no-op.

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const file = path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex"), "omp-rules.md");

try {
	if (existsSync(file)) {
		const text = readFileSync(file, "utf8").trim();
		if (text) {
			process.stdout.write(
				JSON.stringify({
					hookSpecificOutput: {
						hookEventName: "UserPromptSubmit",
						additionalContext: text,
					},
				}) + "\n",
			);
		}
	}
} catch {
	// A hook must never break the turn.
}