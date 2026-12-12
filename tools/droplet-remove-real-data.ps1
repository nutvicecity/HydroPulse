<#
  TKT Water Smart System - remove ALL real resident data from the test cloud server and go back to the 20-member SAMPLE register.

    .\tools\droplet-remove-real-data.ps1 -HostIp 165.22.62.76          asks you to type YES first
    .\tools\droplet-remove-real-data.ps1 -HostIp 165.22.62.76 -Yes     no question (for scripts)

  What it does on the server (everything else - accounts, pipe lines, sample records - is left alone):
    1. readings*.json / meter-geo*.json (live files AND the daily backups in /var/lib/tkt/backup): drops every record whose member code does not start with "TS-"
       (TS-xxxx = sample members). A meter-geo file left with no records is deleted.
    2. deletes /var/lib/tkt/customers.register.js (the real register)
    3. runs tools\deploy-droplet.ps1 -Register sample  (ships the current code with the sample register and restarts the service)
  Phones keep their own copy: clear the app data of the staff app (or reinstall) so records of real members cannot sync back up.
  ASCII only on purpose (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#>
param(
  [string]$HostIp = "165.22.62.76",
  [string]$User = "root",
  [string]$Key = (Join-Path $env:USERPROFILE ".ssh\tkt_droplet"),
  [switch]$Yes
)
$ErrorActionPreference = "Stop"
if ($HostIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw "HostIp must be an IPv4 address" }
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }
$sshOpts = @("-i", $Key, "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15")

Write-Host "This removes every real resident record from $HostIp (readings, meter locations, register, backups of those)."
if (-not $Yes) {
  $answer = Read-Host "Type YES to continue"
  if ($answer -ne "YES") { Write-Host "Cancelled. Nothing was changed."; return }
}

$py = @'
import json, glob, os
files = sorted(glob.glob('/var/lib/tkt/readings*.json') + glob.glob('/var/lib/tkt/meter-geo*.json') +
               glob.glob('/var/lib/tkt/backup/readings*.json') + glob.glob('/var/lib/tkt/backup/meter-geo*.json'))
for p in files:
    d = json.load(open(p))
    recs = d.get('data', {}).get('records', {})
    keep = {k: v for k, v in recs.items() if k.startswith('TS-')}
    if len(keep) == len(recs):
        continue
    st = os.stat(p)
    if not keep and 'meter-geo' in os.path.basename(p):
        os.remove(p)
        print('deleted', os.path.basename(p))
        continue
    d['data']['records'] = keep
    json.dump(d, open(p, 'w'), ensure_ascii=False, indent=2)
    os.chown(p, st.st_uid, st.st_gid)
    os.chmod(p, st.st_mode & 0o777)
    print('scrubbed', os.path.basename(p), len(recs), '->', len(keep))
if os.path.exists('/var/lib/tkt/customers.register.js'):
    os.remove('/var/lib/tkt/customers.register.js')
    print('deleted customers.register.js')
print('server data cleaned')
'@
$b64 = [Convert]::ToBase64String([System.Text.Encoding]::ASCII.GetBytes(($py -replace "`r", "")))
$b64 | ssh.exe @sshOpts "$User@$HostIp" "base64 -d -i | python3 -"
if ($LASTEXITCODE -ne 0) { throw "cleaning the server data failed - nothing was deployed" }

& (Join-Path $PSScriptRoot "deploy-droplet.ps1") -HostIp $HostIp -User $User -Key $Key -Register sample
Write-Host "Done. The server now holds only the sample register."
