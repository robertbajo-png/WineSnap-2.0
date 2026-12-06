. (Join-Path $PSScriptRoot 'owned-restore-inventory.ps1')

function Invoke-OwnedIsolatedRestore {
  param(
    [Parameter(Mandatory)][byte[]]$Plain,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{16}$')][string]$Run
  )
  if($Plain.Length -lt 1 -or $Plain.Length -gt 128MB){throw 'Unexpected owned archive size.'}
  $scripts=Split-Path -Parent $PSScriptRoot
  $start=[Diagnostics.ProcessStartInfo]::new()
  $start.FileName=Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe'
  $start.WorkingDirectory=Split-Path -Parent $scripts
  $start.UseShellExecute=$false;$start.CreateNoWindow=$true
  $start.RedirectStandardInput=$true;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
  $start.Environment.Clear()
  foreach($key in @('PATH','PATHEXT','COMSPEC','SystemRoot','WINDIR','SystemDrive','ProgramData','ALLUSERSPROFILE','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP')){
    $value=[Environment]::GetEnvironmentVariable($key);if($value){$start.Environment[$key]=$value}
  }
  $start.Environment['WINESNAP_OWNED_RESTORE_PIPE']='1';$start.Environment['WINESNAP_OWNED_RESTORE_ID']=$Run
  $start.ArgumentList.Add((Join-Path $scripts 'rehearse-owned-recovery.mjs'))
  $process=$null
  try {
    $process=[Diagnostics.Process]::Start($start)
    $output=$process.StandardOutput.ReadToEndAsync();$errors=$process.StandardError.ReadToEndAsync()
    try { $process.StandardInput.BaseStream.Write($Plain,0,$Plain.Length);$process.StandardInput.Close() }
    finally { [Array]::Clear($Plain,0,$Plain.Length) }
    if(-not $process.WaitForExit(600000)){throw 'Owned restore timed out.'}
    if(-not [Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($output,$errors),5000)){throw 'Owned restore output did not close.'}
    $raw=$output.GetAwaiter().GetResult();$errors.GetAwaiter().GetResult() | Out-Null
    if($raw.Length -gt 32KB){throw 'Unexpected restore output.'}
    $restored=$raw | ConvertFrom-Json -Depth 8
    if($restored.project -cne 'winesnap-owned-local' -or $restored.productionTouched -ne $false -or $restored.hostedTestTouched -ne $false){throw 'Unexpected restore scope.'}
    if($process.ExitCode -ne 0){$restored.completed=$false}
    return $restored
  } finally {
    if($process){
      try {if(-not $process.HasExited){$process.Kill($true);$null=$process.WaitForExit(5000)}}
      finally {$process.Dispose()}
    }
    $start.Environment.Clear()
  }
}

function Complete-OwnedIsolatedRestoreCleanup {
  param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{16}$')][string]$Run)

  $prefix="winesnap-owned-restore-$Run"
  $docker=Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe'
  $engine='npipe:////./pipe/dockerDesktopLinuxEngine'
  $PSNativeCommandUseErrorActionPreference=$false
  $clean=$true
  # Exact names and invocation labels only. No host paths or permanent volumes.
  foreach($suffix in @('storage','rest','auth','probe','db')){
    $name="$prefix-$suffix"
    $identity=& $docker --host $engine inspect --format '{{index .Config.Labels "winesnap.scope"}}|{{index .Config.Labels "winesnap.restore"}}|{{.HostConfig.NetworkMode}}' $name 2>$null
    if($LASTEXITCODE -eq 0){
      if($identity -ceq "owned-backup-rehearsal|$Run|$prefix"){
        & $docker --host $engine rm --force $name 2>$null | Out-Null
        if($LASTEXITCODE -ne 0){$clean=$false}
      }else{$clean=$false}
    }
  }
  $net=& $docker --host $engine network inspect --format '{{index .Labels "winesnap.scope"}}|{{index .Labels "winesnap.restore"}}|{{.Internal}}' $prefix 2>$null
  if($LASTEXITCODE -eq 0){
    if($net -ceq "owned-backup-rehearsal|$Run|true"){
      & $docker --host $engine network rm $prefix 2>$null | Out-Null
      if($LASTEXITCODE -ne 0){$clean=$false}
    }else{$clean=$false}
  }
  $inventory=Test-OwnedRestoreInventoryEmpty -Run $Run -ListDocker {
    param([string[]]$Arguments)
    $rows=& $docker --host $engine @Arguments 2>$null
    if($LASTEXITCODE -ne 0){throw 'Restore inventory unavailable.'}
    $rows
  }
  return @{ cleanupCompleted=($clean -and $inventory); cleanupInventoryVerified=$inventory }
}
