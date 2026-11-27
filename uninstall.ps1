#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$CodexHome = $(if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }),
    [switch]$RestoreBackup
)

$ErrorActionPreference = 'Stop'
$configPath = Join-Path $CodexHome 'config.toml'

function Remove-DirLink([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.LinkType) {
        [System.IO.Directory]::Delete($Path, $false)
    }
}

Write-Host 'Removing Oh My Codex...' -ForegroundColor Cyan
& codex mcp remove ohmy-statusline 2>$null | Out-Null
& codex mcp remove omp-statusline 2>$null | Out-Null

if (Test-Path -LiteralPath $configPath) {
    $lines = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $configPath)
    $inTui = $false
    $out = [System.Collections.Generic.List[string]]::new()
    foreach ($line in $lines) {
        if ($line -match '^\s*\[tui\]\s*$') { $inTui = $true; $out.Add($line); continue }
        if ($line -match '^\s*\[') { $inTui = $false }
        if ($inTui -and $line -match '^\s*(theme|status_line_provider|hide_agent_reasoning|show_raw_agent_reasoning)\s*=') {
            continue
        }
        $out.Add($line)
    }
    [System.IO.File]::WriteAllLines($configPath, $out, (New-Object System.Text.UTF8Encoding($false)))
}

Remove-DirLink (Join-Path $CodexHome 'statusline')
Remove-DirLink (Join-Path $CodexHome 'themes')

if ($RestoreBackup) {
    $backup = Get-ChildItem -LiteralPath $CodexHome -Directory -Filter '.oh-my-codex-backup-*' |
        Sort-Object Name -Descending | Select-Object -First 1
    if ($backup) {
        foreach ($name in @('statusline', 'themes')) {
            $source = Join-Path $backup.FullName $name
            if (Test-Path -LiteralPath $source) {
                Copy-Item -LiteralPath $source -Destination (Join-Path $CodexHome $name) -Recurse -Force
            }
        }
        Copy-Item -LiteralPath (Join-Path $backup.FullName 'config.toml') -Destination $configPath -Force
        Write-Host "Restored backup: $($backup.FullName)" -ForegroundColor DarkGray
    }
}

Write-Host 'Done. Restart Codex.' -ForegroundColor Green
