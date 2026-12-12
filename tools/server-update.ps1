<#
  TKT Water Smart System - automatic server update from GitHub.
  Task Scheduler runs this every 5 minutes on the SERVER PC (see SERVER_SETUP.md). Deploying = tools\deploy.ps1 with the deploy key on the flash drive (signed tag + push to production).

  What it does
    1. git fetch origin <Branch>. Nothing new = exit quietly.
       The new commit must carry a deploy/* tag signed with the flash-drive deploy key (tools\deploy.ps1),
       checked against <root>\allowed_signers. Missing or wrong signature = refuse (exit 1).
    2. Refuses to touch the server if tracked files were edited by hand (exit 1).
    3. git reset --hard origin/<Branch>   (a forced push to roll production back works too)
    4. node --check on the server files. Syntax error = back to the old commit, server is NOT restarted (exit 2).
    5. Ends the node process; tools\server-run.cmd starts it again with the new code.
    6. Waits for /api/health from a NEW process. Not healthy in time = back to the old commit, restart again (exit 2).
    7. TKT Login (central login, login\ folder, port 8790, task "TKT Login" -> tools\login-run.cmd): when the release
       changed login\ and the login server is running, it is restarted the same way and must become healthy too.
  Exit codes: 0 ok or nothing to do, 1 refused/temporary problem (see log), 2 bad release rolled back, 3 server unhealthy even after rollback.
  Log: <root>\logs\update.log   (this file is ASCII only on purpose: Windows PowerShell 5.1 reads BOM-less files as ANSI)
#>
param(
  [string]$Branch = "production",
  [string]$HealthUrl = "http://localhost:8787/api/health",
  [string]$LoginHealthUrl = "http://localhost:8790/api/health",
  [int]$WaitSeconds = 40
)

$repo = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $repo
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "update.log"
$port = ([uri]$HealthUrl).Port
$loginPort = ([uri]$LoginHealthUrl).Port

function Log($message) {
  Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $message)
}
# a problem that repeats every 5 minutes (e.g. no internet) is written once, not 288 times a day
function LogOnce($message) {
  $last = if (Test-Path $log) { Get-Content -Path $log -Tail 1 } else { "" }
  if (-not ([string]$last).EndsWith("  $message")) { Log $message }   # EndsWith, not -like: messages can contain [ ] which are wildcard characters
}
function ListenerPid($p = $port) {
  $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.OwningProcess }
  return $null
}
function Restart-Server($p = $port) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
# healthy = answers 200 AND is a different process than before the restart (otherwise an old, un-killed server would look fine)
function Wait-Healthy($oldPid, $p = $port, $url = $HealthUrl) {
  $deadline = (Get-Date).AddSeconds($WaitSeconds)
  Start-Sleep -Seconds 3
  while ((Get-Date) -lt $deadline) {
    $now = ListenerPid $p
    if ($now -and $now -ne $oldPid) {
      try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3
        if ($r.StatusCode -eq 200) { return $true }
      } catch { }
    }
    Start-Sleep -Seconds 2
  }
  return $false
}
function Short($sha) { return $sha.Substring(0, 7) }

try {
  Set-Location $repo

  if (git status --porcelain --untracked-files=no) {
    LogOnce "ABORT: tracked files were changed by hand on the server - not updating. Fix with: git checkout ."
    exit 1
  }

  $fetchOut = (git fetch --quiet origin $Branch 2>&1 | Out-String).Trim() -replace '\s+', ' '
  if ($LASTEXITCODE -ne 0) { LogOnce ("fetch failed - will retry: {0}" -f $fetchOut); exit 1 }

  $old = (git rev-parse HEAD).Trim()
  $new = (git rev-parse "origin/$Branch").Trim()
  if ($old -eq $new) { exit 0 }

  # Only install a commit that carries a deploy tag signed with the flash-drive key (tools\deploy.ps1).
  # The trusted public key lives OUTSIDE the repository (<root>\allowed_signers), so a push cannot replace it.
  $signers = Join-Path $root "allowed_signers"
  if (-not (Test-Path $signers)) { LogOnce "REFUSED: $signers is missing - cannot check deploy signatures (run tools\setup-server-autoupdate.ps1)"; exit 1 }
  git fetch --quiet origin "refs/tags/deploy/*:refs/tags/deploy/*" 2>$null
  $keygen = ("$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe") -replace '\\','/'
  $signedBy = $null
  foreach ($tag in @(git tag --points-at $new --list "deploy/*")) {
    git -c gpg.format=ssh -c "gpg.ssh.program=$keygen" -c ("gpg.ssh.allowedSignersFile=" + ($signers -replace '\\','/')) verify-tag $tag 2>$null
    if ($LASTEXITCODE -eq 0) { $signedBy = $tag; break }
  }
  if (-not $signedBy) { LogOnce ("REFUSED: {0} has no deploy tag signed with the deploy key - not updating" -f (Short $new)); exit 1 }

  Log ("updating {0} -> {1} ({2})" -f (Short $old), (Short $new), $signedBy)
  git reset --hard --quiet $new
  if ($LASTEXITCODE -ne 0) { Log "ABORT: git reset failed"; exit 1 }

  foreach ($file in @("tools/local-server.mjs", "tools/auth.mjs", "tools/central-auth.mjs", "tools/appstore.mjs", "tools/collect.mjs", "tools/members.mjs", "tools/khanthonews.mjs", "tools/khn-ai.mjs", "tools/embedded-login.mjs", "login/server.mjs", "login/src/auth.mjs", "login/src/sso.mjs", "login/src/releases.mjs")) {
    if ($file.StartsWith("login/") -and -not (Test-Path $file)) { continue }
    node --check $file
    if ($LASTEXITCODE -ne 0) {
      git reset --hard --quiet $old
      Log ("ROLLBACK: syntax error in {0}. Back on {1}, server was not restarted" -f $file, (Short $old))
      exit 2
    }
  }

  # AI meter reading needs @anthropic-ai/sdk (tools/package.json). Install it when the lock file changed or the folder is missing; a failure only disables that feature.
  if ((Test-Path "tools/package-lock.json") -and ((-not (Test-Path "tools/node_modules")) -or (git diff --name-only $old $new -- tools/package-lock.json))) {
    Push-Location tools
    npm ci --omit=dev --no-audit --no-fund *> $null
    if ($LASTEXITCODE -ne 0) { Log "WARNING: npm ci failed - AI meter reading stays off (the rest is fine)" } else { Log "installed tools/node_modules (AI meter reading)" }
    Pop-Location
  }

  # Citizen web app (dist/user): built from web/ without the register. If this fails water users cannot open the web version, but staff are unaffected.
  node tools/build-app.mjs user --no-config *> $null
  if ($LASTEXITCODE -ne 0) { Log "WARNING: could not build dist/user (citizen web app)" } else { Log "built dist/user" }

  # TKT Login: restart only when this release changed login\ and the login server runs on this PC (task "TKT Login")
  $loginRunning = [bool](ListenerPid $loginPort)
  $loginChanged = $loginRunning -and [bool](git diff --name-only $old $new -- login)

  $oldPid = ListenerPid
  Restart-Server
  $ok = Wait-Healthy $oldPid
  if ($ok -and $loginChanged) {
    $oldLogin = ListenerPid $loginPort
    Restart-Server $loginPort
    $ok = Wait-Healthy $oldLogin $loginPort $LoginHealthUrl
    if ($ok) { Log "TKT Login restarted and healthy" } else { Log "TKT Login did not become healthy" }
  }
  if ($ok) {
    Log ("OK: server healthy on {0}" -f (Short $new))
    exit 0
  }

  Log ("ROLLBACK: new release did not become healthy within {0}s. Back on {1}" -f $WaitSeconds, (Short $old))
  git reset --hard --quiet $old
  $badPid = ListenerPid
  Restart-Server
  if ($loginChanged) { Restart-Server $loginPort }
  if (Wait-Healthy $badPid) {
    Log "rolled back, server healthy again"
    exit 2
  }
  Log "CRITICAL: server is not healthy even after rollback - needs a person (see logs\server.log)"
  exit 3
} catch {
  Log ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
