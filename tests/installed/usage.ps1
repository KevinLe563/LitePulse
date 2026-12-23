<#
  Measures a program together with everything that it has started, for a number of seconds.
  Prints JSON with the CPU time in percent of one core, and the private memory in megabytes.
#>
param([int] $ProgramId, [int] $Seconds)

Add-Type -Namespace Windows -Name Threads -MemberDefinition @'
  [DllImport("kernel32.dll")]
  public static extern System.IntPtr OpenThread(uint access, bool inherit, int id);
  [DllImport("kernel32.dll")]
  public static extern int GetThreadDescription(System.IntPtr thread, out System.IntPtr name);
'@

function Get-ThreadName([int] $Id) {
  $name = [IntPtr]::Zero
  $thread = [Windows.Threads]::OpenThread(0x800, $false, $Id)
  [void][Windows.Threads]::GetThreadDescription($thread, [ref] $name)
  [Runtime.InteropServices.Marshal]::PtrToStringUni($name)
}

function Get-Times($Process) {
  $Process.Refresh()
  $threads = @{}
  foreach ($thread in $Process.Threads) {
    $threads[$thread.Id] = $thread.TotalProcessorTime.TotalSeconds
  }
  @{ Total = $Process.TotalProcessorTime.TotalSeconds; Threads = $threads }
}

$running = Get-Process
$parents = @{}
foreach ($process in $running) { $parents[$process.Id] = $process.Parent.Id }
$programs = @($running | Where-Object Id -EQ $ProgramId)
for ($i = 0; $i -lt $programs.Count; $i++) {
  $programs += @($running | Where-Object { $parents[$_.Id] -eq $programs[$i].Id })
}

$clock = [Diagnostics.Stopwatch]::StartNew()
$before = @($programs | ForEach-Object { Get-Times $_ })
Start-Sleep $Seconds
$percent = 100 / $clock.Elapsed.TotalSeconds
$after = @($programs | ForEach-Object { Get-Times $_ })

$usage = for ($i = 0; $i -lt $programs.Count; $i++) {
  $threads = @{}
  foreach ($id in $after[$i].Threads.Keys) {
    $time = $after[$i].Threads[$id] - $before[$i].Threads[$id]
    $threads["$(Get-ThreadName $id)"] += $percent * $time
  }
  @{
    command = $programs[$i].CommandLine
    cpu     = $percent * ($after[$i].Total - $before[$i].Total)
    memory  = $programs[$i].PrivateMemorySize64 / 1MB
    threads = $threads
  }
}
ConvertTo-Json @($usage) -Depth 3 -Compress
