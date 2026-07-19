param(
  [string]$Repository = $env:KINDLE_DASHBOARD_REPOSITORY,
  [string]$GhPath = (Join-Path $PSScriptRoot 'tools\gh.exe')
)

$ErrorActionPreference = 'Stop'
if (-not $Repository) { throw 'KINDLE_DASHBOARD_REPOSITORY is not configured' }
if (-not (Test-Path $GhPath)) { throw "GitHub CLI was not found: $GhPath" }

$quota = (& node.exe (Join-Path $PSScriptRoot 'quota-export.js')) | ConvertFrom-Json
& $GhPath variable set CODEX_QUOTA_PERCENT --repo $Repository --body ([string]$quota.percent)
& $GhPath variable set CODEX_QUOTA_RESET --repo $Repository --body ([string]$quota.reset)
& $GhPath workflow run dashboard.yml --repo $Repository
"Synced Codex quota: $($quota.percent)% reset $($quota.reset)"
