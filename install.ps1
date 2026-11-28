#requires -Version 5.1
<#
Install the Oh My Codex status line and themes into a Codex CLI home.

Default mode links the repository into %CODEX_HOME% (junction on Windows,
symlink elsewhere) so later edits in this repository take effect after a TUI
restart. Use -Copy on machines that should keep an independent copy.
#>
[CmdletBinding()]
param(
    [string]$CodexHome = $(if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }),
    [ValidateSet('ohmy-light', 'ohmy-dark', 'ohmy-light-soft', 'light-catppuccin', 'obsidian')]
    [string]$Theme = 'light-catppuccin',
    [ValidateSet('omp', 'ohmy')]
    [string]$StatusLine = 'omp',
    [switch]$Copy,
    [switch]$NoDoctor
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$configPath = Join-Path $CodexHome 'config.toml'

if (-not (Test-Path -LiteralPath $configPath)) {
    throw "Codex config not found: $configPath. Run Codex once first."
}

$versionText = (& codex --version 2>&1) -join ' '
if ($versionText -notmatch '(\d+)\.(\d+)\.(\d+)') {
    throw "Cannot parse codex version: $versionText"
}
$version = [version]("{0}.{1}.{2}" -f $Matches[1], $Matches[2], $Matches[3])
if ($version -lt [version]'0.172.0') {
    throw "Codex $version is too old. Oh My Codex needs 0.172.0 or newer (status line providers)."
}

$statuslineScript = if ($StatusLine -eq 'omp') { 'omp-statusline.mjs' } else { 'ohmy-statusline.mjs' }
$serverName = if ($StatusLine -eq 'omp') { 'omp-statusline' } else { 'ohmy-statusline' }
$darkPalette = $Theme -in @('obsidian', 'ohmy-dark')

function Remove-DirLink([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.LinkType) {
        [System.IO.Directory]::Delete($Path, $false)
    }
}

function New-DirLink([string]$Path, [string]$Target) {
    if ($env:OS -eq 'Windows_NT') {
        New-Item -ItemType Junction -Path $Path -Target $Target | Out-Null
    } else {
        New-Item -ItemType SymbolicLink -Path $Path -Target $Target | Out-Null
    }
}

function Set-TomlValue {
    param(
        [System.Collections.Generic.List[string]]$Lines,
        [string]$Section,
        [string]$Key,
        [string]$Value
    )

    $start = -1
    $end = $Lines.Count
    if ($Section) {
        for ($i = 0; $i -lt $Lines.Count; $i++) {
            if ($Lines[$i] -match ('^\s*\[' + [regex]::Escape($Section) + '\]\s*$')) {
                $start = $i
                break
            }
        }
        if ($start -ge 0) {
            for ($i = $start + 1; $i -lt $Lines.Count; $i++) {
                if ($Lines[$i] -match '^\s*\[') { $end = $i; break }
            }
        } else {
            if ($Lines.Count -gt 0 -and $Lines[$Lines.Count - 1] -ne '') { $Lines.Add('') }
            $Lines.Add("[$Section]")
            $start = $Lines.Count - 1
            $end = $Lines.Count
        }
    } else {
        for ($i = 0; $i -lt $Lines.Count; $i++) {
            if ($Lines[$i] -match '^\s*\[') { $end = $i; break }
        }
    }

    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*='
    $scanStart = if ($Section) { $start + 1 } else { 0 }
    for ($i = $scanStart; $i -lt $end; $i++) {
        if ($Lines[$i] -match $pattern) {
            $Lines[$i] = "$Key = $Value"
            return
        }
    }
    $Lines.Insert($end, "$Key = $Value")
}

Write-Host "Oh My Codex installer" -ForegroundColor Cyan
Write-Host "  repository: $repo"
Write-Host "  codex home: $CodexHome"
Write-Host "  mode:       $(if ($Copy) { 'copy' } else { 'link' })"
Write-Host "  theme:      $Theme"
Write-Host ''

$backupDir = Join-Path $CodexHome ('.oh-my-codex-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
Copy-Item -LiteralPath $configPath -Destination (Join-Path $backupDir 'config.toml') -Force

foreach ($name in @('statusline', 'themes')) {
    $target = Join-Path $CodexHome $name
    if (Test-Path -LiteralPath $target) {
        $item = Get-Item -LiteralPath $target -Force
        if ($item.LinkType) {
            Write-Host "Replacing existing $name link..." -ForegroundColor DarkGray
            [System.IO.Directory]::Delete($target, $false)
        } else {
            Write-Host "Backing up $name..." -ForegroundColor DarkGray
            Move-Item -LiteralPath $target -Destination (Join-Path $backupDir $name)
        }
    }
}

if ($Copy) {
    Copy-Item -LiteralPath (Join-Path $repo 'statusline') -Destination (Join-Path $CodexHome 'statusline') -Recurse
    Copy-Item -LiteralPath (Join-Path $repo 'themes') -Destination (Join-Path $CodexHome 'themes') -Recurse
} else {
    New-DirLink (Join-Path $CodexHome 'statusline') (Join-Path $repo 'statusline')
    New-DirLink (Join-Path $CodexHome 'themes') (Join-Path $repo 'themes')
}

Write-Host "Registering MCP server $serverName..." -ForegroundColor DarkGray
& codex mcp remove ohmy-statusline 2>$null | Out-Null
& codex mcp remove omp-statusline 2>$null | Out-Null
& codex mcp add $serverName -- node (Join-Path $CodexHome "statusline\$statuslineScript") | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "codex mcp add failed with exit code $LASTEXITCODE"
}

& codex features enable tui_extensions_statusline 2>$null | Out-Null

Write-Host "Installing hooks (rules, gate, turn log)..." -ForegroundColor DarkGray
$mergeHooks = Join-Path $repo 'scripts\merge-hooks.mjs'
if (Test-Path -LiteralPath $mergeHooks) {
    & node $mergeHooks $CodexHome (Join-Path $repo 'hooks')
    if ($LASTEXITCODE -ne 0) { throw "merge-hooks failed with exit code $LASTEXITCODE" }
} else {
    Write-Host "  scripts/merge-hooks.mjs missing; skipping hooks" -ForegroundColor Yellow
}

$lines = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $configPath)

# Fold top-level `tui.<key> = ...` lines into the [tui] table first: TOML treats
# a dotted key as defining the table, so a later [tui] header would repeat it.
$dottedTui = [ordered]@{}
for ($i = $lines.Count - 1; $i -ge 0; $i--) {
    if ($lines[$i] -match '^\s*tui\.([A-Za-z0-9_]+)\s*=\s*(.+)$') {
        $dottedTui[$Matches[1]] = $Matches[2].Trim()
        $lines.RemoveAt($i)
    }
}
foreach ($k in $dottedTui.Keys) { Set-TomlValue $lines 'tui' $k $dottedTui[$k] }

Set-TomlValue $lines 'features' 'tui_extensions_statusline' 'true'
Set-TomlValue $lines 'features' 'runtime_metrics' 'true'
Set-TomlValue $lines '' 'suppress_unstable_features_warning' 'true'
Set-TomlValue $lines 'tui' 'theme' ('"' + $Theme + '"')
Set-TomlValue $lines 'tui' 'status_line_provider' ('{ server = "' + $serverName + '", tool = "statusline" }')
Set-TomlValue $lines 'tui' 'terminal_title' '["spinner", "model", "project"]'
Set-TomlValue $lines 'tui' 'hide_agent_reasoning' 'false'
Set-TomlValue $lines 'tui' 'show_raw_agent_reasoning' 'true'
if ($StatusLine -eq 'omp') {
    Set-TomlValue $lines "mcp_servers.$serverName.env" 'OMP_PALETTE' ('"' + $(if ($darkPalette) { 'dark' } else { 'light' }) + '"')
}
[System.IO.File]::WriteAllLines($configPath, $lines, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Config updated. Backup: $backupDir" -ForegroundColor DarkGray

if (-not $NoDoctor) {
    Write-Host ''
    & (Join-Path $CodexHome 'statusline\doctor.ps1')
}

Write-Host ''
Write-Host "Done. Restart Codex: exit the TUI, then run codex." -ForegroundColor Green
