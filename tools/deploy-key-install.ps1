# TKT Water Smart System - put the (passphrase-protected) deploy key INTO the repository, so any PC can deploy.
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File tools\deploy-key-install.ps1 -From F:\tkt-deploy
#
# Copies tkt_deploy_key + tkt_deploy_key.pub from -From into <repo>\deploy\. Then YOU commit and push them
# (git add deploy; git commit; git push) - this script never commits anything.
#
# Only the key header is read to check that the key has a passphrase; the key itself is never printed.
# Security note: everyone who can READ the repository can copy the encrypted key and try passphrases offline.
# The repository must stay private and the passphrase must be long (a sentence of 4+ random words is good).
param([string]$From = "F:\tkt-deploy")
$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$src = Join-Path $From "tkt_deploy_key"
if (-not (Test-Path $src)) { throw "$src not found - pass -From <folder that has tkt_deploy_key>" }
if (-not (Test-Path "$src.pub")) { throw "$src.pub not found." }

$text = Get-Content $src -Raw
if ($text -notmatch '-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END OPENSSH PRIVATE KEY-----') { throw "$src is not an OpenSSH private key." }
$b = [Convert]::FromBase64String(($Matches[1] -replace '\s',''))
$magic = [Text.Encoding]::ASCII.GetBytes("openssh-key-v1`0")
for ($i = 0; $i -lt $magic.Length; $i++) { if ($b[$i] -ne $magic[$i]) { throw "$src is not an OpenSSH private key." } }
$p = $magic.Length
$len = ([int]$b[$p] -shl 24) -bor ([int]$b[$p + 1] -shl 16) -bor ([int]$b[$p + 2] -shl 8) -bor [int]$b[$p + 3]
$cipher = [Text.Encoding]::ASCII.GetString($b, $p + 4, $len)
if ($cipher -eq "none") { throw "This key has NO passphrase - refusing to put it in the repository. Make a protected key with tools\deploy-key-create.ps1 first." }

$dst = Join-Path $repo "deploy"
New-Item -ItemType Directory -Force $dst | Out-Null
# LF line endings only (Git for Windows could otherwise turn them into CRLF, which OpenSSH rejects)
[IO.File]::WriteAllBytes((Join-Path $dst "tkt_deploy_key"), [byte[]]([IO.File]::ReadAllBytes($src) | Where-Object { $_ -ne 13 }))
Copy-Item "$src.pub" (Join-Path $dst "tkt_deploy_key.pub") -Force
@"
TKT deploy key (passphrase protected)
--------------------------------------
tkt_deploy_key      PRIVATE key, encrypted with the deploy passphrase. Useless without the passphrase.
tkt_deploy_key.pub  public key. The server keeps a copy in D:\TKT\allowed_signers.

Deploy from any PC that has this repository and can push to GitHub:
  powershell -ExecutionPolicy Bypass -File tools\deploy.ps1
Roll back:
  powershell -ExecutionPolicy Bypass -File tools\deploy.ps1 -Commit <sha>

If the passphrase is ever exposed or forgotten: create a new key (tools\deploy-key-create.ps1), replace the files here,
and run tools\setup-server-autoupdate.ps1 again on the server (as Administrator) to replace allowed_signers.
"@ | Set-Content (Join-Path $dst "README.txt") -Encoding ASCII

Write-Host "Cipher: $cipher (protected). Copied to $dst" -ForegroundColor Green
& "$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe" -l -f (Join-Path $dst "tkt_deploy_key.pub")
Write-Host ""
Write-Host "Next (you do this):"
Write-Host "  git add deploy .gitattributes"
Write-Host "  git commit -m `"Add passphrase-protected deploy key`""
Write-Host "  git push"
Write-Host "Then the flash drive is no longer needed. Keep a copy of the key somewhere safe anyway."
