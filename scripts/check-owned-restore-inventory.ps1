param()
$ErrorActionPreference='Stop'
if(-not $IsWindows -or $args.Count){throw 'This synthetic check requires Windows and no inputs.'}
. (Join-Path $PSScriptRoot 'lib/owned-restore-inventory.ps1')
$docker=Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe'
$run=[guid]::NewGuid().ToString('N').Substring(0,16)
$prefix="winesnap-owned-restore-$run"
$tag="winesnap.restore-inventory-check=$run"
$image='node:22-bookworm-slim'
$resources=[System.Collections.Generic.List[object]]::new()
$report=[ordered]@{synthetic=$true;completed=$false;cleanupCompleted=$false}

function Invoke-InventoryDocker([string[]]$Arguments) {
  $rows=& $docker --host npipe:////./pipe/dockerDesktopLinuxEngine @Arguments 2>$null
  if($LASTEXITCODE -ne 0){throw 'Synthetic inventory command failed.'}
  $rows
}
function Remove-InventoryFixture($Resource) {
  $format=if($Resource.Kind -ceq 'container'){'{{index .Config.Labels "winesnap.restore-inventory-check"}}'}else{'{{index .Labels "winesnap.restore-inventory-check"}}'}
  if((Invoke-InventoryDocker @($Resource.Kind,'inspect','--format',$format,$Resource.Id)) -cne $run){throw 'Unexpected synthetic inventory fixture.'}
  $null=Invoke-InventoryDocker @($Resource.Kind,'rm',$Resource.Id)
  $null=$resources.Remove($Resource)
}
$read={param([string[]]$Arguments) Invoke-InventoryDocker $Arguments}
try {
  $report.phase='unavailable_inventory'
  if(Test-OwnedRestoreInventoryEmpty -Run $run -ListDocker {throw 'Simulated Docker outage.'}){throw 'An unavailable list cannot prove absence.'}
  $report.unavailableDoesNotProveAbsence=$true
  if(-not (Test-OwnedRestoreInventoryEmpty -Run $run -ListDocker $read)){throw 'Synthetic scope is not empty.'}

  $report.phase='stopped_container_name'
  if((Invoke-InventoryDocker @('image','inspect','--format','{{json .Config.Volumes}}',$image)) -cne 'null'){throw 'Synthetic image must not declare volumes.'}
  $container=@{Kind='container';Id=Invoke-InventoryDocker @('create','--pull=never','--network','none','--read-only','--label',$tag,'--name',"$prefix-probe",$image)}
  if($container.Id -cnotmatch '^[a-f0-9]{64}$'){throw 'Expected one synthetic container ID.'}
  $resources.Add($container)
  if(Test-OwnedRestoreInventoryEmpty -Run $run -ListDocker $read){throw 'Stopped fixture was not detected.'}
  $report.stoppedContainerDetectedByName=$true
  Remove-InventoryFixture $container

  $report.phase='network_name_and_run_label'
  foreach($mode in @('name','label')){
    $networkArgs=@('network','create','--internal','--label',$tag)
    if($mode -ceq 'label'){$networkArgs+=@('--label',"winesnap.restore=$run","$prefix-renamed")}
    else {$networkArgs+=$prefix}
    $network=@{Kind='network';Id=Invoke-InventoryDocker $networkArgs}
    if($network.Id -cnotmatch '^[a-f0-9]{64}$'){throw 'Expected one synthetic network ID.'}
    $resources.Add($network)
    if(Test-OwnedRestoreInventoryEmpty -Run $run -ListDocker $read){throw 'Synthetic network was not detected.'}
    Remove-InventoryFixture $network
  }
  $report.networkDetectedByNameAndRunLabel=$true
  $report.phase='verified_absence'
  if(-not (Test-OwnedRestoreInventoryEmpty -Run $run -ListDocker $read)){throw 'Synthetic scope is still present.'}
  $report.completed=$true
} catch {
  $report.failure='synthetic_restore_inventory_not_accepted'
  $report.failureLine=$_.InvocationInfo.ScriptLineNumber
} finally {
  foreach($resource in @($resources.ToArray())) {
    try {Remove-InventoryFixture $resource} catch { }
  }
  $report.cleanupCompleted=$resources.Count -eq 0 -and (Test-OwnedRestoreInventoryEmpty -Run $run -ListDocker $read)
  $report | ConvertTo-Json -Compress
  if(-not $report.completed -or -not $report.cleanupCompleted){exit 1}
}
