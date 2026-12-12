<#
  TKT Water Smart System - deploy the CURRENT working tree to the test cloud server over SSH (push-based, for the TEST server only).
  The production server pulls from GitHub instead (SERVER_SETUP.md). Nothing has to be committed to use this script.

    .\tools\deploy-droplet.ps1 -HostIp 203.0.113.5 -Bootstrap   first time: set up the server, then deploy
    .\tools\deploy-droplet.ps1 -HostIp 203.0.113.5              every later deploy
    .\tools\deploy-droplet.ps1 -HostIp 203.0.113.5 -DryRun      build the package and print what would happen, touches no server

  Which customer register the server uses  (-Register):
    keep    (default) whatever the server already has (first time: the 20-member SAMPLE register)
    sample  put the sample register back
    real    upload THIS machine's real register (web/js/customers.js, ~2,700 residents with names and addresses) + data/meter-geo.json if the server has none.
            The register is never part of the git package: it travels over scp/SSH only, is stored root:tkt mode 640 as /var/lib/tkt/customers.register.js,
            and the web server only hands it out to logged-in staff/admin accounts (citizens and anonymous visitors get 401/403). Later deploys keep it (-Register keep).

  What is uploaded: web/ + tools/local-server.mjs + auth.mjs + package.json/lock (git ls-files -co --exclude-standard, so ignored files such as the REAL
  customer register web/js/customers.js and data/ are never sent). The server gets the 20-member SAMPLE register instead.
  The new version is unpacked next to the old one, started, and checked at /api/health. If it does not come up the old version is put back.
  ASCII only on purpose (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#>
param(
  [Parameter(Mandatory = $true)][string]$HostIp,
  [string]$User = "root",
  [string]$Key = (Join-Path $env:USERPROFILE ".ssh\tkt_droplet"),
  [switch]$Bootstrap,
  [switch]$DryRun,
  [ValidateSet("keep", "real", "sample")][string]$Register = "keep"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

if ($HostIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "HostIp must be an IPv4 address like 203.0.113.5" }
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }
$hostName = ($HostIp -replace '\.', '-') + ".sslip.io"

# ---- 1) package the working tree ----
$files = git ls-files -co --exclude-standard -- web tools/local-server.mjs tools/auth.mjs tools/central-auth.mjs tools/appstore.mjs tools/collect.mjs tools/members.mjs tools/package.json tools/package-lock.json tools/droplet-deploy.sh tools/droplet-shell.sh
if ($LASTEXITCODE -ne 0) { throw "git ls-files failed" }
$files = @($files | Where-Object { $_ -and (Test-Path $_) })
# The citizen web app (what water users open in a browser) is the built "user" app: no register, no back-office pages. It is built here and shipped as dist/user.
node tools/build-app.mjs user --no-config | Out-Null
if ($LASTEXITCODE -ne 0) { throw "building the citizen web app failed (tools/build-app.mjs user)" }
$dist = @(Get-ChildItem -Path (Join-Path $repo "dist\user") -Recurse -File | ForEach-Object { $_.FullName.Substring($repo.Length + 1).Replace("\", "/") })
if ($dist.Count -lt 10) { throw "dist/user looks empty" }
if ($dist | Where-Object { $_ -match 'customers\.js$' }) { throw "refusing to deploy: the built citizen app contains a customer register" }
$files = @($files) + $dist
if ($files -contains "web/js/customers.js") { throw "refusing to deploy the real customer register (web/js/customers.js is not ignored)" }
if ($files.Count -lt 20) { throw "file list looks too short ($($files.Count)) - run from the repository" }

$tmp = Join-Path $env:TEMP ("tkt-deploy-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Path $tmp | Out-Null
$list = Join-Path $tmp "files.txt"
[System.IO.File]::WriteAllLines($list, $files, (New-Object System.Text.UTF8Encoding($false)))
$tar = Join-Path $tmp "tkt-app.tar"
# Windows' own tar.exe by full path: from Git Bash the PATH finds GNU tar first, which reads "C:\..." as a remote host name
$tarExe = Join-Path $env:SystemRoot "System32\tar.exe"
if (-not (Test-Path $tarExe)) { throw "Windows tar.exe not found (needs Windows 10 version 1803 or newer)" }
& $tarExe -cf $tar -T $list
if ($LASTEXITCODE -ne 0) { throw "tar failed" }
$sample = Join-Path $tmp "customers.sample.js"
node tools/make-sample-customers.mjs --out $sample | Out-Null
if ($LASTEXITCODE -ne 0) { throw "could not build the sample register" }
$realFile = $null; $geoFile = $null
if ($Register -eq "real") {
  $realFile = Join-Path $repo "web\js\customers.js"
  if (-not (Test-Path $realFile)) { throw "web/js/customers.js (the real register) not found" }
  git check-ignore -q web/js/customers.js
  if ($LASTEXITCODE -ne 0) { throw "refusing: web/js/customers.js is not git-ignored" }
  $geo = Join-Path $repo "data\meter-geo.json"
  if (Test-Path $geo) { $geoFile = $geo }
  Write-Host "NOTE: the REAL customer register will be uploaded to the server (names + addresses, readable only by logged-in staff/admin)."
}
Write-Host ("Package: {0} files, {1:N1} MB  (register is not in the package; mode: {2})" -f $files.Count, ((Get-Item $tar).Length / 1MB), $Register)

if ($DryRun) {
  Write-Host "DRY RUN - nothing sent. Package kept in: $tmp"
  Write-Host "Would run: ssh $User@$HostIp (bootstrap=$($Bootstrap.IsPresent), register=$Register), upload tar + sample, swap /opt/tkt/app, restart service 'tkt', check health, then open https://$hostName/"
  return
}

$sshOpts = @("-i", $Key, "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")
# Scripts reach the server as base64 text. Windows PowerShell 5.1 puts a byte-order mark in front of (and a CR+LF after) whatever it pipes to a
# program - even when told not to - and bash then fails on "<BOM>set" (which silently drops "set -euo pipefail") and on the stray "\r" line.
# Base64 is plain ASCII, and "base64 -d -i" on the server ignores any stray bytes around it.
function Send-Script([string]$text, [string]$command) {
  $text = $text -replace "`r", ""
  if ($text -match '[^\x00-\x7F]') { throw "scripts sent to the server must be ASCII only" }
  $b64 = [Convert]::ToBase64String([System.Text.Encoding]::ASCII.GetBytes($text))
  $b64 | ssh.exe @sshOpts "$User@$HostIp" "base64 -d -i | $command"
  if ($LASTEXITCODE -ne 0) { throw "remote script failed (exit $LASTEXITCODE)" }
}

# ---- 2) first time: set the server up ----
if ($Bootstrap) {
  Write-Host "== bootstrap (installs Node, Caddy, firewall - takes a few minutes)"
  Send-Script (Get-Content -Raw -Path (Join-Path $repo "tools\droplet-bootstrap.sh")) "TKT_HOST=$hostName bash -s"
}

# ---- 3) upload + swap in the new version, roll back if it does not start ----
Write-Host "== upload"
scp.exe @sshOpts $tar "$User@${HostIp}:/tmp/tkt-app.tar"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }
scp.exe @sshOpts $sample "$User@${HostIp}:/tmp/customers.sample.js"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }
if ($realFile) {
  scp.exe @sshOpts $realFile "$User@${HostIp}:/tmp/customers.real.js"
  if ($LASTEXITCODE -ne 0) { throw "scp failed (real register)" }
}
if ($geoFile) {
  scp.exe @sshOpts $geoFile "$User@${HostIp}:/tmp/meter-geo.json"
  if ($LASTEXITCODE -ne 0) { throw "scp failed (meter-geo)" }
}

$remote = @'
set -euo pipefail
APP=/opt/tkt/app; NEW=/opt/tkt/app.new; OLD=/opt/tkt/app.old
rm -rf "$NEW"; mkdir -p "$NEW"
tar -xf /tmp/tkt-app.tar -C "$NEW"
# the register of this server lives in /var/lib/tkt/customers.register.js (real = uploaded over SSH, root:tkt 640) so every deploy puts the same one into the new tree
REG=/var/lib/tkt/customers.register.js
install -m 0644 /tmp/customers.sample.js /var/lib/tkt/customers.sample.js
if [ -f /tmp/customers.real.js ]; then install -m 0640 -o root -g tkt /tmp/customers.real.js "$REG"; echo "register: REAL"; fi
if [ "${REGISTER_MODE:-keep}" = sample ] || [ ! -f "$REG" ]; then cp /var/lib/tkt/customers.sample.js "$REG"; echo "register: SAMPLE"; fi
cp "$REG" "$NEW/web/js/customers.js"
# coordinates already known from PrapaGo: only seed when the server has none (never overwrite what staff recorded)
if [ -f /tmp/meter-geo.json ] && [ ! -f /var/lib/tkt/meter-geo.json ]; then install -m 0640 -o tkt -g tkt /tmp/meter-geo.json /var/lib/tkt/meter-geo.json; echo "meter-geo: seeded"; fi
# AI meter reading needs one npm package (@anthropic-ai/sdk). A failure here only switches that feature off - the rest of the system is unaffected.
if [ -f "$NEW/tools/package.json" ]; then
  if [ -d "$APP/tools/node_modules" ] && cmp -s "$APP/tools/package-lock.json" "$NEW/tools/package-lock.json"; then
    cp -a "$APP/tools/node_modules" "$NEW/tools/node_modules"
  else
    # npm ships inside the Node tarball (next to the node binary) but is not on PATH
    NODEBIN="$(dirname "$(readlink -f /usr/local/bin/node)")"
    ( cd "$NEW/tools" && PATH="$NODEBIN:$PATH" npm ci --omit=dev --no-audit --no-fund >/tmp/tkt-npm.log 2>&1 ) || echo "WARNING: npm ci failed - AI meter reading is off (see /tmp/tkt-npm.log)"
  fi
fi
# the API key lives in /etc/tkt.env (root only, written by tools/set-droplet-secret.ps1) - older servers need the unit pointed at it once
if ! grep -q '^EnvironmentFile=' /etc/systemd/system/tkt.service; then
  sed -i 's|^Environment=TKT_DATA_DIR=.*|&\nEnvironmentFile=-/etc/tkt.env|' /etc/systemd/system/tkt.service
  systemctl daemon-reload
fi
# the pull-based deploy (tkt-deploy) and the restricted phone-key shell (tkt-shell) live on the server too
install -m 0755 -o root -g root "$NEW/tools/droplet-deploy.sh" /usr/local/bin/tkt-deploy
install -m 0755 -o root -g root "$NEW/tools/droplet-shell.sh" /usr/local/bin/tkt-shell
echo "${COMMIT_INFO:-uploaded from a PC}" > "$NEW/VERSION"
chown -R root:root "$NEW"; chmod -R a+rX,go-w "$NEW"
if [ -d "$APP" ]; then rm -rf "$OLD"; mv "$APP" "$OLD"; fi
mv "$NEW" "$APP"
systemctl restart tkt
ok=0
for i in $(seq 1 25); do
  if curl -fsS http://127.0.0.1:8787/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if [ "$ok" = 1 ]; then
  echo "DEPLOY OK"
else
  echo "DEPLOY FAILED - the new version did not start. Last log lines:"
  journalctl -u tkt -n 15 --no-pager || true
  if [ -d "$OLD" ]; then rm -rf "$APP"; mv "$OLD" "$APP"; systemctl restart tkt; echo "rolled back to the previous version"; fi
  exit 2
fi
rm -f /tmp/tkt-app.tar /tmp/customers.sample.js /tmp/customers.real.js /tmp/meter-geo.json
'@
Write-Host "== install and restart"
$head = (git rev-parse --short HEAD).Trim()
$dirty = if (git status --porcelain --untracked-files=no) { " + uncommitted changes" } else { "" }
$info = "$head$dirty (uploaded from a PC at $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')))"
Send-Script $remote "REGISTER_MODE=$Register COMMIT_INFO='$info' bash -s"   # exit 2 from the script = the new version did not start and the old one was put back

Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue

# ---- 4) check from here, through the public HTTPS address ----
Write-Host "== check https://$hostName/"
$up = $false
foreach ($i in 1..12) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "https://$hostName/api/health" -TimeoutSec 10
    if ($r.StatusCode -eq 200) { $up = $true; break }
  } catch { }
  Start-Sleep -Seconds 5   # the first HTTPS certificate takes a short while to be issued
}
if ($up) {
  Write-Host "ONLINE:  https://$hostName/"
  Write-Host "Staff on a phone:  https://$hostName/?app=staff"
} else {
  Write-Host "The server runs but HTTPS is not answering yet. Wait a minute and open https://$hostName/ ; if it still fails:  ssh -i `"$Key`" $User@$HostIp `"journalctl -u caddy -n 30 --no-pager`""
}
