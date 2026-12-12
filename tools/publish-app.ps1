<#
  TKT Water Smart System - publish a built APK so every installed copy of the app is told to update.

    .\tools\publish-app.ps1 -App staff -Notes "what is new, one short line"
    .\tools\publish-app.ps1 -App user
    .\tools\publish-app.ps1 -App meter -Notes "..."     meter-reading app (build: cd apps\meter-app; npm run apk)
    .\tools\publish-app.ps1 -App staff -MinVersionCode 2     older versions are FORCED to update (use only when old apps can no longer work)
    .\tools\publish-app.ps1 -App staff -DryRun               checks everything, uploads nothing

  What it does (test cloud server by default; the registry lives on the central login server of the municipality):
    1. reads app-release.json (releaseId, versionName, versionCode) and checks the APK really has that version
       (android-<app>/app/build/outputs/apk/debug/output-metadata.json written by Gradle)
    2. uploads the APK to /srv/appstore/apps/<releaseId>.apk  (+ an archive copy <releaseId>-<versionCode>.apk)
       -> served at https://login.thakhantho.com/downloads/apps/<releaseId>.apk
    3. writes the entry (version, sha256, size, notes) into the app registry /opt/login-by-toe/data/releases.json
       -> GET https://login.thakhantho.com/api/apps/releases?app=<releaseId>   (no restart needed)
    4. checks the registry answers and the APK downloads with the right size

  Release steps for a new version:
    a) edit versionName / versionCode in app-release.json (versionCode must be HIGHER than the last release)
    b) npm run mobile:apk:staff   (or :user)       -> builds the APK with that version inside
    c) .\tools\publish-app.ps1 -App staff -Notes "..."
  Installed apps notice the new version within hours (or at the next start) and offer the download. The APK must be signed with the
  SAME key as the installed one (same debug keystore on the same PC) or Android refuses to install it over the old app.
  ASCII only on purpose (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#>
param(
  [Parameter(Mandatory = $true)][ValidateSet("staff", "user", "meter")][string]$App,
  [string]$Apk = "",
  [string]$HostIp = "167.172.66.22",
  [string]$User = "root",
  [string]$Key = (Join-Path $env:USERPROFILE ".ssh\tkt_droplet"),
  [string]$BaseUrl = "https://login.thakhantho.com",
  [string]$Notes = "",
  [int]$MinVersionCode = 0,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

if ($HostIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "HostIp must be an IPv4 address" }
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }

# ---- 1) release info + APK check ----
$rel = (Get-Content (Join-Path $repo "app-release.json") -Raw -Encoding UTF8 | ConvertFrom-Json).$App
if (-not $rel) { throw "app '$App' not found in app-release.json" }
$releaseId = [string]$rel.releaseId; $versionName = [string]$rel.versionName; $versionCode = [int]$rel.versionCode
$apkDir = if ($App -eq "meter") { Join-Path $repo "apps\meter-app\android\app\build\outputs\apk\debug" } else { Join-Path $repo "android-$App\app\build\outputs\apk\debug" }
if (-not $Apk) { $Apk = Join-Path $apkDir "app-debug.apk" }
if (-not (Test-Path $Apk)) { throw "APK not found: $Apk  (build it first: meter = cd apps\meter-app; npm run apk | others = npm run mobile:apk:$App)" }
$meta = Join-Path (Split-Path -Parent $Apk) "output-metadata.json"
if (Test-Path $meta) {
  $el = (Get-Content $meta -Raw | ConvertFrom-Json).elements | Select-Object -First 1
  if ([int]$el.versionCode -ne $versionCode -or [string]$el.versionName -ne $versionName) {
    throw "the APK is version $($el.versionName) ($($el.versionCode)) but app-release.json says $versionName ($versionCode) - rebuild the APK (meter: cd apps\meter-app; npm run apk | others: npm run mobile:apk:$App)"
  }
} else { Write-Host "warning: $meta not found - cannot confirm the version inside the APK" }
$item = Get-Item $Apk
$sha = (Get-FileHash $Apk -Algorithm SHA256).Hash.ToLower()
$min = if ($MinVersionCode -gt 0) { $MinVersionCode } else { 0 }
if ($min -gt $versionCode) { throw "MinVersionCode ($min) cannot be higher than this release's versionCode ($versionCode)" }
$url = "$BaseUrl/downloads/apps/$releaseId.apk"
Write-Host ("App: {0} -> {1} {2} (code {3})  APK {4:N1} MB  sha256 {5}" -f $App, $releaseId, $versionName, $versionCode, ($item.Length / 1MB), $sha.Substring(0, 12))
Write-Host "Registry: $BaseUrl/api/apps/releases?app=$releaseId   File: $url   min=$min notes='$Notes'"
if ($DryRun) { Write-Host "DRY RUN - nothing sent."; return }

# ---- 2) upload ----
$ssh = @("-i", $Key, "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new")
$remote = "$User@$HostIp"
& ssh @ssh $remote "mkdir -p /srv/appstore/apps"
if ($LASTEXITCODE -ne 0) { throw "ssh failed" }
& scp @ssh $Apk "${remote}:/srv/appstore/apps/$releaseId.apk.new"
if ($LASTEXITCODE -ne 0) { throw "upload failed" }
& ssh @ssh $remote "cd /srv/appstore/apps && chmod 644 $releaseId.apk.new && cp $releaseId.apk.new $releaseId-$versionCode.apk && mv -f $releaseId.apk.new $releaseId.apk"
if ($LASTEXITCODE -ne 0) { throw "install on server failed" }

# ---- 3) registry entry (merged into the existing file, atomic write; the notes travel base64 so Thai text survives) ----
$entry = [ordered]@{ name = $(if ($rel.PSObject.Properties.Name -contains "name" -and $rel.name) { [string]$rel.name } else { $releaseId }); versionName = $versionName; versionCode = $versionCode
  url = $url; sha256 = $sha; size = [int64]$item.Length; notes = $Notes; releasedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ") }
if ($min -gt 0) { $entry.minVersionCode = $min }
$payload = @{ id = $releaseId; entry = $entry } | ConvertTo-Json -Depth 5 -Compress
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($payload))
$js = 'const fs=require("fs"),cp=require("child_process");const f="/opt/login-by-toe/data/releases.json";const p=JSON.parse(Buffer.from(process.argv[2],"base64").toString("utf8"));let j={apps:{}};try{j=JSON.parse(fs.readFileSync(f,"utf8"));}catch(e){}j.apps=j.apps||{};const old=j.apps[p.id]||{};const e=Object.assign({minVersionCode:1},old,p.entry);if(e.minVersionCode>e.versionCode)e.minVersionCode=e.versionCode;j.apps[p.id]=e;fs.writeFileSync(f+".tmp",JSON.stringify(j,null,2));fs.renameSync(f+".tmp",f);try{cp.execSync("chown loginbytoe: "+f);}catch(x){}fs.chmodSync(f,420);console.log("registry: "+p.id+" -> "+e.versionName+" ("+e.versionCode+") min "+e.minVersionCode);'
$jsB64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($js))
& ssh @ssh $remote "echo $jsB64 | base64 -d > /tmp/tkt-publish.js && node /tmp/tkt-publish.js $b64; rc=`$?; rm -f /tmp/tkt-publish.js; exit `$rc"
if ($LASTEXITCODE -ne 0) { throw "registry update failed" }

# ---- 4) verify from outside ----
Start-Sleep -Seconds 1
$reg = Invoke-RestMethod -Uri "$BaseUrl/api/apps/releases?app=$releaseId" -TimeoutSec 20
if (-not $reg.ok -or [int]$reg.latest.versionCode -ne $versionCode) { throw "registry does not show version $versionCode" }
$head = Invoke-WebRequest -Uri $url -Method Head -UseBasicParsing -TimeoutSec 30
if ([int64]$head.Headers["Content-Length"] -ne [int64]$item.Length) { throw "download size mismatch: the server serves $($head.Headers['Content-Length']) bytes, expected $($item.Length)" }
Write-Host "PUBLISHED: $releaseId $versionName (code $versionCode)"
Write-Host "  download : $url"
Write-Host "  registry : $BaseUrl/api/apps/releases?app=$releaseId"
