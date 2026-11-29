$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')

function Get-MetadataFailure($Failure) {
  # CIM can return either the name or the numeric access-denied status.
  if ($Failure.Exception.StatusCode -in @('AccessDenied', 2) -or
    $Failure.Exception -is [UnauthorizedAccessException]) { return 'access_denied' }
  return 'unavailable'
}

# Only provider metadata for the identified local volumes. Never read key protectors.
function Get-LocalVolumeEvidence([string]$Mount) {
  $status = 'unknown'; $provider = 'unavailable'
  try {
    $volume = @(Get-CimInstance -Namespace 'root/CIMV2/Security/MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -Filter "DriveLetter = '$Mount'" -OperationTimeoutSec 8)
    if ($volume.Count -eq 1) {
      $protection = Invoke-CimMethod -InputObject $volume[0] -MethodName GetProtectionStatus -OperationTimeoutSec 8
      $conversion = Invoke-CimMethod -InputObject $volume[0] -MethodName GetConversionStatus -OperationTimeoutSec 8
      if ($protection.ReturnValue -eq 0 -and $conversion.ReturnValue -eq 0) {
        $provider = 'BitLocker'
        if ($protection.ProtectionStatus -eq 1 -and $conversion.ConversionStatus -eq 1 -and $conversion.EncryptionPercentage -eq 100) { $status = 'protected' }
        elseif ($protection.ProtectionStatus -eq 0) { $status = 'not_protected' }
      }
    }
  } catch {
    $provider = Get-MetadataFailure $_
  }
  return @{status=$status; evidence=$provider}
}

function Get-LocalVolumeShadowEvidence([string]$Mount, $Inventory) {
  $result = @{source='unknown'; differentialStorage='unknown'; evidence='unavailable'}
  try {
    $volumes = @(Get-CimInstance -ClassName Win32_Volume -Filter "DriveLetter = '$Mount'" -Property DeviceID -OperationTimeoutSec 8)
    if ($volumes.Count -ne 1 -or [string]::IsNullOrWhiteSpace($volumes[0].DeviceID)) {
      $result.evidence = 'unresolved_volume'
      return $result
    }
    $volume = $volumes[0]
    $copies = @(Get-CimAssociatedInstance -InputObject $volume -Association Win32_ShadowFor -ResultClassName Win32_ShadowCopy -KeyOnly -OperationTimeoutSec 8)
    $result.evidence = 'vss_associations'
    if ($copies.Count -eq 0) {
      # The association can return no rows when the snapshot inventory is inaccessible.
      if ($Inventory.state -eq 'unknown') { $result.evidence = $Inventory.evidence }
      else { $result.source = 'none_reported' }
      return $result
    }
    $result.source = 'present'
    if ($copies.Count -gt 8) {
      $result.evidence = 'copy_scope_limit'
      return $result
    }
    # ShadowOn describes differential data placement, not every copy or backup mechanism.
    $sourceId = $volume.DeviceID.TrimEnd('\')
    $complete = $true
    foreach ($copy in $copies) {
      $targets = @(Get-CimAssociatedInstance -InputObject $copy -Association Win32_ShadowOn -ResultClassName Win32_Volume -KeyOnly -OperationTimeoutSec 8)
      if (-not $targets.Count) { $complete = $false }
      foreach ($target in $targets) {
        if ([string]::IsNullOrWhiteSpace($target.DeviceID)) { $complete = $false }
        elseif ($target.DeviceID.TrimEnd('\') -ine $sourceId) {
          $result.differentialStorage = 'another_volume_id_reported'
          return $result
        }
      }
    }
    if ($complete) { $result.differentialStorage = 'source_volume_reported_for_all' }
    else { $result.evidence = 'differential_location_unreported' }
  } catch { $result.evidence = Get-MetadataFailure $_ }
  return $result
}

$volumeCache = @{}
function Get-LocalPathEvidence([string]$Path) {
  try {
    $full = Assert-OwnedJournalPath $Path
    $mount = [IO.Path]::GetPathRoot($full).TrimEnd('\')
    if ($mount -cnotmatch '^[A-Za-z]:$') { throw 'Unexpected local volume.' }
    if (-not $volumeCache.ContainsKey($mount)) {
      $volumeCache[$mount] = @{
        encryption=(Get-LocalVolumeEvidence $mount)
        shadowCopies=(Get-LocalVolumeShadowEvidence $mount $snapshotInventory)
      }
    }
    $observed = $volumeCache[$mount]
    return @{
      status=$observed.encryption.status; evidence=$observed.encryption.evidence
      onWindowsVolume=($mount -ieq [IO.Path]::GetPathRoot([Environment]::SystemDirectory).TrimEnd('\'))
      shadowCopies=$observed.shadowCopies
    }
  } catch {
    return @{
      status='unknown'; evidence='unresolved_local_path'
      shadowCopies=@{source='unknown'; differentialStorage='unknown'; evidence='unresolved_local_path'}
    }
  }
}

function Get-WindowsPagingEvidence {
  try {
    $files = @(Get-CimInstance -ClassName Win32_PageFileUsage -Property Name -OperationTimeoutSec 8)
    if ($files.Count -eq 0) { return @{state='none_reported'; volumes=@()} }
    return @{state='reported'; volumes=@(foreach ($file in $files) { Get-LocalPathEvidence $file.Name })}
  } catch { return @{state='unknown'; evidence=(Get-MetadataFailure $_); volumes=@()} }
}

function Get-WindowsSystemDumpEvidence {
  try {
    $settings = Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl'
    $kind = switch -Exact ($settings.CrashDumpEnabled) {
      '0' { 'disabled' }
      '1' { 'complete_or_active' }
      '2' { 'kernel' }
      '3' { 'small' }
      '7' { 'automatic' }
      default { 'unknown' }
    }
    $target = switch ($kind) {
      'small' { $settings.MinidumpDir }
      { $_ -in @('complete_or_active','kernel','automatic') } { $settings.DumpFile }
    }
    return @{
      configuredKind=$kind
      target=if ($target) { Get-LocalPathEvidence ([Environment]::ExpandEnvironmentVariables($target)) }
      dedicatedBacking=if ($settings.DedicatedDumpFile) {
        Get-LocalPathEvidence ([Environment]::ExpandEnvironmentVariables($settings.DedicatedDumpFile))
      }
    }
  } catch { return @{configuredKind='unknown'; evidence=(Get-MetadataFailure $_)} }
}

function Get-WindowsSnapshotEvidence {
  try {
    $copies = @(Get-CimInstance -ClassName Win32_ShadowCopy -KeyOnly -OperationTimeoutSec 8)
    if ($copies.Count -gt 0) { return @{state='present'} }
    return @{state='none_reported'}
  } catch { return @{state='unknown'; evidence=(Get-MetadataFailure $_)} }
}

$snapshotInventory = Get-WindowsSnapshotEvidence
$locations = [ordered]@{
  windows = [Environment]::SystemDirectory
  project = (Split-Path -Parent $PSScriptRoot)
  userProfile = [Environment]::GetFolderPath('UserProfile')
}
$volumes = [ordered]@{}
foreach ($name in $locations.Keys) {
  $volumes[$name] = Get-LocalPathEvidence $locations[$name]
}
[ordered]@{
  readOnly=$true; localVolumeEvidence=$volumes; journalActivationEvaluated=$false
  windowsPaging=Get-WindowsPagingEvidence
  windowsSystemDumps=Get-WindowsSystemDumpEvidence
  windowsVolumeSnapshots=$snapshotInventory
  dockerDatabaseBackingVolume='unverified'; walTempAndSwap='unverified'; syncAndSnapshotExclusion='unverified'
} | ConvertTo-Json -Depth 6 -Compress
