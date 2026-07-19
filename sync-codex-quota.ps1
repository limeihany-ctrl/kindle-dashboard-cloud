param(
  [string]$Repository = $(if ($env:KINDLE_DASHBOARD_REPOSITORY) { $env:KINDLE_DASHBOARD_REPOSITORY } else { 'limeihany-ctrl/kindle-dashboard-cloud' }),
  [string]$GhPath = (Join-Path $PSScriptRoot 'tools\gh.exe'),
  [switch]$TriggerBuild
)

$ErrorActionPreference = 'Stop'
if (-not $Repository) { throw 'KINDLE_DASHBOARD_REPOSITORY is not configured' }
if (-not (Test-Path $GhPath)) { throw "GitHub CLI was not found: $GhPath" }
$env:GH_CONFIG_DIR = Join-Path $PSScriptRoot '.gh-config'

$quota = (& node.exe (Join-Path $PSScriptRoot 'quota-export.js')) | ConvertFrom-Json
& $GhPath variable set CODEX_QUOTA_PERCENT --repo $Repository --body ([string]$quota.percent)
& $GhPath variable set CODEX_QUOTA_RESET --repo $Repository --body ([string]$quota.reset)
if ($TriggerBuild) { & $GhPath workflow run dashboard.yml --repo $Repository }
"Synced Codex quota: $($quota.percent)% reset $($quota.reset)"
