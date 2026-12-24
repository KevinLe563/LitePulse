<#
Runs a command in a remote desktop session on the same computer. The computers of GitHub have
no sound card, but a remote desktop session has one.

  tests/sound/withSound.ps1 npm run test:sound
#>
$ErrorActionPreference = 'Stop'
if (!$env:GITHUB_ACTIONS) { throw 'This lets a new user in, so it only runs on the computers of GitHub.' }

$password = 'Aa1!' + [guid]::NewGuid().ToString('N')
New-LocalUser player -Password (ConvertTo-SecureString $password -AsPlainText -Force) | Out-Null
Add-LocalGroupMember Administrators player
Add-LocalGroupMember 'Remote Desktop Users' player

$server = 'HKLM:\System\CurrentControlSet\Control\Terminal Server'
Set-ItemProperty $server fDenyTSConnections 0
Set-ItemProperty "$server\WinStations\RDP-Tcp" UserAuthentication 0
# A new picture every 15 ms, instead of 30 per second.
Set-ItemProperty "$server\WinStations" DWMFRAMEINTERVAL 15 -Type DWord
# Nothing may cover the game.
New-Item -Force HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE | Out-Null
Set-ItemProperty HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE DisablePrivacyExperience 1 -Type DWord
Set-ItemProperty HKLM:\SOFTWARE\Microsoft\ServerManager DoNotOpenServerManagerAtLogon 1 -Type DWord
Start-Service TermService

# The command runs as soon as the session is there.
$folder = New-Item -ItemType Directory (Join-Path $env:RUNNER_TEMP 'with-sound')
$log, $result = "$folder\log.txt", "$folder\result.txt"
Set-Content "$folder\run.cmd" @"
@echo off
set "PATH=$env:PATH"
set CI=true
cd /d "$PWD"
call $args > "$log" 2>&1
echo %errorlevel% > "$result"
"@
$task = @{
  Action = New-ScheduledTaskAction "$folder\run.cmd"
  Trigger = New-ScheduledTaskTrigger -AtLogOn -User player
  Principal = New-ScheduledTaskPrincipal player -LogonType Interactive -RunLevel Highest
  # Tasks usually get less of the processor than other programs.
  Settings = New-ScheduledTaskSettingsSet -Priority 5
}
Register-ScheduledTask with-sound @task | Out-Null

$tools = 'C:\msys64\ucrt64\bin'
C:\msys64\usr\bin\bash.exe -lc 'pacman -Sy --noconfirm --needed mingw-w64-ucrt-x86_64-freerdp | tail -1'
$env:PATH = "$tools;$env:PATH"
$options = '/v:127.0.0.1', '/u:player', "/p:$password", '/cert:ignore', '/size:1280x720', '/sound:sys:fake', '/log-level:ERROR'
$session = Start-Process "$tools\sdl-freerdp.exe" $options -PassThru
$end = (Get-Date).AddMinutes(12)
while (!(Test-Path $result) -and !$session.HasExited -and (Get-Date) -lt $end) { Start-Sleep 1 }
if (!$session.HasExited) { Stop-Process $session }

if (Test-Path $log) { Get-Content $log }
if (!(Test-Path $result)) { throw 'The command has not finished in the remote desktop session.' }
exit [int](Get-Content $result)
