. (Join-Path $PSScriptRoot 'owned-private-journal-vault.ps1')
$script:JournalJobEntropy = [Text.Encoding]::UTF8.GetBytes('WineSnap:DEV-11:retention-job:v1')
$script:JournalJobScripts = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))

function Read-OwnedJournalJobBinding([string]$Root, [bool]$Isolated) {
  $directory = Assert-OwnedJournalPrivate $Root $true
  $sealed = Read-OwnedJournalFile (Join-Path $directory 'enrollment.dpapi') 8KB
  $plain = [Security.Cryptography.ProtectedData]::Unprotect($sealed, $script:JournalJobEntropy, 'CurrentUser')
  try {
    $data = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($plain)) -AsHashtable -Depth 6
    $kind = if ($Isolated) { 'fixture' } else { 'owned' }
    $fields = if ($Isolated) { 4 } else { 5 }
    if ($data -isnot [System.Collections.IDictionary] -or $data.Count -ne $fields -or $data.version -ne 1 -or
        (-not $Isolated -and $data.bundleSha256 -cnotmatch '^[a-f0-9]{64}$') -or
        $data.node -isnot [string] -or $data.nodeSha256 -cnotmatch '^[a-f0-9]{64}$' -or
        $data.pin.mode -cne $kind -or $data.pin.journalId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$') {
      throw 'Private journal enrollment refused.'
    }
    return $data
  } finally { [Array]::Clear($plain, 0, $plain.Length) }
}

function Start-OwnedJournalWorker($Binding, [bool]$Isolated) {
  $node = Assert-OwnedJournalPath $Binding.node
  if ([IO.Path]::GetFileName($node) -ine 'node.exe' -or (Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Binding.nodeSha256) {
    throw 'Private journal Node executable mismatch.'
  }
  $worker = Assert-OwnedJournalPath (Join-Path $script:JournalJobScripts 'owned-private-journal-job-worker.mjs')
  $null = Assert-OwnedJournalPath (Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe')
  $start = [Diagnostics.ProcessStartInfo]::new($node)
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  $start.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
  $start.StandardOutputEncoding = [Text.UTF8Encoding]::new($false, $true)
  $start.Environment.Clear()
  foreach ($name in @('SystemRoot','WINDIR','LOCALAPPDATA','TEMP','TMP')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $start.Environment[$name] = $value }
  }
  $start.ArgumentList.Add($worker)
  if ($Isolated) { $start.ArgumentList.Add('--fixture') }
  return [Diagnostics.Process]::Start($start)
}

function Invoke-OwnedJournalPipe($Worker, [string]$Step, [string]$Attempt) {
  if (-not $Worker -or $Worker.HasExited) { throw 'Private journal worker unavailable.' }
  $request = @{step=$Step}
  if ($Attempt) { $request.attempt = $Attempt }
  $Worker.StandardInput.WriteLine(($request | ConvertTo-Json -Compress))
  $Worker.StandardInput.Flush()
  $line = $Worker.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(38)).GetAwaiter().GetResult()
  if (-not $line -or $line.Length -gt 384KB) { throw 'Private journal pipe refused.' }
  $reply = ConvertFrom-Json -InputObject $line -AsHashtable -Depth 4
  if ($reply.step -cne $Step -or $reply.accepted -isnot [bool] -or -not $reply.accepted) { throw 'Private journal pipe refused.' }
  return $reply
}

function Invoke-OwnedJournalScheduledRun([string]$Root, [bool]$Isolated = $false) {
  $binding = Read-OwnedJournalJobBinding $Root $Isolated
  $process = $null
  try {
    try {
      $process = Start-OwnedJournalWorker $binding $Isolated
      $null = $process.StandardError.ReadToEndAsync()
      $hello = @{protocol='winesnap-dev11-job-v1'; pin=$binding.pin} | ConvertTo-Json -Depth 5 -Compress
      $process.StandardInput.WriteLine($hello)
      $process.StandardInput.Flush()
    } catch { } # A failed backend launch must not prevent the independent vault sweep.

    $operator = @{
      Begin = { (Invoke-OwnedJournalPipe $process 'begin').attempt }
      Prune = { param($Lease) (Invoke-OwnedJournalPipe $process 'prune' $Lease).removed }
      Capture = {
        param($Lease)
        $reply = Invoke-OwnedJournalPipe $process 'capture' $Lease
        if ($null -ne $reply.bytes) {
          if ($reply.bytes -isnot [string] -or -not $reply.bytes) { throw 'Private journal capture refused.' }
          return ,[Convert]::FromBase64String($reply.bytes)
        }
      }
      Pass = { param($Lease) (Invoke-OwnedJournalPipe $process 'pass' $Lease).verified }
    }
    return (Invoke-OwnedJournalRetentionTick (Join-Path $Root 'vault') $binding.pin.journalId $operator)
  } finally {
    if ($process) {
      try { $process.StandardInput.Close() } catch { }
      try {
        if (-not $process.WaitForExit(5000)) { $process.Kill($true); $null = $process.WaitForExit(5000) }
      } finally { $process.Dispose() }
    }
  }
}

# Construct an in-memory definition only. Registration is outside this source checkpoint.
function New-OwnedJournalTaskDefinition([string]$Runner, [DateTime]$FirstTick) {
  $entry = Assert-OwnedJournalPath $Runner
  if (-not [IO.File]::Exists($entry) -or [IO.Path]::GetFileName($entry) -cne 'run-owned-private-journal-job.ps1') { throw 'Private journal task entry refused.' }
  $pwsh = (Get-Process -Id $PID).Path
  $who = [Security.Principal.WindowsIdentity]::GetCurrent()
  $action = New-ScheduledTaskAction -Execute $pwsh -WorkingDirectory ([IO.Path]::GetDirectoryName($entry)) `
    -Argument ('-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -File "' + $entry + '"')
  $principal = New-ScheduledTaskPrincipal -UserId $who.User.Value -LogonType Interactive -RunLevel Limited
  $triggers = @((New-ScheduledTaskTrigger -AtLogOn -User $who.Name),
    (New-ScheduledTaskTrigger -Once -At $FirstTick -RepetitionInterval ([TimeSpan]::FromHours(1))))
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit ([TimeSpan]::FromMinutes(4)) -RestartCount 3 -RestartInterval ([TimeSpan]::FromMinutes(10)) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  return (New-ScheduledTask -Action $action -Principal $principal -Trigger $triggers -Settings $settings `
    -Description 'WineSnap private retention only - separately approved local installation')
}
