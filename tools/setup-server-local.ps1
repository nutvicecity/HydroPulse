# TKT Water Smart System - set this PC up as the always-on test server (run ONCE, in PowerShell as Administrator).
# Keep this file ASCII only (Windows PowerShell 5.1 reads a file without BOM as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File C:\Users\Public\VSCD\TKT\tools\setup-server-local.ps1
#
# What it does (see SERVER_SETUP.md for the full story):
#   1. creates a local account "tktsvc" (hidden from the login screen) - you type its password, nothing is stored in this file
#   2. creates D:\TKT (or C:\TKT) with permissions for tktsvc + Administrators + SYSTEM only
#   3. clones this repository (current branch) into <root>\app and copies the data that is not in git
#   4. stops the sleep / hibernate timers
#   5. registers the Task Scheduler job "TKT Server" (starts at boot, restarts node if it dies) and starts it
# It does NOT push to GitHub and does NOT enable auto-update (no "production" branch yet).
param(
  [string]$Source = "C:\Users\Public\VSCD\TKT",
  [string]$Root = ""
)
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this in PowerShell as Administrator (right click Start -> Terminal (Admin))." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "node is not on PATH. Install Node.js LTS for all users first (winget install OpenJS.NodeJS.LTS)." }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "git is not on PATH." }

if (-not $Root) { $Root = if (Test-Path "D:\") { "D:\TKT" } else { "C:\TKT" } }
Write-Host "Server folder: $Root"

# 1. service account
if (-not (Get-LocalUser -Name tktsvc -ErrorAction SilentlyContinue)) {
  $pw = Read-Host "Choose a password for the tktsvc account (long, not used elsewhere, write it down)" -AsSecureString
  New-LocalUser -Name tktsvc -Password $pw -PasswordNeverExpires -UserMayNotChangePassword -AccountNeverExpires -Description "TKT server" | Out-Null
  Add-LocalGroupMember -Group "Users" -Member tktsvc
  $k = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList'
  New-Item -Path $k -Force | Out-Null
  New-ItemProperty -Path $k -Name tktsvc -Value 0 -PropertyType DWord -Force | Out-Null
} else {
  $pw = Read-Host "tktsvc already exists - type its password (needed to register the task)" -AsSecureString
}
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))

# 2. folders (a previous failed run may have locked them: take ownership + reset permissions so this run can write)
if (Test-Path $Root) {
  takeown /F $Root /R /D Y | Out-Null
  icacls $Root /reset /T /C | Out-Null
  icacls $Root /grant "Administrators:(OI)(CI)F" /T /C | Out-Null
}
New-Item -ItemType Directory -Force "$Root\data","$Root\logs","$Root\backup" | Out-Null

# 3. code + data not in git
if (-not (Test-Path "$Root\app\.git")) {
  git -c safe.directory='*' clone $Source "$Root\app"
  if ($LASTEXITCODE -ne 0) { throw "git clone failed" }
}
foreach ($f in "customers.js") {
  $s = Join-Path $Source "web\js\$f"
  if (Test-Path $s) { Copy-Item $s "$Root\app\web\js\$f" -Force }
}
foreach ($f in "pipe-lines.json","users.json") {
  $s = Join-Path $Source "data\$f"
  if ((Test-Path $s) -and -not (Test-Path "$Root\data\$f")) { Copy-Item $s "$Root\data\$f" }
}
git config --system --add safe.directory "$($Root -replace '\\','/')/app"
# build the citizen web app BEFORE locking the folder; lock it afterwards (only tktsvc + Administrators + SYSTEM)
Push-Location "$Root\app"; node tools\build-app.mjs user | Out-Null; $buildCode = $LASTEXITCODE; Pop-Location
if ($buildCode -ne 0) { throw "build-app.mjs failed (exit $buildCode)" }
# Lock the ROOT only, then make every child inherit from it. (Applying the (OI)(CI) grants with /T fails on files
# and leaves them with an empty access list - nobody, not even tktsvc, can read them.)
icacls $Root /inheritance:r /grant:r "tktsvc:(OI)(CI)F" /grant:r "Administrators:(OI)(CI)F" /grant:r "SYSTEM:(OI)(CI)F" | Out-Null
icacls "$Root\*" /reset /T /C /Q | Out-Null
$acl = icacls "$Root\app\tools\server-run.cmd" 2>&1 | Out-String
Write-Host "Permissions on server-run.cmd:`n$acl"
if ($acl -notmatch 'tktsvc') { throw "tktsvc has no access to $Root\app\tools\server-run.cmd - permissions were not applied" }

# 4. never sleep
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /h off

# 5a. let tktsvc run a scheduled task without being logged on ("Log on as a batch job").
#     Windows Home has no secpol.msc, so edit the user-rights policy with secedit.
$sid = (New-Object Security.Principal.NTAccount("tktsvc")).Translate([Security.Principal.SecurityIdentifier]).Value
$cfg = Join-Path $env:TEMP "tkt-rights.inf"; $db = Join-Path $env:TEMP "tkt-rights.sdb"
secedit /export /cfg $cfg /areas USER_RIGHTS | Out-Null
$lines = Get-Content $cfg
$has = $false
$lines = $lines | ForEach-Object {
  if ($_ -match '^SeBatchLogonRight\s*=') { $has = $true; if ($_ -notmatch [regex]::Escape($sid)) { "$_,*$sid" } else { $_ } } else { $_ }
}
if (-not $has) { $lines = $lines | ForEach-Object { $_; if ($_ -match '^\[Privilege Rights\]') { "SeBatchLogonRight = *$sid" } } }
$lines | Set-Content $cfg -Encoding Unicode
secedit /configure /db $db /cfg $cfg /areas USER_RIGHTS | Out-Null
Remove-Item $cfg,$db -ErrorAction SilentlyContinue
Write-Host "Granted 'Log on as a batch job' to tktsvc"

# 5. task
Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Unregister-ScheduledTask -TaskName "TKT Server" -Confirm:$false -ErrorAction SilentlyContinue
$a = New-ScheduledTaskAction -Execute "$Root\app\tools\server-run.cmd"
$t = New-ScheduledTaskTrigger -AtStartup
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "TKT Server" -Action $a -Trigger $t -Settings $s -User tktsvc -Password $plain | Out-Null
$plain = $null
Start-ScheduledTask -TaskName "TKT Server"
Start-Sleep 15
try { Write-Host ("health: " + (Invoke-WebRequest -UseBasicParsing http://localhost:8787/api/health).Content) }
catch { Write-Host "health check FAILED: $($_.Exception.Message)"; Write-Host "Task result: $((Get-ScheduledTaskInfo 'TKT Server').LastTaskResult)  (267011 = task has not run yet; 0x80070569 / 0x8007052E = tktsvc cannot log on as a batch job)"; Write-Host "Log: $Root\logs\server.log" }
Write-Host "Done. Reboot once WITHOUT logging in to Windows, wait 2-3 minutes, then open the https link from the phone."
