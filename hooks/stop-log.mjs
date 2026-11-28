#!/usr/bin/env node
// Stop hook: one audit line per finished turn, mirroring OMP's recap trail.

import { appendFileSync, mkdirSync } from "node:fs";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

let payload = "";
try {
	payload = readFileSync(0, "utf8");
} catch {
	process.exit(0);
}

let event = {};
try {
	event = JSON.parse(payload) ?? {};
} catch {}

const home = process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex");
try {
	mkdirSync(home, { recursive: true });
	appendFileSync(
		path.join(home, "omp-turns.log"),
		JSON.stringify({ at: new Date().toISOString(), session: event.session_id ?? null, model: event.model ?? null }) + "\n",
	);
} catch {}