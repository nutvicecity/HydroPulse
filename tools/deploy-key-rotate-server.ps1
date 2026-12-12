# TKT Water Smart System - make the SERVER trust a NEW deploy key (and stop trusting the old one).
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
# Run on the server, in PowerShell as Administrator:
#
#   powershell -ExecutionPolicy Bypass -File C:\Users\Public\VSCD\TKT\tools\deploy-key-rotate-server.ps1 -SignerPub <new tkt_deploy_key.pub>
#
# Only replaces <root>\allowed_signers (the old file is kept as allowed_signers.old-<date>). Does not touch the update task,
# the GitHub read-only key or the app. From then on, deploy tags signed with the OLD key are refused.
param(
  [Parameter(Mandatory = $true)][string]$SignerPub,
  [string]$Root = "D:\TKT"
)
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this in PowerShell as Administrator." }
if (-not (Test-Path $SignerPub)) { throw "$SignerPub not found." }
$line = (Get-Content $SignerPub -Raw).Trim()
if ($line -notmatch '^ssh-ed25519 [A-Za-z0-9+/=]+( .*)?$') { throw "$SignerPub is not an ssh-ed25519 public key." }

$file = Join-Path $Root "allowed_signers"
$new = 'tkt-deploy namespaces="git" ' + $line
if (Test-Path $file) {
  $old = (Get-Content $file -Raw).Trim()
  if ($old -eq $new) { Write-Host "The server already trusts this key - nothing to change." -ForegroundColor Yellow; exit 0 }
  Copy-Item $file ($file + ".old-" + (Get-Date -Format "yyyyMMdd-HHmmss")) -ErrorAction Stop
}
# Set-Content keeps the existing file's permissions (tktsvc + Administrators + SYSTEM)
$new | Set-Content $file -Encoding ASCII -ErrorAction Stop

Write-Host "The server now trusts ONLY this deploy key:" -ForegroundColor Green
& "$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe" -l -f $SignerPub
Write-Host "Deploys signed with the old key will be refused from now on (log: $Root\logs\update.log)."
