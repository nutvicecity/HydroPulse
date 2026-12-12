# TKT Water Smart System - create the DEPLOY KEY on a flash drive (run once, in a normal PowerShell window).
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File C:\Users\Public\VSCD\TKT\tools\deploy-key-create.ps1 -KeyDir F:\tkt-deploy
#
# The server only installs a version that carries a deploy tag signed with this key (tools\deploy.ps1 signs,
# tools\server-update.ps1 checks). No flash drive = no deploy, even for someone who can push to GitHub.
# ssh-keygen asks for a passphrase: use one - then a lost flash drive alone is not enough to deploy.
# The public key (.pub) is not secret. It is also copied to C:\Users\Public\VSCD\tkt-deploy-key.pub for the server setup.
param([string]$KeyDir = "F:\tkt-deploy")
$ErrorActionPreference = "Stop"

$keygen = "$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe"
if (-not (Test-Path $keygen)) { throw "Windows OpenSSH (ssh-keygen.exe) not found." }
$key = Join-Path $KeyDir "tkt_deploy_key"
if (Test-Path $key) { throw "$key already exists - not overwriting it. Delete it yourself first if you really want a new key." }
New-Item -ItemType Directory -Force $KeyDir | Out-Null

Write-Host "Creating $key - type a passphrase (twice) when asked."
& $keygen -t ed25519 -C "tkt-deploy" -f $key
if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$key.pub")) { throw "ssh-keygen failed" }

Copy-Item "$key.pub" "C:\Users\Public\VSCD\tkt-deploy-key.pub" -Force
@"
TKT Water Smart System - deploy key
-----------------------------------
tkt_deploy_key      PRIVATE key (protected by your passphrase). Keep this drive safe. Make a backup copy on a second drive.
tkt_deploy_key.pub  public key (not secret). The server keeps a copy in D:\TKT\allowed_signers.

Deploy (any PC with Git + this repository, after pushing your work):
  powershell -ExecutionPolicy Bypass -File tools\deploy.ps1 -KeyDir $KeyDir
Roll back to an older commit:
  powershell -ExecutionPolicy Bypass -File tools\deploy.ps1 -KeyDir $KeyDir -Commit <sha>

Lost the drive and the backup? Create a new key with tools\deploy-key-create.ps1 and run
tools\setup-server-autoupdate.ps1 again on the server (as Administrator) to replace allowed_signers.
"@ | Set-Content (Join-Path $KeyDir "README.txt") -Encoding ASCII

Write-Host ""
& $keygen -l -f "$key.pub"
Write-Host "Done. Public key also copied to C:\Users\Public\VSCD\tkt-deploy-key.pub"
