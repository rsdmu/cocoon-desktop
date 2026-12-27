# Run by the uninstaller (uninstall.nsh): what the person made in Cocoon leaves in 90 days.
# The note is what deletes: Cocoon takes it away when it opens again, and then only this task leaves.
$ErrorActionPreference = 'Stop'
$name = 'Cocoon content'
$folder = '%APPDATA%\@cocoon\desktop'
$note = "$folder\cocoon-state\removed"
$due = (Get-Date).AddDays(90)

$then = "/d /c (if exist `"$note`" rd /s /q `"$folder`") & schtasks /delete /f /tn `"$name`""
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument $then
$trigger = New-ScheduledTaskTrigger -Once -At $due
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

$seconds = [DateTimeOffset]::new($due).ToUnixTimeSeconds()
Set-Content -LiteralPath ([Environment]::ExpandEnvironmentVariables($note)) -Value $seconds -NoNewline -Encoding Ascii
