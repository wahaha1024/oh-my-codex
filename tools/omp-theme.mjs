#!/usr/bin/env node
// Export any Oh My Pi builtin theme as a syntect `.tmTheme` for Codex.
//
//   node tools/omp-theme.mjs --list
//   node tools/omp-theme.mjs dark-dracula > themes/dark-dracula.tmTheme
//
// Reads OMP's own palette table, so colors stay identical to what the OMP TUI
// draws. `PI_TUI_DEFAULTS` overrides the defaults.json location.

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const CANDIDATES = [
	process.env.PI_TUI_DEFAULTS,
	path.join(os.homedir(), ".omp", "plugins", "node_modules", "@oh-my-pi", "pi-tui", "src", "theme", "defaults.json"),
	path.join(os.homedir(), ".omp", "natives", "node_modules", "@oh-my-pi", "pi-tui", "src", "theme", "defaults.json"),
].filter(Boolean);

const source = CANDIDATES.find((file) => existsSync(file));
if (!source) {
	console.error("omp-theme: cannot find pi-tui defaults.json; set PI_TUI_DEFAULTS");
	process.exit(2);
}

const themes = JSON.parse(readFileSync(source, "utf8"));
const ids = Object.keys(themes);

const arg = process.argv[2];
if (!arg || arg === "--list") {
	for (const id of ids) console.log(id);
	process.exit(0);
}

const theme = themes[arg];
if (!theme) {
	console.error(`omp-theme: unknown theme "${arg}"`);
	process.exit(2);
}

const vars = theme.vars ?? {};
const pick = (...names) => {
	for (const name of names) if (vars[name]) return vars[name];
	return Object.values(vars)[0] ?? "#000000";
};

const bg = pick("base", "background", "bg0");
const fg = pick("text", "foreground", "fg");
const roles = {
	caret: pick("mauve", "pink", "blue", "accent"),
	selection: pick("surface1", "surface0", "bg1"),
	lineHighlight: pick("surface0", "mantle", "bg1"),
	gutter: bg,
	gutterForeground: pick("overlay0", "overlay1", "comment"),
	comment: pick("overlay0", "overlay1", "comment"),
	keyword: pick("mauve", "red", "pink", "accent"),
	string: pick("green", "teal"),
	number: pick("peach", "yellow", "orange"),
	function: pick("blue", "sapphire", "teal"),
	type: pick("yellow", "peach", "mauve"),
	variable: fg,
	punctuation: pick("overlay1", "overlay0"),
	invalid: pick("red", "maroon"),
};

const esc = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const themeName = theme.name ?? arg;
const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>name</key>
  <string>${esc(themeName)}</string>
  <key>settings</key>
  <array>
    <dict>
      <key>settings</key>
      <dict>
        <key>background</key><string>${bg}</string>
        <key>foreground</key><string>${fg}</string>
        <key>caret</key><string>${roles.caret}</string>
        <key>selection</key><string>${roles.selection}</string>
        <key>lineHighlight</key><string>${roles.lineHighlight}</string>
        <key>gutter</key><string>${roles.gutter}</string>
        <key>gutterForeground</key><string>${roles.gutterForeground}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>comment</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.comment}</string>
        <key>fontStyle</key>
        <string>italic</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>keyword, storage, storage.type, storage.modifier</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.keyword}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>string, string.quoted</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.string}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>constant.numeric, constant.language, constant.character</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.number}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>entity.name.function, support.function</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.function}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>entity.name.type, entity.name.class, support.type, support.class</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.type}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>variable, variable.parameter</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.variable}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>punctuation, meta.brace</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.punctuation}</string>
      </dict>
    </dict>
    <dict>
      <key>scope</key>
      <string>invalid, invalid.illegal</string>
      <key>settings</key>
      <dict>
        <key>foreground</key>
        <string>${roles.invalid}</string>
      </dict>
    </dict>
  </array>
</dict>
</plist>
`;
process.stdout.write(body);