<#
  TKT Water Smart System - allow (or remove) a RESTRICTED deploy key on the cloud server, for a phone.

    .\tools\droplet-add-phone-key.ps1 -PublicKey "ssh-ed25519 AAAA... tkt-phone"     add (the line you copied from the phone, ONLY the .pub text)
    .\tools\droplet-add-phone-key.ps1 -PublicKeyFile .\phone.pub                     add from a file
    .\tools\droplet-add-phone-key.ps1 -List                                          show the keys that are allowed (fingerprints only)
    .\tools\droplet-add-phone-key.ps1 -Remove "tkt-phone"                            remove every key whose comment is exactly tkt-phone (e.g. lost phone)

  The key is added with  command="/usr/local/bin/tkt-shell",restrict  : it can only run  deploy [branch] | status | rollback | logs.
  It cannot open a shell, copy files or forward ports. NEVER send the PRIVATE key (the file without .pub) to anyone, including Claude.
  Run it yourself on your PC. ASCII only on purpose (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#>
param(
  [string]$PublicKey = "",
  [string]$PublicKeyFile = "",
  [string]$Remove = "",
  [switch]$List,
  [string]$HostIp = "165.22.62.76",
  [string]$User = "root",
  [string]$Key = (Join-Path $env:USERPROFILE ".ssh\tkt_droplet")
)
$ErrorActionPreference = "Stop"
if ($HostIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "HostIp must be an IPv4 address" }
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }
$sshOpts = @("-i", $Key, "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")

function Send-Remote([string]$bash) {
  $b64 = [Convert]::ToBase64String([System.Text.Encoding]::ASCII.GetBytes(($bash -replace "`r", "")))
  $b64 | ssh.exe @sshOpts "$User@$HostIp" "base64 -d -i | bash -s"
  if ($LASTEXITCODE -ne 0) { throw "remote command failed" }
}

if ($List) {
  Send-Remote 'ssh-keygen -l -f /root/.ssh/authorized_keys 2>/dev/null | cat; echo; grep -c "tkt-shell" /root/.ssh/authorized_keys | sed "s/^/restricted (phone) keys: /"'
  return
}
if ($Remove) {
  if ($Remove -notmatch '^[A-Za-z0-9._-]{3,40}$') { throw "comment must be 3-40 letters/digits/._-" }
  Send-Remote ("cp /root/.ssh/authorized_keys /root/.ssh/authorized_keys.bak; grep -v -E ' " + $Remove + "$' /root/.ssh/authorized_keys.bak > /root/.ssh/authorized_keys; chmod 600 /root/.ssh/authorized_keys; echo removed keys with comment " + $Remove + "; ssh-keygen -l -f /root/.ssh/authorized_keys | cat")
  return
}

if ($PublicKeyFile) { $PublicKey = (Get-Content -Raw -Path $PublicKeyFile).Trim() }
$PublicKey = ($PublicKey -replace "[\r\n]+", " ").Trim()
if ($PublicKey -match "PRIVATE KEY") { throw "That is a PRIVATE key. Stop - never share it. Use the .pub file." }
if ($PublicKey -notmatch '^ssh-ed25519 [A-Za-z0-9+/=]{60,100}( [A-Za-z0-9._-]{3,40})?$') { throw "Expected one line: ssh-ed25519 AAAA... comment   (create it with: ssh-keygen -t ed25519 -C tkt-phone)" }
$parts = $PublicKey.Split(" ")
$comment = if ($parts.Count -ge 3) { $parts[2] } else { "tkt-phone" }
$line = 'command="/usr/local/bin/tkt-shell",restrict ' + $parts[0] + " " + $parts[1] + " " + $comment
Write-Host "Adding this restricted key to ${HostIp}:"
Write-Host "  $line"
Send-Remote ("touch /root/.ssh/authorized_keys; chmod 600 /root/.ssh/authorized_keys; grep -qF '" + $parts[1] + "' /root/.ssh/authorized_keys && echo 'this key is already there' || { echo '" + $line + "' >> /root/.ssh/authorized_keys; echo added; }; test -x /usr/local/bin/tkt-shell || echo 'WARNING: /usr/local/bin/tkt-shell is missing - run tools\deploy-droplet.ps1 first'")
Write-Host "Done. On the phone:  ssh tkt status"
