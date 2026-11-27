#requires -Version 5.1
# Post-upgrade health check for the Oh My Codex status line and themes.

$ErrorActionPreference = 'Stop'

$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$configPath = Join-Path $codexHome 'config.toml'
$configText = if (Test-Path -LiteralPath $configPath) { Get-Content -Raw -LiteralPath $configPath } else { '' }
$server = if ($configText -match '(?ms)status_line_provider\s*=\s*\{[^}]*server\s*=\s*"([^"]+)"') { $Matches[1] } else { 'ohmy-statusline' }
$providerPath = Join-Path $codexHome "statusline\$server.mjs"
$providerUri = if ($server -match '^omp-') { 'ui://omp-statusline/footer' } else { 'ui://ohmy-statusline/footer' }
$themePaths = @(
    (Join-Path $codexHome 'themes\ohmy-dark.tmTheme'),
    (Join-Path $codexHome 'themes\ohmy-light-soft.tmTheme'),
    (Join-Path $codexHome 'themes\ohmy-light.tmTheme'),
    (Join-Path $codexHome 'themes\light-catppuccin.tmTheme'),
    (Join-Path $codexHome 'themes\obsidian.tmTheme')
)

$script:failed = 0
function Pass([string]$message) { Write-Host "[PASS] $message" -ForegroundColor Green }
function Fail([string]$message) { Write-Host "[FAIL] $message" -ForegroundColor Red; $script:failed++ }

Write-Host "Oh My Codex doctor" -ForegroundColor Cyan
Write-Host "CODEX_HOME: $codexHome"
Write-Host ''

# 1. Codex CLI version
$versionText = $null
try {
    $versionText = (& codex --version 2>&1) -join ' '
} catch {
    Fail "codex is not runnable: $($_.Exception.Message)"
}

if ($versionText) {
    if ($versionText -match '(\d+)\.(\d+)\.(\d+)') {
        $version = [version]("{0}.{1}.{2}" -f $Matches[1], $Matches[2], $Matches[3])
        if ($version -ge [version]'0.172.0') {
            Pass "codex $version (>= 0.172.0)"
        } else {
            Fail "codex $version is older than 0.172.0; status line providers are unavailable"
        }
    } else {
        Fail "cannot parse codex version: $versionText"
    }
}

# 2. Experimental feature
try {
    $features = (& codex features list 2>&1) -join "`n"
    if ($features -match '(?m)^\s*tui_extensions_statusline\s+experimental\s+true\s*$') {
        Pass "feature tui_extensions_statusline is enabled"
    } else {
        Fail "feature tui_extensions_statusline is not enabled. Run: codex features enable tui_extensions_statusline"
    }
} catch {
    Fail "codex features list failed: $($_.Exception.Message)"
}

# 3. MCP registration
try {
    $mcp = (& codex mcp get $server 2>&1) -join "`n"
    if ($LASTEXITCODE -eq 0 -and $mcp -match '(?m)^\s*enabled:\s*true\s*$') {
        Pass "MCP server $server is registered and enabled"
    } else {
        Fail "MCP server $server is missing or disabled"
    }
} catch {
    Fail "codex mcp get $server failed: $($_.Exception.Message)"
}

# 4. Provider file and syntax
if (Test-Path -LiteralPath $providerPath) {
    Pass "provider file exists: $providerPath"
    & node --check $providerPath 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Pass "provider file passes node --check"
    } else {
        Fail "provider file has a syntax error: $providerPath"
    }
} else {
    Fail "provider file is missing: $providerPath"
}

# 5. Provider protocol replay
if (Test-Path -LiteralPath $providerPath) {
    $snapshot = '{"app":{"cli_version":"0.172.0","display_mode":"standard"},"config":{"statusline_items":[]},"thread":{"id":"doctor","name":"doctor","agent":{"state":"ready"},"model":{"display_name":"doctor","reasoning_level":"high"},"workspace":{"cwd":"C:\\\\doctor"},"usage":{"context":{"context_window_size":100000,"used_tokens":1000},"total":{"total_input_tokens":2000,"cache_read_input_tokens":1000,"cache_write_input_tokens":0,"other_input_tokens":1000,"output_tokens":500}}}}'
    $frame = '{"jsonrpc":"2.0","id":1,"method":"resources/read","params":{"uri":"' + $providerUri + '","_meta":{"com.openai/codex-statusline-state":' + $snapshot + '}}}'
    try {
        $reply = ($frame | & node $providerPath 2>&1) -join "`n"
        $response = $reply | ConvertFrom-Json
        $contents = $response.result.contents
        if ($contents.Count -eq 1 -and $contents[0].mimeType -eq 'application/json' -and $contents[0].text -match '"type":"row"') {
            Pass "provider replay returned a valid status line tree"
        } else {
            Fail "provider replay returned an unexpected response"
        }
    } catch {
        Fail "provider replay failed: $($_.Exception.Message)"
    }
}

# 6. Theme files
foreach ($themePath in $themePaths) {
    if (Test-Path -LiteralPath $themePath) {
        try {
            [xml]$themeXml = Get-Content -Raw -LiteralPath $themePath
            if ($themeXml.plist -and $themeXml.plist.dict) {
                Pass "theme file is valid XML: $themePath"
            } else {
                Fail "theme file is not a plist document: $themePath"
            }
        } catch {
            Fail "theme file cannot be parsed: $($_.Exception.Message)"
        }
    } else {
        Fail "theme file is missing: $themePath"
    }
}

# 7. Config selection
if (Test-Path -LiteralPath $configPath) {
    $configText = Get-Content -Raw -LiteralPath $configPath
    if ($configText -match '(?m)^\s*theme\s*=\s*"(ohmy-light|ohmy-dark|ohmy-light-soft|light-catppuccin|obsidian)"\s*$') {
        Pass "config selects an Oh My Codex theme"
    } else {
        Fail "config does not select an Oh My Codex theme. Add: [tui] theme = `"ohmy-light`""
    }
    $providerPattern = '(?ms)^\s*\[tui\].*?status_line_provider\s*=\s*\{[^}]*server\s*=\s*"' + [regex]::Escape($server) + '"[^}]*\}'
    if ($configText -match $providerPattern) {
        Pass "config selects the $server provider"
    } else {
        Fail "config does not select the $server provider"
    }
} else {
    Fail "config file is missing: $configPath"
}

Write-Host ''
if ($script:failed -eq 0) {
    Write-Host "All checks passed." -ForegroundColor Green
    exit 0
} else {
    Write-Host "$($script:failed) check(s) failed." -ForegroundColor Red
    exit 1
}
