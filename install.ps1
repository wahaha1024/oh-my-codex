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
    [ValidateSet('ohmy-light', 'ohmy-dark', 'ohmy-light-soft')]
    [string]$Theme = 'ohmy-light',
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
if ($version -lt [version]'0.173.0') {
    throw "Codex $version is too old. Oh My Codex needs 0.173.0 or newer (justify support)."
}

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

Write-Host "Registering MCP server ohmy-statusline..." -ForegroundColor DarkGray
& codex mcp remove ohmy-statusline 2>$null | Out-Null
& codex mcp add ohmy-statusline -- node (Join-Path $CodexHome 'statusline\ohmy-statusline.mjs') | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "codex mcp add failed with exit code $LASTEXITCODE"
}

& codex features enable tui_extensions_statusline 2>$null | Out-Null

$lines = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $configPath)
Set-TomlValue $lines 'features' 'tui_extensions_statusline' 'true'
Set-TomlValue $lines 'tui' 'theme' ('"' + $Theme + '"')
Set-TomlValue $lines 'tui' 'status_line_provider' '{ server = "ohmy-statusline", tool = "statusline" }'
Set-TomlValue $lines 'tui' 'hide_agent_reasoning' 'false'
Set-TomlValue $lines 'tui' 'show_raw_agent_reasoning' 'true'
[System.IO.File]::WriteAllLines($configPath, $lines, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Config updated. Backup: $backupDir" -ForegroundColor DarkGray

if (-not $NoDoctor) {
    Write-Host ''
    & (Join-Path $CodexHome 'statusline\doctor.ps1')
}

Write-Host ''
Write-Host "Done. Restart Codex: exit the TUI, then run codex." -ForegroundColor Green
