# TKT Water Smart System - put the server PC to SLEEP every night and wake it up in the morning.
# Run ONCE in PowerShell as Administrator. Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
#
#   powershell -ExecutionPolicy Bypass -File C:\Users\Public\VSCD\TKT\tools\setup-nightly-sleep.ps1
#   powershell -ExecutionPolicy Bypass -File C:\Users\Public\VSCD\TKT\tools\setup-nightly-sleep.ps1 -Remove   # undo
#
# Why sleep and not shut down: Windows cannot power a PC ON from "shut down" by itself (that needs the BIOS
# "Wake on RTC / Power On by RTC" option). From sleep (S3) a Task Scheduler job with "wake the computer" wakes it.
# In sleep the RAM keeps everything: node (port 8787) and cloudflared simply continue after waking - no reboot.
# The web pages show the same hours (web/js/maintenance.js) - change both places if you change the times.
#
# What it does
#   1. allows wake timers on the current power plan, and sets "unattended sleep" to never
#      (otherwise Windows goes back to sleep 2 minutes after a timer wakes it with nobody at the keyboard)
#   2. task "TKT Nightly Sleep"  every day at SleepAt  (default 00:30) -> sleep
#   3. task "TKT Morning Wake"   every day at WakeAt   (default 04:00) -> wakes the PC (the task itself does nothing)
param(
  [string]$SleepAt = "00:30",
  [string]$WakeAt = "04:00",
  [switch]$Remove
)
$ErrorActionPreference = "Stop"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this in PowerShell as Administrator (right click Start -> Terminal (Admin))." }

if ($Remove) {
  foreach ($n in "TKT Nightly Sleep", "TKT Morning Wake") { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
  Write-Host "Removed the nightly sleep / morning wake tasks. The PC now stays on all the time."
  exit 0
}

# 1. wake timers on + unattended sleep never (both for AC power)
$RTCWAKE = "bd3b718a-0680-4d9d-8ab2-e1d2b4ac806d"      # Allow wake timers
$UNATTEND = "7bc4a2f9-d8fc-4469-b07b-33eb785aaca0"     # System unattended sleep timeout (hidden by default)
powercfg -attributes SUB_SLEEP $UNATTEND -ATTRIB_HIDE | Out-Null
powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP $RTCWAKE 1 | Out-Null
powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP $UNATTEND 0 | Out-Null
powercfg /setactive SCHEME_CURRENT | Out-Null
Write-Host "Wake timers allowed, unattended sleep = never."

# 2. sleep at night (SetSuspendState: suspend, not forced, wake events allowed)
$sleepCmd = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, `$false, `$false)"
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"$sleepCmd`""
$t = New-ScheduledTaskTrigger -Daily -At $SleepAt
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$p = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName "TKT Nightly Sleep" -Action $a -Trigger $t -Settings $s -Principal $p -Force | Out-Null

# 3. wake in the morning
$a2 = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c exit 0"
$t2 = New-ScheduledTaskTrigger -Daily -At $WakeAt
$s2 = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName "TKT Morning Wake" -Action $a2 -Trigger $t2 -Settings $s2 -Principal $p -Force | Out-Null

Write-Host ("Scheduled: sleep every day at {0}, wake at {1}." -f $SleepAt, $WakeAt)
Get-ScheduledTask -TaskName "TKT Nightly Sleep", "TKT Morning Wake" | ForEach-Object {
  "{0,-18} next run: {1}" -f $_.TaskName, (Get-ScheduledTaskInfo -TaskName $_.TaskName).NextRunTime
}
Write-Host "Check after the first night: powercfg /waketimers (shows the 04:00 timer while asleep is pending)."
