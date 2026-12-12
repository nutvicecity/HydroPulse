# TKT Water Smart System - DEPLOY to the server from any PC that has this repository.
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File tools\deploy.ps1                       # deploy HEAD
#   powershell -ExecutionPolicy Bypass -File tools\deploy.ps1 -Commit <sha>         # roll back to <sha>
#   powershell -ExecutionPolicy Bypass -File tools\deploy.ps1 -KeyDir F:\tkt-deploy # use a key kept somewhere else (e.g. a flash drive)
#
# Where the key comes from: -KeyDir if given, otherwise <repo>\deploy\ (the passphrase-protected key that
# tools\deploy-key-install.ps1 puts in the repository). Either way the key is useless without its passphrase.
#
# 1. signs a tag deploy/<yyyyMMdd-HHmmss> on the commit with the deploy key (asks for the key passphrase)
# 2. pushes the tag and moves branch "production" to that commit in ONE atomic push
# 3. the server (tools\server-update.ps1, every 5 minutes) installs it only if the tag signature matches D:\TKT\allowed_signers
#
# This PC also needs permission to push to GitHub (git credential / gh auth login) - that is separate from the key.
param(
  [string]$KeyDir = "",
  [string]$Commit = "HEAD",
  [string]$Remote = "origin",
  [string]$Branch = "production"
)
# Not "Stop": Windows PowerShell 5.1 turns anything git writes to stderr (even "Good signature") into a terminating error.
# Every git call checks $LASTEXITCODE instead; cmdlets use -ErrorAction Stop.
$ErrorActionPreference = "Continue"

$repo = Split-Path -Parent $PSScriptRoot
$keygen = ("$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe") -replace '\\','/'
if (-not (Test-Path $keygen)) { throw "Windows OpenSSH (ssh-keygen.exe) not found - install the 'OpenSSH Client' optional feature." }
if (-not $KeyDir) { $KeyDir = Join-Path $repo "deploy" }
$key = Join-Path $KeyDir "tkt_deploy_key"
if (-not (Test-Path $key)) { throw "Deploy key not found at $key. Pull the latest code (the key lives in <repo>\deploy), or pass -KeyDir to a folder that has it." }
if (-not (Test-Path "$key.pub")) { throw "$key.pub not found next to the key." }

# True when the OpenSSH private key is protected by a passphrase (cipher in the file header is not "none").
# Only the header is read - nothing secret is printed or kept.
function Test-KeyEncrypted([string]$Path) {
  $text = Get-Content $Path -Raw -ErrorAction Stop
  if ($text -notmatch '-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END OPENSSH PRIVATE KEY-----') { throw "$Path is not an OpenSSH private key." }
  $b = [Convert]::FromBase64String(($Matches[1] -replace '\s',''))
  $magic = [Text.Encoding]::ASCII.GetBytes("openssh-key-v1`0")
  for ($i = 0; $i -lt $magic.Length; $i++) { if ($b[$i] -ne $magic[$i]) { throw "$Path is not an OpenSSH private key." } }
  $p = $magic.Length
  $len = ([int]$b[$p] -shl 24) -bor ([int]$b[$p + 1] -shl 16) -bor ([int]$b[$p + 2] -shl 8) -bor [int]$b[$p + 3]
  return ([Text.Encoding]::ASCII.GetString($b, $p + 4, $len) -ne "none")
}
if (-not (Test-KeyEncrypted $key)) {
  throw "The deploy key at $key has NO passphrase. Refusing to use it: anyone who can read it could deploy. Create a protected key (tools\deploy-key-create.ps1) and replace the server's allowed_signers."
}

Set-Location $repo
$sha = (git rev-parse --verify "$Commit^{commit}").Trim()
if ($LASTEXITCODE -ne 0) { throw "unknown commit $Commit" }
if ($Commit -eq "HEAD" -and (git status --porcelain --untracked-files=no)) {
  Write-Host "Note: you have uncommitted changes. Only the last commit is deployed, not those changes." -ForegroundColor Yellow
}
Write-Host ("Deploying " + (git log --oneline -1 $sha))

# OpenSSH refuses a private key that others can read (and a FAT flash drive has no permissions at all):
# sign from a temporary copy that only this user can read, and delete it right after.
# Line endings are forced to LF: Git for Windows may have checked the key out with CRLF, which OpenSSH rejects.
$tmp = Join-Path $env:TEMP ("tkt-deploy-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $tmp -ErrorAction Stop | Out-Null
$tmpKey = Join-Path $tmp "key"
try {
  $bytes = [IO.File]::ReadAllBytes($key) | Where-Object { $_ -ne 13 }
  [IO.File]::WriteAllBytes($tmpKey, [byte[]]$bytes)
  icacls $tmpKey /inheritance:r /grant:r "${env:USERNAME}:F" | Out-Null
  $signers = Join-Path $tmp "allowed_signers"
  ('tkt-deploy namespaces="git" ' + (Get-Content "$key.pub" -Raw).Trim()) | Set-Content $signers -Encoding ASCII -ErrorAction Stop

  $tag = "deploy/" + (Get-Date -Format "yyyyMMdd-HHmmss")
  $kf = $tmpKey -replace '\\','/'
  git -c gpg.format=ssh -c "gpg.ssh.program=$keygen" -c "user.signingkey=$kf" tag -s -m "deploy $sha" $tag $sha
  if ($LASTEXITCODE -ne 0) { throw "signing failed (wrong passphrase?)" }
  git -c gpg.format=ssh -c "gpg.ssh.program=$keygen" -c ("gpg.ssh.allowedSignersFile=" + ($signers -replace '\\','/')) verify-tag $tag 2>$null
  if ($LASTEXITCODE -ne 0) { git tag -d $tag | Out-Null; throw "the new tag does not verify - not pushing" }

  git push --atomic $Remote "refs/tags/${tag}:refs/tags/$tag" "+${sha}:refs/heads/$Branch"
  if ($LASTEXITCODE -ne 0) { git tag -d $tag | Out-Null; throw "push failed - nothing was deployed" }
  Write-Host "Pushed $tag -> $Branch. The server installs it within 5 minutes:" -ForegroundColor Green
  Write-Host "  https://www.thakhantho.com/water/api/health   (or https://water.thakhantho.com/api/health; log on the server: D:\TKT\logs\update.log)"
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
