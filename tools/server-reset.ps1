# TKT Water Smart System - WIPE the server PC completely so it can be installed again from scratch.
# Run in PowerShell as Administrator ON THE SERVER PC. Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File tools\server-reset.ps1            # asks you to type WIPE-TKT first
#   powershell -ExecutionPolicy Bypass -File tools\server-reset.ps1 -KeepAccount   # keep the tktsvc account (reuse its password later)
#
# What it removes (NOTHING is backed up - that is the point):
#   - the Task Scheduler jobs "TKT Server" and "TKT Update", the node process that serves port 8787
#   - the whole server folder (D:\TKT or C:\TKT): app, data, logs, backup, keys, allowed_signers
#   - the local account tktsvc (unless -KeepAccount) with its profile, and the git "safe.directory" entry of the old app folder
# It does NOT touch: Windows itself, Node.js, Git, your own files, Tailscale/cloudflared (remove those yourself if you do not want them).
# Afterwards follow SERVER_FRESH_INSTALL.md part B (setup-server-local.ps1, setup-server-autoupdate.ps1, server.env, cloudflared).
param(
  [string]$Root = "",
  [switch]$KeepAccount,
  [string]$Confirm = ""
)
$ErrorActionPreference = "Continue"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this in PowerShell as Administrator (right click Start -> Terminal (Admin))." }
if (-not $Root) { $Root = if (Test-Path "D:\TKT") { "D:\TKT" } elseif (Test-Path "C:\TKT") { "C:\TKT" } else { "" } }
if ($Root -and ($Root -notmatch '^[A-Za-z]:\\[^\\]+$')) { throw "Refusing to wipe '$Root' - the server folder must be a top-level folder such as D:\TKT" }

Write-Host ""
Write-Host "This will DELETE the TKT server on this PC for good:" -ForegroundColor Yellow
Write-Host "  folder   : $(if ($Root) { $Root } else { '(none found)' })"
Write-Host "  tasks    : TKT Server, TKT Update"
Write-Host "  account  : $(if ($KeepAccount) { 'tktsvc is kept' } else { 'tktsvc is removed' })"
Write-Host "No backup is made."
if (-not $Confirm) { $Confirm = Read-Host "Type WIPE-TKT to continue (anything else cancels)" }
if ($Confirm -ne "WIPE-TKT") { Write-Host "Cancelled. Nothing was changed."; return }

# 1. stop the jobs and the server process
foreach ($name in "TKT Server", "TKT Update") {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "removed task: $name"
  }
}
Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'local-server\.mjs|server-update' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'server-run\.cmd' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

# 2. the folder (the server folder is locked to tktsvc: take ownership and reset permissions first)
if ($Root -and (Test-Path $Root)) {
  takeown /F $Root /R /D Y | Out-Null
  icacls $Root /reset /T /C /Q | Out-Null
  icacls $Root /grant "Administrators:(OI)(CI)F" /T /C /Q | Out-Null
  Remove-Item -LiteralPath $Root -Recurse -Force -ErrorAction SilentlyContinue
  if (Test-Path $Root) { Write-Host "WARNING: $Root could not be removed completely (a file is in use?). Reboot and run this script again." -ForegroundColor Red }
  else { Write-Host "removed folder: $Root" }
}
$gitCfg = (Get-Command git -ErrorAction SilentlyContinue)
if ($gitCfg -and $Root) { git config --system --unset-all safe.directory ($Root -replace '\\', '/') + "/app" 2>$null }

# 3. the service account
if (-not $KeepAccount -and (Get-LocalUser -Name tktsvc -ErrorAction SilentlyContinue)) {
  Get-CimInstance Win32_UserProfile -ErrorAction SilentlyContinue | Where-Object { $_.LocalPath -like "*\tktsvc" } | ForEach-Object { Remove-CimInstance -InputObject $_ -ErrorAction SilentlyContinue }
  Remove-LocalUser -Name tktsvc -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList' -Name tktsvc -ErrorAction SilentlyContinue
  Write-Host "removed account: tktsvc"
}

Write-Host ""
Write-Host "Done. The PC no longer has a TKT server. Next: SERVER_FRESH_INSTALL.md part B (install again from the flash drive copy)." -ForegroundColor Green
