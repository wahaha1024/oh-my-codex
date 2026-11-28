#!/usr/bin/env bash
# Install the Oh My Codex status line and themes into a Codex CLI home.
#
# Links this repository into CODEX_HOME (symlink) so later edits take effect
# after a TUI restart. Use --copy on machines that should keep an independent copy.
#
#   ./install.sh                                # omp status line + light-catppuccin theme
#   ./install.sh -s ohmy -t ohmy-light          # original Oh My status line
#   ./install.sh -s omp  -t obsidian            # OMP dark
set -euo pipefail

CODEX_HOME="${CODEX_HOME:-$HOME/.codex}"
THEME="light-catppuccin"
STATUSLINE="omp"
MODE="link"
RUN_DOCTOR=1

while [ $# -gt 0 ]; do
  case "$1" in
    -t|--theme) THEME="$2"; shift 2 ;;
    -s|--statusline) STATUSLINE="$2"; shift 2 ;;
    --copy) MODE="copy"; shift ;;
    --no-doctor) RUN_DOCTOR=0; shift ;;
    -h|--help) sed -n '3,10p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

case "$THEME" in
  ohmy-light|ohmy-dark|ohmy-light-soft|light-catppuccin|obsidian) ;;
  *) echo "unsupported theme: $THEME" >&2; exit 2 ;;
esac
case "$STATUSLINE" in
  omp|ohmy) ;;
  *) echo "unsupported status line: $STATUSLINE (omp|ohmy)" >&2; exit 2 ;;
esac

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG="$CODEX_HOME/config.toml"

[ -f "$CONFIG" ] || { echo "Codex config not found: $CONFIG. Run codex once first." >&2; exit 1; }

VERSION_TEXT="$(codex --version 2>&1 | head -1)"
VERSION="$(printf '%s' "$VERSION_TEXT" | sed -n 's/.*\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p')"
[ -n "$VERSION" ] || { echo "cannot parse codex version: $VERSION_TEXT" >&2; exit 1; }
awk -v v="$VERSION" 'BEGIN { split(v, a, "."); exit !(a[1]*10000 + a[2]*100 + a[3] >= 17200) }' \
  || { echo "codex $VERSION is too old; needs 0.172.0 or newer" >&2; exit 1; }

if [ "$STATUSLINE" = "omp" ]; then
  SCRIPT="omp-statusline.mjs"; SERVER="omp-statusline"
else
  SCRIPT="ohmy-statusline.mjs"; SERVER="ohmy-statusline"
fi
case "$THEME" in
  obsidian|ohmy-dark) PALETTE="dark" ;;
  *) PALETTE="light" ;;
esac

BACKUP="$CODEX_HOME/.oh-my-codex-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$CONFIG" "$BACKUP/config.toml"

echo "Oh My Codex installer"
echo "  repository: $REPO"
echo "  codex home: $CODEX_HOME"
echo "  mode:       $MODE"
echo "  statusline: $STATUSLINE ($SERVER)"
echo "  theme:      $THEME (palette: $PALETTE)"
echo

for name in statusline themes; do
  target="$CODEX_HOME/$name"
  if [ -L "$target" ] || [ -e "$target" ]; then
    if [ -L "$target" ]; then
      echo "Replacing existing $name link..."
      rm -f "$target"
    else
      echo "Backing up $name..."
      mv "$target" "$BACKUP/$name"
    fi
  fi
done

if [ "$MODE" = "copy" ]; then
  cp -R "$REPO/statusline" "$CODEX_HOME/statusline"
  cp -R "$REPO/themes" "$CODEX_HOME/themes"
else
  ln -s "$REPO/statusline" "$CODEX_HOME/statusline"
  ln -s "$REPO/themes" "$CODEX_HOME/themes"
fi

echo "Registering MCP server $SERVER..."
codex mcp remove ohmy-statusline >/dev/null 2>&1 || true
codex mcp remove omp-statusline >/dev/null 2>&1 || true
codex mcp add "$SERVER" -- node "$CODEX_HOME/statusline/$SCRIPT" >/dev/null

codex features enable tui_extensions_statusline >/dev/null 2>&1 || true

echo "Installing hooks (rules, gate, turn log)..."
node "$REPO/scripts/merge-hooks.mjs" "$CODEX_HOME" "$REPO/hooks"

THEME="$THEME" SERVER="$SERVER" PALETTE="$PALETTE" STATUSLINE="$STATUSLINE" CONFIG="$CONFIG" node - <<'NODE'
const fs = require("node:fs");
const path = process.env.CONFIG;
const theme = process.env.THEME;
const server = process.env.SERVER;
const palette = process.env.PALETTE;
const statusline = process.env.STATUSLINE;

const lines = fs.readFileSync(path, "utf8").split("\n");

// TOML treats `tui.x = v` as defining table `tui`; a later [tui] header would
// repeat it. Fold every dotted tui key into the table first.
const dotted = new Map();
for (let i = lines.length - 1; i >= 0; i--) {
  const m = /^\s*tui\.([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(lines[i]);
  if (m) {
    dotted.set(m[1], m[2].trim());
    lines.splice(i, 1);
  }
}

function setValue(section, key, value) {
  let start = -1;
  let end = lines.length;
  if (section) {
    const header = `[${section}]`;
    start = lines.findIndex((l) => l.trim() === header);
    if (start === -1) {
      if (lines.length && lines[lines.length - 1] !== "") lines.push("");
      lines.push(header);
      start = lines.length - 1;
      end = lines.length;
    } else {
      for (let i = start + 1; i < lines.length; i++) {
        if (/^\s*\[/.test(lines[i])) { end = i; break; }
      }
    }
  } else {
    const first = lines.findIndex((l) => /^\s*\[/.test(l));
    if (first !== -1) end = first;
  }
  const pattern = new RegExp("^\\s*" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*=");
  const scanStart = section ? start + 1 : 0;
  for (let i = scanStart; i < end; i++) {
    if (pattern.test(lines[i])) {
      lines[i] = `${key} = ${value}`;
      return;
    }
  }
  lines.splice(end, 0, `${key} = ${value}`);
}

for (const [k, v] of dotted) setValue("tui", k, v);

setValue("features", "tui_extensions_statusline", "true");
setValue("features", "runtime_metrics", "true");
setValue("", "suppress_unstable_features_warning", "true");
setValue("tui", "theme", `"${theme}"`);
setValue("tui", "status_line_provider", `{ server = "${server}", tool = "statusline" }`);
setValue("tui", "terminal_title", JSON.stringify(["spinner", "model", "project"]));
setValue("tui", "hide_agent_reasoning", "false");
setValue("tui", "show_raw_agent_reasoning", "true");
if (statusline === "omp") setValue(`mcp_servers.${server}.env`, "OMP_PALETTE", `"${palette}"`);

fs.writeFileSync(path, lines.join("\n"));
console.log("Config updated. Backup: " + path.replace(/\/config\.toml$/, "/.oh-my-codex-backup-*"));
NODE

echo "Config updated. Backup: $BACKUP"

if [ "$RUN_DOCTOR" = "1" ] && command -v pwsh >/dev/null 2>&1; then
  echo
  pwsh -NoProfile -File "$CODEX_HOME/statusline/doctor.ps1" || true
fi

echo
echo "Done. Restart Codex: exit the TUI, then run codex."