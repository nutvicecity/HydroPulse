# TKT Login (central login) on the municipal server - run ONCE, in PowerShell as Administrator, AFTER the deploy
# that brought the login\ folder (check that D:\TKT\app\login\server.mjs exists).
# Keep this file ASCII only (Windows PowerShell 5.1 reads a file without BOM as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File D:\TKT\app\tools\setup-login-local.ps1
#
# What it does (see MOVE_LOGIN_TO_NATAL.md):
#   1. creates <root>\login-data (accounts of the central login - starts EMPTY, the old cloud server is gone)
#   2. makes a new random SSO secret and writes it to BOTH <root>\login.env (login side) and <root>\server.env (water side)
#      - the secret is never printed; a copy of the old server.env is kept as server.env.bak-<time>
#   3. points the water server at the login server on this PC: TKT_CENTRAL_INTERNAL=http://127.0.0.1:8790
#   4. registers the Task Scheduler job "TKT Login" (tktsvc, at boot) -> tools\login-run.cmd, and starts it
#   5. restarts the water server so it reads the new server.env
# Afterwards: open http://localhost:8790/login.html ON THIS PC to create the first admin account,
# then add the Cloudflare Tunnel routes (MOVE_LOGIN_TO_NATAL.md).
param(
  [string]$Root = "",
  [string]$CentralPublic = "https://www.thakhantho.com/login"
)
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this in PowerShell as Administrator (right click Start -> Terminal (Admin))." }
if (-not $Root) { $Root = if (Test-Path "D:\TKT\app") { "D:\TKT" } else { "C:\TKT" } }
$app = Join-Path $Root "app"
if (-not (Test-Path "$app\login\server.mjs")) { throw "$app\login\server.mjs not found - deploy the release that contains login\ first (tools\deploy.ps1), wait 5 minutes, then run this again." }
if (-not (Test-Path "$app\tools\login-run.cmd")) { throw "$app\tools\login-run.cmd not found - deploy first." }
Write-Host "Server folder: $Root"

# 1. data folder (inherits the locked permissions of <root>: tktsvc + Administrators + SYSTEM)
New-Item -ItemType Directory -Force "$Root\login-data" | Out-Null

# 2. shared SSO secret (reuse the one in login.env if this script already ran)
$loginEnv = Join-Path $Root "login.env"
$secret = $null
if (Test-Path $loginEnv) {
  foreach ($l in Get-Content $loginEnv) { if ($l -match '^SSO_SECRET_TKT_WATER_PROD=(.+)$') { $secret = $Matches[1].Trim() } }
}
if (-not $secret) {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = -join ($bytes | ForEach-Object { $_.ToString("x2") })
}
$utf8 = New-Object Text.UTF8Encoding($false)
$loginLines = @(
  "# TKT Login settings (NOT in git). Written by tools\setup-login-local.ps1",
  "# Secret shared with the water server (same value as TKT_SSO_SECRET in server.env)",
  "SSO_SECRET_TKT_WATER_PROD=$secret"
)
if (Test-Path $loginEnv) {
  $loginLines = @(Get-Content $loginEnv | Where-Object { $_ -notmatch '^SSO_SECRET_TKT_WATER_PROD=' }) + "SSO_SECRET_TKT_WATER_PROD=$secret"
}
[IO.File]::WriteAllLines($loginEnv, [string[]]$loginLines, $utf8)

# 3. water server settings: replace only these keys, keep every other line (LINE bot, DeepSeek ...)
$serverEnv = Join-Path $Root "server.env"
$set = [ordered]@{
  "TKT_AUTH" = "central"
  "TKT_CENTRAL_INTERNAL" = "http://127.0.0.1:8790"
  "TKT_CENTRAL_PUBLIC" = $CentralPublic
  "TKT_SSO_CLIENT" = "tkt-water-prod"
  "TKT_SSO_SECRET" = $secret
  # the task "TKT Login" runs the login server from now on - the water server stops starting it itself (tools\embedded-login.mjs)
  "TKT_EMBED_LOGIN" = "off"
}
$lines = @()
if (Test-Path $serverEnv) {
  Copy-Item $serverEnv ("{0}.bak-{1:yyyyMMdd-HHmmss}" -f $serverEnv, (Get-Date))
  $lines = @(Get-Content $serverEnv)
}
$done = @{}
$lines = @($lines | ForEach-Object {
  $line = $_
  foreach ($k in $set.Keys) { if ($line -match ("^" + $k + "=")) { $line = "$k=" + $set[$k]; $done[$k] = $true } }
  $line
})
foreach ($k in $set.Keys) { if (-not $done[$k]) { $lines += "$k=" + $set[$k] } }
if (-not ($lines | Where-Object { $_ -match '^TKT_PUBLIC_URL=' })) { $lines += "TKT_PUBLIC_URL=https://water.thakhantho.com,https://www.thakhantho.com" }
[IO.File]::WriteAllLines($serverEnv, [string[]]$lines, $utf8)
$secret = $null
Write-Host "Wrote $loginEnv and updated $serverEnv (old copy kept as server.env.bak-*)"

# 4. task "TKT Login" as tktsvc (it already has 'Log on as a batch job' from setup-server-local.ps1)
$pw = Read-Host "Type the password of the tktsvc account (needed to register the task)" -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))
Get-NetTCPConnection -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Unregister-ScheduledTask -TaskName "TKT Login" -Confirm:$false -ErrorAction SilentlyContinue
$a = New-ScheduledTaskAction -Execute "$app\tools\login-run.cmd"
$t = New-ScheduledTaskTrigger -AtStartup
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "TKT Login" -Action $a -Trigger $t -Settings $s -User tktsvc -Password $plain | Out-Null
$plain = $null
Start-ScheduledTask -TaskName "TKT Login"
Start-Sleep 8
try { Write-Host ("login health: " + (Invoke-WebRequest -UseBasicParsing http://localhost:8790/api/health).Content) }
catch { Write-Host "login health check FAILED: $($_.Exception.Message)"; Write-Host "Task result: $((Get-ScheduledTaskInfo 'TKT Login').LastTaskResult)"; Write-Host "Log: $Root\logs\login.log" }

# 5. restart the water server (server-run.cmd brings it back and reads the new server.env)
Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep 10
try { Write-Host ("water health: " + (Invoke-WebRequest -UseBasicParsing http://localhost:8787/api/health).Content) }
catch { Write-Host "water health check FAILED: $($_.Exception.Message) - see $Root\logs\server.log" }

Write-Host ""
Write-Host "Next:"
Write-Host "  1. On THIS PC open http://localhost:8790/login.html and create the first admin account."
Write-Host "  2. Cloudflare -> Tunnels -> add the routes for login.thakhantho.com and www.thakhantho.com (MOVE_LOGIN_TO_NATAL.md)."
