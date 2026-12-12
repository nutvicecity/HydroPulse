# TKT Water Smart System - let this server update itself from GitHub (run ONCE, in PowerShell as Administrator,
# after tools\setup-server-local.ps1). Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File C:\Users\Public\VSCD\TKT\tools\setup-server-autoupdate.ps1
#
# After this, deploying from any PC = tools\deploy.ps1 with the deploy key on the flash drive (tools\deploy-key-create.ps1).
# The server checks GitHub every 5 minutes (tools\server-update.ps1): new commit -> signed deploy tag? -> syntax check ->
# restart -> health check, and rolls back by itself if the new version does not come up. Log: <root>\logs\update.log
#
# What it does
#   0. trusts the flash-drive deploy key: writes its PUBLIC key to <root>\allowed_signers (outside the repository)
#   1. creates a read-only deploy key at <root>\deploy_key (private key never leaves this PC)
#   2. adds the public key to the GitHub repo with gh (read-only) - or tells you how to add it by hand
#   3. points <root>\app at GitHub over SSH with that key
#   4. registers the Task Scheduler job "TKT Update" (every 5 minutes, as tktsvc) and runs it once
param(
  [string]$Root = "D:\TKT",
  [string]$Repo = "nutvicecity/tkt-water-smart-system",
  [string]$Branch = "production",
  [string]$SignerPub = ""
)
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this in PowerShell as Administrator." }
if (-not (Test-Path "$Root\app\.git")) { throw "$Root\app not found - run tools\setup-server-local.ps1 first." }
if (-not (Get-LocalUser -Name tktsvc -ErrorAction SilentlyContinue)) { throw "account tktsvc not found - run tools\setup-server-local.ps1 first." }

$sshDir = "$env:SystemRoot\System32\OpenSSH"

# 0. trusted deploy signer (public key from tools\deploy-key-create.ps1)
if (-not $SignerPub) {
  foreach ($p in "F:\tkt-deploy\tkt_deploy_key.pub", "C:\Users\Public\VSCD\tkt-deploy-key.pub") { if (Test-Path $p) { $SignerPub = $p; break } }
}
if (-not $SignerPub -or -not (Test-Path $SignerPub)) { throw "Deploy public key not found - run tools\deploy-key-create.ps1 first, or pass -SignerPub <file.pub>." }
$signerLine = (Get-Content $SignerPub -Raw).Trim()
if ($signerLine -notmatch '^ssh-ed25519 ') { throw "$SignerPub is not an ssh-ed25519 public key" }
('tkt-deploy namespaces="git" ' + $signerLine) | Set-Content "$Root\allowed_signers" -Encoding ASCII
Write-Host "Trusted deploy key:"; & "$sshDir\ssh-keygen.exe" -l -f $SignerPub
$key = "$Root\deploy_key"
$rootFwd = $Root -replace '\\','/'

# 1. deploy key (owned by tktsvc: OpenSSH refuses a private key that another user owns)
if (-not (Test-Path $key)) {
  & "$sshDir\ssh-keygen.exe" -q -t ed25519 -f $key -N '""' -C "tkt-server"
  if ($LASTEXITCODE -ne 0) { throw "ssh-keygen failed" }
}
icacls $key /setowner tktsvc | Out-Null
icacls $key /inheritance:r /grant:r "tktsvc:F" /grant:r "SYSTEM:F" /grant:r "Administrators:F" | Out-Null
# ssh-keygen also gives the admin who ran it an explicit entry; OpenSSH running as tktsvc then calls the key
# "unprotected" and git fetch fails. Only tktsvc, SYSTEM and Administrators may stay.
icacls $key /remove:g $env:USERNAME | Out-Null
$pub = (Get-Content "$key.pub" -Raw).Trim()

# 2. add the public key to GitHub (read-only)
$added = $false
$ErrorActionPreference = "Continue"   # gh/git write to stderr; PowerShell 5.1 would turn that into a terminating error
if (Get-Command gh -ErrorAction SilentlyContinue) {
  $list = gh repo deploy-key list -R $Repo 2>$null | Out-String
  $keyBody = ($pub -split ' ')[1]
  if ($list -match [regex]::Escape($keyBody)) { $added = $true; Write-Host "Deploy key already on GitHub" }
  else {
    gh repo deploy-key add "$key.pub" -R $Repo -t "tkt-server (this PC)"
    if ($LASTEXITCODE -eq 0) { $added = $true; Write-Host "Added read-only deploy key to GitHub" }
  }
}
if (-not $added) {
  Write-Host "Add this key on GitHub: repo -> Settings -> Deploy keys -> Add deploy key (do NOT tick 'Allow write access'):"
  Write-Host $pub
  Read-Host "Press Enter after it is added"
}

# 3. app -> GitHub over SSH with the deploy key
git -C "$Root\app" remote set-url origin "git@github.com:$Repo.git"
git -C "$Root\app" config core.sshCommand "C:/Windows/System32/OpenSSH/ssh.exe -i $rootFwd/deploy_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$rootFwd/known_hosts"

# 4. update task (as tktsvc)
$pw = Read-Host "Type the tktsvc password (to register the update task)" -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))
Unregister-ScheduledTask -TaskName "TKT Update" -Confirm:$false -ErrorAction SilentlyContinue
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Root\app\tools\server-update.ps1`" -Branch $Branch"
$t = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "TKT Update" -Action $a -Trigger $t -Settings $s -User tktsvc -Password $plain | Out-Null
$plain = $null

Write-Host "Running the first update now (up to ~1 minute)..."
Start-ScheduledTask -TaskName "TKT Update"
$deadline = (Get-Date).AddSeconds(120)
do { Start-Sleep 5; $st = (Get-ScheduledTask -TaskName "TKT Update").State } while ($st -eq "Running" -and (Get-Date) -lt $deadline)
Write-Host ("Update task result: {0}  (0 = ok/nothing new, 1 = refused or cannot reach GitHub, 2 = rolled back, 3 = server down)" -f (Get-ScheduledTaskInfo -TaskName "TKT Update").LastTaskResult)
if (Test-Path "$Root\logs\update.log") { Write-Host "--- update.log"; Get-Content "$Root\logs\update.log" -Tail 10 }
Write-Host ("Server now on: " + (git -C "$Root\app" log --oneline -1))
try { Write-Host ("health: " + (Invoke-WebRequest -UseBasicParsing http://localhost:8787/api/health).Content) } catch { Write-Host "health check FAILED: $($_.Exception.Message)" }
