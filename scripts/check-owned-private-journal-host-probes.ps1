$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'These fixtures require local Windows path validation.' }

$script:probe = Join-Path $PSScriptRoot 'check-owned-private-journal-host.ps1'
$script:pagingState = 'active'
$script:snapshotState = 'present'
$script:volumeState = 'unique'
$script:sourceSnapshotState = 'present'
$script:storageSnapshotState = 'same'
$script:sourceVolumeKey = 'synthetic-vss-volume-1\'
$script:otherVolumeKey = 'synthetic-vss-volume-2\'
$script:shadowQueries = [Collections.Generic.List[string]]::new()
$script:encryptionState = 'complete'
$script:dumpState = 3
$script:localFixturePath = Join-Path ([Environment]::SystemDirectory) 'winesnap-host-fixture'
$script:redirectedFixturePath = '\\winesnap-host-fixture.invalid\no-connection'

function Get-CimInstance {
  [CmdletBinding()]
  param($Namespace, $ClassName, $Filter, $Property, $OperationTimeoutSec, [switch]$KeyOnly)
  switch -Exact ($ClassName) {
    'Win32_EncryptableVolume' {
      if ($encryptionState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      [pscustomobject]@{ Fixture = 'volume' }
    }
    'Win32_PageFileUsage' {
      if ($pagingState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($pagingState -eq 'active') { [pscustomobject]@{ Name = $localFixturePath } }
    }
    'Win32_ShadowCopy' {
      if (-not $KeyOnly) { throw 'Unexpected shadow data request.' }
      if ($snapshotState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($snapshotState -eq 'present') { [pscustomobject]@{ ID = 'synthetic-vss-copy' } }
    }
    'Win32_Volume' {
      if ($Filter -cnotmatch "^DriveLetter = '[A-Za-z]:'$" -or $Property -cne 'DeviceID') { throw 'Unexpected volume scope.' }
      if ($volumeState -eq 'missing') { return }
      [pscustomobject]@{ Fixture = 'shadow-source'; DeviceID = $sourceVolumeKey }
      if ($volumeState -eq 'ambiguous') { [pscustomobject]@{ Fixture = 'shadow-source'; DeviceID = $otherVolumeKey } }
    }
    default { throw 'Unexpected probe.' }
  }
}

function Get-CimAssociatedInstance {
  [CmdletBinding()]
  param($InputObject, $Association, $ResultClassName, $OperationTimeoutSec, [switch]$KeyOnly)
  if (-not $KeyOnly) { throw 'Unexpected shadow data request.' }
  $shadowQueries.Add($Association)
  switch -Exact ($Association) {
    'Win32_ShadowFor' {
      if ($InputObject.Fixture -cne 'shadow-source' -or $ResultClassName -cne 'Win32_ShadowCopy') { throw 'Unexpected source lookup.' }
      if ($sourceSnapshotState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      $count = switch ($sourceSnapshotState) { 'present' { 1 } 'many' { 9 } default { 0 } }
      for ($i = 0; $i -lt $count; $i++) { [pscustomobject]@{ Fixture = 'shadow-copy'; ID = "synthetic-vss-copy-$i" } }
    }
    'Win32_ShadowOn' {
      if ($InputObject.Fixture -cne 'shadow-copy' -or $ResultClassName -cne 'Win32_Volume') { throw 'Unexpected storage lookup.' }
      if ($storageSnapshotState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($storageSnapshotState -eq 'other') { [pscustomobject]@{ DeviceID = $otherVolumeKey } }
      if ($storageSnapshotState -eq 'same') { [pscustomobject]@{ DeviceID = $sourceVolumeKey.TrimEnd('\').ToUpperInvariant() } }
    }
    default { throw 'Unexpected association.' }
  }
}

function Invoke-CimMethod {
  [CmdletBinding()]
  param($InputObject, $MethodName, $OperationTimeoutSec)
  if ($InputObject.Fixture -cne 'volume') { throw 'Unexpected input.' }
  switch -Exact ($MethodName) {
    'GetProtectionStatus' { @{ ReturnValue = 0; ProtectionStatus = 1 } }
    'GetConversionStatus' {
      if ($encryptionState -eq 'partial') { @{ ReturnValue = 0; ConversionStatus = 2; EncryptionPercentage = 50 } }
      else { @{ ReturnValue = 0; ConversionStatus = 1; EncryptionPercentage = 100 } }
    }
    default { throw 'Unexpected provider method.' }
  }
}

function Get-ItemProperty {
  [CmdletBinding()]
  param($LiteralPath)
  if ($LiteralPath -cne 'HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl') { throw 'Unexpected registry key.' }
  [pscustomobject]@{
    CrashDumpEnabled = $dumpState
    MinidumpDir = $localFixturePath
    DumpFile = $redirectedFixturePath
    DedicatedDumpFile = $redirectedFixturePath
  }
}

function Read-FixtureReport {
  $raw = & $script:probe
  if ($raw -match 'winesnap-host-fixture|synthetic-vss-') { throw 'Raw path or volume escaped the report.' }
  $result = $raw | ConvertFrom-Json
  if (-not $result.readOnly -or $result.journalActivationEvaluated -or $result.syncAndSnapshotExclusion -cne 'unverified') {
    throw 'Metadata was treated as activation evidence.'
  }
  return $result
}

$report = Read-FixtureReport
if ($report.windowsPaging.state -cne 'reported' -or $report.windowsPaging.volumes.Count -ne 1 -or
    $report.windowsPaging.volumes[0].status -cne 'protected' -or -not $report.windowsPaging.volumes[0].onWindowsVolume -or
    $report.windowsSystemDumps.configuredKind -cne 'small' -or $report.windowsSystemDumps.target.status -cne 'protected' -or
    $report.windowsSystemDumps.dedicatedBacking.evidence -cne 'unresolved_local_path' -or $report.windowsVolumeSnapshots.state -cne 'present' -or
    $report.localVolumeEvidence.windows.shadowCopies.source -cne 'present' -or
    $report.windowsPaging.volumes[0].shadowCopies.differentialStorage -cne 'source_volume_reported_for_all') {
  throw 'Active paging, small-dump target or visible snapshot was misclassified.'
}

$script:storageSnapshotState = 'other'
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.source -cne 'present' -or $coverage.differentialStorage -cne 'another_volume_id_reported') {
  throw 'Differential storage with a different volume identifier was not detected.'
}

foreach ($fixture in @(@{state='empty'; evidence='differential_location_unreported'}, @{state='denied'; evidence='access_denied'})) {
  $script:storageSnapshotState = $fixture.state
  $coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
  if ($coverage.source -cne 'present' -or $coverage.differentialStorage -cne 'unknown' -or $coverage.evidence -cne $fixture.evidence) {
    throw 'Missing differential metadata did not preserve the observed source.'
  }
}

foreach ($case in @('missing','ambiguous')) {
  $script:volumeState = $case
  $shadowQueries.Clear()
  $coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
  if ($coverage.source -cne 'unknown' -or $coverage.evidence -cne 'unresolved_volume' -or $shadowQueries.Count -ne 0) {
    throw 'An unresolved source volume was queried or accepted.'
  }
}
$script:volumeState = 'unique'

$script:sourceSnapshotState = 'many'
$shadowQueries.Clear()
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.source -cne 'present' -or $coverage.differentialStorage -cne 'unknown' -or
    $coverage.evidence -cne 'copy_scope_limit' -or $shadowQueries.Contains('Win32_ShadowOn')) {
  throw 'An oversized copy inventory triggered per-copy probes.'
}

$script:sourceSnapshotState = 'empty'
$report = Read-FixtureReport
if ($report.windowsVolumeSnapshots.state -cne 'present' -or $report.localVolumeEvidence.windows.shadowCopies.source -cne 'none_reported') {
  throw 'The unscoped snapshot result was mistaken for the selected volume result.'
}

$script:snapshotState = 'denied'
$report = Read-FixtureReport
if ($report.windowsVolumeSnapshots.state -cne 'unknown' -or $report.localVolumeEvidence.windows.shadowCopies.source -cne 'unknown' -or
    $report.localVolumeEvidence.windows.shadowCopies.evidence -cne 'access_denied') {
  throw 'An empty association with unavailable inventory was treated as absence.'
}

$script:pagingState = 'empty'
$script:snapshotState = 'empty'
$script:encryptionState = 'partial'
$script:dumpState = 7
$report = Read-FixtureReport
if ($report.windowsPaging.state -cne 'none_reported' -or $report.windowsVolumeSnapshots.state -cne 'none_reported' -or
    $report.localVolumeEvidence.windows.status -cne 'unknown' -or $report.windowsSystemDumps.configuredKind -cne 'automatic' -or
    $report.windowsSystemDumps.target.evidence -cne 'unresolved_local_path') {
  throw 'An empty inventory, incomplete encryption or redirected automatic target was misclassified.'
}

$script:pagingState = 'denied'
$script:snapshotState = 'denied'
$script:sourceSnapshotState = 'denied'
$script:encryptionState = 'denied'
$script:dumpState = $null
$report = Read-FixtureReport
if ($report.windowsPaging.state -cne 'unknown' -or $report.windowsPaging.evidence -cne 'access_denied' -or
    $report.windowsVolumeSnapshots.state -cne 'unknown' -or $report.windowsVolumeSnapshots.evidence -cne 'access_denied' -or
    $report.localVolumeEvidence.windows.status -cne 'unknown' -or $report.localVolumeEvidence.windows.evidence -cne 'access_denied' -or
    $report.localVolumeEvidence.windows.shadowCopies.source -cne 'unknown' -or
    $report.localVolumeEvidence.windows.shadowCopies.evidence -cne 'access_denied' -or
    $report.windowsSystemDumps.configuredKind -cne 'unknown' -or $null -ne $report.windowsSystemDumps.target) {
  throw 'An unavailable provider or absent dump setting was treated as known.'
}
'private_journal_host_probes_passed'
