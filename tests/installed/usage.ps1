<#
  Measures a program together with everything that it has started, for a number of seconds.
  Prints JSON with the processor time in percent of one core, and the private memory in megabytes.
#>
param([int] $ProgramId, [int] $Seconds)

$running = Get-Process
$parents = @{}
foreach ($process in $running) { $parents[$process.Id] = $process.Parent.Id }
$programs = @($running | Where-Object Id -EQ $ProgramId)
for ($i = 0; $i -lt $programs.Count; $i++) {
  $programs += @($running | Where-Object { $parents[$_.Id] -eq $programs[$i].Id })
}

function Get-Time($Process) {
  $Process.Refresh()
  $Process.TotalProcessorTime.TotalSeconds
}

$clock = [Diagnostics.Stopwatch]::StartNew()
$before = @($programs | ForEach-Object { Get-Time $_ })
Start-Sleep $Seconds
$percent = 100 / $clock.Elapsed.TotalSeconds
$usage = for ($i = 0; $i -lt $programs.Count; $i++) {
  @{
    name    = $programs[$i].ProcessName
    command = $programs[$i].CommandLine
    cpu     = $percent * ((Get-Time $programs[$i]) - $before[$i])
    memory  = $programs[$i].PrivateMemorySize64 / 1MB
  }
}
ConvertTo-Json @($usage) -Compress
