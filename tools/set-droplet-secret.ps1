<#
  TKT Water Smart System - put the Anthropic API key (AI meter reading) on the test cloud server.

    .\tools\set-droplet-secret.ps1                   asks for the key (hidden), stores it on the server, restarts the service
    .\tools\set-droplet-secret.ps1 -Model claude-haiku-5-5   same, and picks a cheaper model (default: claude-opus-5-5)
    .\tools\set-droplet-secret.ps1 -Remove           deletes the key from the server (AI meter reading is switched off)

  The key is typed here, in YOUR terminal. It travels over SSH to /etc/tkt.env (owner root, mode 600, never in git, never in the web files)
  and is read by the service through systemd's EnvironmentFile. Nobody - including Claude - needs to see it.
  Get a key at https://console.anthropic.com/ (Settings > API keys) and set a monthly spend limit there.
  ASCII only on purpose (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#>
param(
  [string]$HostIp = "165.22.62.76",
  [string]$User = "root",
  [string]$Key = (Join-Path $env:USERPROFILE ".ssh\tkt_droplet"),
  [string]$Model = "",
  [switch]$Remove
)
$ErrorActionPreference = "Stop"
if ($HostIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "HostIp must be an IPv4 address" }
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }
if ($Model -and $Model -notmatch '^claude-[a-z0-9.-]+$') { throw "Model name looks wrong: $Model" }
$sshOpts = @("-i", $Key, "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")

if ($Remove) {
  ssh.exe @sshOpts "$User@$HostIp" "rm -f /etc/tkt.env && systemctl restart tkt && echo removed"
  if ($LASTEXITCODE -ne 0) { throw "could not remove the key" }
  Write-Host "Key removed. AI meter reading is off until you set a key again."
  return
}

$secure = Read-Host "Paste the Anthropic API key (nothing is shown while you paste)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
$plain = $plain.Trim()
if ($plain -notmatch '^sk-ant-[A-Za-z0-9_\-]{20,}$') { throw "That does not look like an Anthropic API key (it should start with sk-ant-). Nothing was sent." }

$content = "ANTHROPIC_API_KEY=$plain`n"
if ($Model) { $content += "TKT_AI_MODEL=$Model`n" }
$b64 = [Convert]::ToBase64String([System.Text.Encoding]::ASCII.GetBytes($content))
$plain = $null; $content = $null

# base64 over stdin (Windows PowerShell 5.1 adds a BOM to plain text piped to programs); the file is created private from the start
$b64 | ssh.exe @sshOpts "$User@$HostIp" "umask 077 && base64 -d -i > /etc/tkt.env.new && chown root:root /etc/tkt.env.new && chmod 600 /etc/tkt.env.new && mv /etc/tkt.env.new /etc/tkt.env && systemctl restart tkt && echo stored"
if ($LASTEXITCODE -ne 0) { throw "could not store the key on the server" }
$b64 = $null

$hostName = ($HostIp -replace '\.', '-') + ".sslip.io"
Start-Sleep -Seconds 3
try {
  $r = Invoke-WebRequest -UseBasicParsing -Uri "https://$hostName/api/health" -TimeoutSec 15
  if ($r.StatusCode -eq 200) { Write-Host "Done. The service restarted and is healthy: https://$hostName/" }
} catch {
  Write-Host "The key is stored, but the health check did not answer yet. Check:  ssh -i `"$Key`" $User@$HostIp `"journalctl -u tkt -n 20 --no-pager`""
}
Write-Host "Staff app > Meter > 'open camera' now reads digits with AI. Set a monthly spend limit in the Anthropic console."
