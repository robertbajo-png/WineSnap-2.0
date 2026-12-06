$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'These fixtures require local Windows path validation.' }

$script:probe = Join-Path $PSScriptRoot 'check-owned-private-journal-host.ps1'
$script:pagingState = 'active'
$script:snapshotState = 'present'
$script:volumeState = 'unique'
$script:sourceSnapshotState = 'present'
$script:scopedInventoryState = 'match'
$script:storageSnapshotState = 'same'
$script:sourceVolumeKey = '\\?\Volume{11111111-1111-1111-1111-111111111111}\'
$script:otherVolumeKey = '\\?\Volume{22222222-2222-2222-2222-222222222222}\'
$script:shadowQueries = [Collections.Generic.List[string]]::new()
$script:encryptionLookups = [Collections.Generic.List[string]]::new()
$script:encryptionState = 'complete'
$script:otherEncryptionState = 'complete'
$script:dumpState = 3
$script:localFixturePath = Join-Path ([Environment]::SystemDirectory) 'winesnap-host-fixture'
$script:redirectedFixturePath = '\\winesnap-host-fixture.invalid\no-connection'

function Get-FixtureShadowId([int]$Index) {
  return "{11000000-aaaa-bbbb-cccc-$($Index.ToString('x12'))}"
}

function Get-FixtureAssociationCount {
  switch ($sourceSnapshotState) { 'present' { 1 } 'two' { 2 } 'many' { 9 } default { 0 } }
}

function Get-CimInstance {
  [CmdletBinding()]
  param($Namespace, $ClassName, $Filter, $Property, $OperationTimeoutSec, [switch]$KeyOnly)
  switch -Exact ($ClassName) {
    'Win32_EncryptableVolume' {
      if ($Filter -ieq "DeviceID = '$($sourceVolumeKey.Replace('\','\\'))'") {
        $state = $encryptionState
        $device = $sourceVolumeKey
      } elseif ($Filter -ieq "DeviceID = '$($otherVolumeKey.Replace('\','\\'))'") {
        $state = $otherEncryptionState
        $device = $otherVolumeKey
      } else { throw 'Unexpected encryption query.' }
      $encryptionLookups.Add($device)
      if ($state -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($state -eq 'missing') { return }
      if ($state -eq 'mismatched') {
        $device = if ($device -ieq $sourceVolumeKey) { $otherVolumeKey } else { $sourceVolumeKey }
        $state = 'complete'
      }
      [pscustomobject]@{ Fixture = 'volume'; DeviceID = $device; EncryptionState = $state }
    }
    'Win32_PageFileUsage' {
      if ($pagingState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($pagingState -eq 'active') { [pscustomobject]@{ Name = $localFixturePath } }
    }
    'Win32_ShadowCopy' {
      if ($Filter) {
        $escaped = $sourceVolumeKey.Replace('\','\\')
        if ($KeyOnly -or ($Property -join ',') -cne 'ID,VolumeName' -or
          $Filter -ine "VolumeName = '$escaped' OR VolumeName = '$($escaped.TrimEnd('\'))'") {
          throw 'Unexpected scoped shadow inventory query.'
        }
        if ($scopedInventoryState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
        $count = switch ($scopedInventoryState) {
          'empty' { 0 }
          'other_id' { 1 }
          'wrong_volume' { 1 }
          'inventory_only' { 1 }
          'duplicate' { 2 }
          'many' { 9 }
          default { Get-FixtureAssociationCount }
        }
        for ($i = 0; $i -lt $count; $i++) {
          $index = switch ($scopedInventoryState) { 'other_id' { 77 } 'duplicate' { 0 } default { $i } }
          [pscustomobject]@{
            ID = (Get-FixtureShadowId $index).TrimStart('{').TrimEnd('}').ToUpperInvariant()
            VolumeName = if ($scopedInventoryState -eq 'wrong_volume') { $otherVolumeKey }
              else { $sourceVolumeKey.TrimEnd('\').ToUpperInvariant() }
          }
        }
        return
      }
      if (-not $KeyOnly) { throw 'Unexpected shadow data request.' }
      if ($snapshotState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($snapshotState -eq 'present') { [pscustomobject]@{ ID = 'synthetic-vss-copy' } }
    }
    'Win32_Volume' {
      if ($Filter -cnotmatch "^DriveLetter = '([A-Za-z]:)'$" -or ($Property -join ',') -cne 'DeviceID,DriveLetter') { throw 'Unexpected volume scope.' }
      if ($volumeState -eq 'missing') { return }
      $mount = if ($volumeState -eq 'wrong_mount') { '??' } else { $Matches[1] }
      [pscustomobject]@{ Fixture = 'shadow-source'; DeviceID = $sourceVolumeKey; DriveLetter = $mount }
      if ($volumeState -eq 'ambiguous') { [pscustomobject]@{ Fixture = 'shadow-source'; DeviceID = $otherVolumeKey; DriveLetter = $mount } }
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
      $count = Get-FixtureAssociationCount
      for ($i = 0; $i -lt $count; $i++) { [pscustomobject]@{ Fixture = 'shadow-copy'; ID = (Get-FixtureShadowId $i) } }
    }
    'Win32_ShadowOn' {
      if ($InputObject.Fixture -cne 'shadow-copy' -or $ResultClassName -cne 'Win32_Volume') { throw 'Unexpected storage lookup.' }
      if ($storageSnapshotState -eq 'denied') { throw [UnauthorizedAccessException]::new() }
      if ($storageSnapshotState -in @('other','incomplete')) { [pscustomobject]@{ DeviceID = $otherVolumeKey } }
      if ($storageSnapshotState -in @('malformed','incomplete')) { [pscustomobject]@{ DeviceID = 'synthetic-vss-missing-device' } }
      if ($storageSnapshotState -eq 'same') { [pscustomobject]@{ DeviceID = $sourceVolumeKey.TrimEnd('\').ToUpperInvariant() } }
      if ($storageSnapshotState -eq 'many') {
        for ($i = 0; $i -lt 9; $i++) { [pscustomobject]@{ DeviceID = $otherVolumeKey } }
      }
    }
    default { throw 'Unexpected association.' }
  }
}

function Invoke-CimMethod {
  [CmdletBinding()]
  param($InputObject, $MethodName, $OperationTimeoutSec)
  if ($InputObject.Fixture -cne 'volume') { throw 'Unexpected input.' }
  switch -Exact ($MethodName) {
    'GetProtectionStatus' { @{ ReturnValue = 0; ProtectionStatus = [int]($InputObject.EncryptionState -ne 'off') } }
    'GetConversionStatus' {
      if ($InputObject.EncryptionState -eq 'partial') { @{ ReturnValue = 0; ConversionStatus = 2; EncryptionPercentage = 50 } }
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
  if ($raw -match 'winesnap-host-fixture|synthetic-vss-|11000000-aaaa-bbbb-cccc|Volume\{') { throw 'Raw path or volume escaped the report.' }
  $result = $raw | ConvertFrom-Json
  if (-not $result.readOnly -or $result.journalActivationEvaluated -or $result.syncAndSnapshotExclusion -cne 'unverified') {
    throw 'Metadata was treated as activation evidence.'
  }
  return $result
}

& {
  $initial = . $script:probe -MetadataFunctionsOnly
  if ($null -ne $initial -or $encryptionLookups.Count -or $shadowQueries.Count) { throw 'Loading the metadata functions queried the host.' }
  $evidence = Get-LocalPathEvidence $localFixturePath
  if ($evidence.status -cne 'protected' -or
      $evidence.shadowCopies.differentialProtection -cne 'all_reported_targets_protected') {
    throw 'The separately loaded exact source metadata check did not work.'
  }
}

$report = Read-FixtureReport
if ($report.windowsPaging.state -cne 'reported' -or $report.windowsPaging.volumes.Count -ne 1 -or
    $report.windowsPaging.volumes[0].status -cne 'protected' -or -not $report.windowsPaging.volumes[0].onWindowsVolume -or
    $report.windowsSystemDumps.configuredKind -cne 'small' -or $report.windowsSystemDumps.target.status -cne 'protected' -or
    $report.windowsSystemDumps.dedicatedBacking.evidence -cne 'unresolved_local_path' -or $report.windowsVolumeSnapshots.state -cne 'present' -or
    $report.localVolumeEvidence.windows.shadowCopies.source -cne 'present' -or
    $report.windowsPaging.volumes[0].shadowCopies.differentialStorage -cne 'source_volume_reported_for_all' -or
    $report.windowsPaging.volumes[0].shadowCopies.differentialProtection -cne 'all_reported_targets_protected') {
  throw 'Active paging, small-dump target or visible snapshot was misclassified.'
}

$script:encryptionState = 'mismatched'
$volume = (Read-FixtureReport).localVolumeEvidence.windows
if ($volume.status -cne 'unknown' -or $volume.shadowCopies.source -cne 'present' -or
    $volume.shadowCopies.differentialProtection -cne 'unknown') {
  throw 'A mismatched encryption provider identity was accepted for the source or same-volume differential data.'
}
$script:encryptionState = 'complete'

$script:storageSnapshotState = 'other'
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.source -cne 'present' -or $coverage.differentialStorage -cne 'another_volume_id_reported' -or
    $coverage.differentialProtection -cne 'all_reported_targets_protected') {
  throw 'Differential storage with a different volume identifier was not detected.'
}

foreach ($state in @('off','partial','denied','missing','mismatched')) {
  $script:otherEncryptionState = $state
  $coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
  $expected = if ($state -eq 'off') { 'at_least_one_target_not_protected' } else { 'unknown' }
  if ($coverage.differentialStorage -cne 'another_volume_id_reported' -or
      $coverage.differentialProtection -cne $expected) {
    throw 'The other volume inherited the source volume protection or lost verified negative evidence.'
  }
}
$script:otherEncryptionState = 'complete'

$script:storageSnapshotState = 'incomplete'
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.differentialStorage -cne 'another_volume_id_reported' -or
    $coverage.evidence -cne 'differential_location_unreported' -or $coverage.differentialProtection -cne 'unknown') {
  throw 'A partially mapped differential store was reported as fully protected.'
}

foreach ($case in @(@{state='malformed'; evidence='differential_location_unreported'},
                    @{state='many'; evidence='differential_volume_scope_limit'})) {
  $script:storageSnapshotState = $case.state
  $encryptionLookups.Clear()
  $coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
  if ($coverage.source -cne 'present' -or $coverage.evidence -cne $case.evidence -or
      $coverage.differentialProtection -cne 'unknown' -or $encryptionLookups.Count -ne 1 -or
      $encryptionLookups[0] -cne $sourceVolumeKey) {
    throw 'Malformed or oversized differential storage triggered an encryption lookup.'
  }
}

foreach ($fixture in @(@{state='empty'; evidence='differential_location_unreported'}, @{state='denied'; evidence='access_denied'})) {
  $script:storageSnapshotState = $fixture.state
  $coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
  if ($coverage.source -cne 'present' -or $coverage.differentialStorage -cne 'unknown' -or $coverage.evidence -cne $fixture.evidence) {
    throw 'Missing differential metadata did not preserve the observed source.'
  }
}

foreach ($case in @('missing','ambiguous','wrong_mount')) {
  $script:volumeState = $case
  $shadowQueries.Clear()
  $encryptionLookups.Clear()
  $volume = (Read-FixtureReport).localVolumeEvidence.windows
  if ($volume.status -cne 'unknown' -or $volume.evidence -cne 'unresolved_volume' -or
      $volume.shadowCopies.source -cne 'unknown' -or $volume.shadowCopies.evidence -cne 'unresolved_volume' -or
      $shadowQueries.Count -ne 0 -or $encryptionLookups.Count -ne 0) {
    throw 'An unresolved source volume was queried or accepted.'
  }
}
$script:volumeState = 'unique'

$script:storageSnapshotState = 'same'
$script:sourceSnapshotState = 'two'
$shadowQueries.Clear()
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.source -cne 'present' -or $coverage.evidence -cne 'vss_sources_cross_checked' -or
    $coverage.differentialProtection -cne 'all_reported_targets_protected' -or
    @($shadowQueries | Where-Object { $_ -ceq 'Win32_ShadowOn' }).Count -ne 2) {
  throw 'The probe did not check both corroborated copies.'
}

foreach ($case in @(
  @{list='empty'; source='two'; reason='source_inventory_mismatch'},
  @{list='other_id'; source='present'; reason='source_inventory_mismatch'},
  @{list='inventory_only'; source='empty'; reason='source_inventory_mismatch'},
  @{list='wrong_volume'; source='present'; reason='source_rows_unverified'},
  @{list='duplicate'; source='two'; reason='source_rows_unverified'},
  @{list='many'; source='present'; reason='copy_scope_limit'},
  @{list='denied'; source='present'; reason='access_denied'}
)) {
  $script:scopedInventoryState = $case.list
  $script:sourceSnapshotState = $case.source
  $shadowQueries.Clear()
  $coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
  if ($coverage.source -cne 'present' -or $coverage.evidence -cne $case.reason -or
      $coverage.differentialProtection -cne 'unknown' -or $shadowQueries.Contains('Win32_ShadowOn')) {
    throw 'An incomplete or inconsistent inventory was accepted for differential protection.'
  }
}
$script:sourceSnapshotState = 'empty'
$script:scopedInventoryState = 'denied'
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.source -cne 'unknown' -or $coverage.evidence -cne 'access_denied' -or
    $coverage.differentialProtection -cne 'unknown') {
  throw 'An empty association was accepted with the scoped inventory denied.'
}
$script:scopedInventoryState = 'match'

$script:sourceSnapshotState = 'many'
$shadowQueries.Clear()
$coverage = (Read-FixtureReport).localVolumeEvidence.windows.shadowCopies
if ($coverage.source -cne 'present' -or $coverage.differentialStorage -cne 'unknown' -or
    $coverage.evidence -cne 'copy_scope_limit' -or $shadowQueries.Contains('Win32_ShadowOn')) {
  throw 'An oversized copy inventory triggered per-copy probes.'
}

$script:sourceSnapshotState = 'empty'
$report = Read-FixtureReport
if ($report.windowsVolumeSnapshots.state -cne 'present' -or $report.localVolumeEvidence.windows.shadowCopies.source -cne 'none_reported' -or
    $report.localVolumeEvidence.windows.shadowCopies.evidence -cne 'vss_sources_cross_checked' -or
    $report.localVolumeEvidence.windows.shadowCopies.differentialProtection -cne 'not_applicable') {
  throw 'The unscoped snapshot result was mistaken for the selected volume result.'
}

$script:snapshotState = 'denied'
$report = Read-FixtureReport
if ($report.windowsVolumeSnapshots.state -cne 'unknown' -or $report.localVolumeEvidence.windows.shadowCopies.source -cne 'unknown' -or
    $report.localVolumeEvidence.windows.shadowCopies.evidence -cne 'access_denied' -or
    $report.localVolumeEvidence.windows.shadowCopies.differentialProtection -cne 'unknown') {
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
