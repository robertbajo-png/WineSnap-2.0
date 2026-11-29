$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'These fixtures require local Windows path validation.' }

$script:probe = Join-Path $PSScriptRoot 'check-owned-private-journal-host.ps1'
$script:pagingState = 'active'
$script:snapshotState = 'present'
$script:encryptionState = 'complete'
$script:dumpState = 3
$script:localFixturePath = Join-Path ([Environment]::SystemDirectory) 'winesnap-host-fixture'
$script:redirectedFixturePath = '\\winesnap-host-fixture.invalid\no-connection'

function Get-CimInstance {
  [CmdletBinding()]
  param($Namespace, $ClassName, $Filter, $Property, $OperationTimeoutSec)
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
      if ($snapshotState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($snapshotState -eq 'present') { [pscustomobject]@{ VolumeName = 'synthetic-snapshot-volume' } }
    }
    default { throw 'Unexpected probe.' }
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
  if ($raw -match 'winesnap-host-fixture|synthetic-snapshot-volume') { throw 'Raw path or volume escaped the report.' }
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
    $report.windowsSystemDumps.dedicatedBacking.evidence -cne 'unresolved_local_path' -or $report.windowsVolumeSnapshots.state -cne 'present') {
  throw 'Active paging, small-dump target or visible snapshot was misclassified.'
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
$script:encryptionState = 'denied'
$script:dumpState = $null
$report = Read-FixtureReport
if ($report.windowsPaging.state -cne 'unknown' -or $report.windowsPaging.evidence -cne 'access_denied' -or
    $report.windowsVolumeSnapshots.state -cne 'unknown' -or $report.windowsVolumeSnapshots.evidence -cne 'access_denied' -or
    $report.localVolumeEvidence.windows.status -cne 'unknown' -or $report.localVolumeEvidence.windows.evidence -cne 'access_denied' -or
    $report.windowsSystemDumps.configuredKind -cne 'unknown' -or $null -ne $report.windowsSystemDumps.target) {
  throw 'An unavailable provider or absent dump setting was treated as known.'
}
'private_journal_host_probes_passed'
