param([switch]$MetadataFunctionsOnly)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')

function Get-MetadataFailure($Failure) {
  # CIM can return either the name or the numeric access-denied status.
  if ($Failure.Exception.StatusCode -in @('AccessDenied', 2) -or
    $Failure.Exception -is [UnauthorizedAccessException]) { return 'access_denied' }
  return 'unavailable'
}

function Get-MetadataTokenScope {
  $identity = $null
  try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { return 'administrator' }
    return 'standard'
  } catch { return 'unknown' }
  finally { if ($identity) { $identity.Dispose() } }
}

function Get-CanonicalVolumeDeviceId([string]$Value) {
  if ($Value -match '^\\\\\?\\Volume\{[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\}\\?$') {
    return $Value.TrimEnd('\') + '\'
  }
}

function Get-CanonicalShadowId([string]$Value) {
  $id = [guid]::Empty
  if ([guid]::TryParse($Value, [ref]$id) -and $id -ne [guid]::Empty) {
    return $id.ToString('D')
  }
}

# Only provider metadata for the identified local volumes. Never read key protectors.
function Get-LocalVolumeEvidence([string]$DeviceId) {
  $status = 'unknown'; $provider = 'unavailable'
  $identity = Get-CanonicalVolumeDeviceId $DeviceId
  if (-not $identity) { return @{status=$status; evidence='unresolved_volume'} }
  $filter = "DeviceID = '$($identity.Replace('\','\\'))'"
  try {
    $volume = @(Get-CimInstance -Namespace 'root/CIMV2/Security/MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -Filter $filter -OperationTimeoutSec 8)
    if ($volume.Count -eq 1 -and (Get-CanonicalVolumeDeviceId $volume[0].DeviceID) -ieq $identity) {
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

function Get-LocalVolumeShadowEvidence($Volume, [string]$SourceId, $Inventory) {
  $result = @{source='unknown'; differentialStorage='unknown'; differentialProtection='unknown'; evidence='unavailable'}
  try {
    $copies = @(Get-CimAssociatedInstance -InputObject $volume -Association Win32_ShadowFor -ResultClassName Win32_ShadowCopy -KeyOnly -OperationTimeoutSec 8)
    if ($copies.Count) { $result.source = 'present' }
    if ($copies.Count -gt 8) {
      $result.evidence = 'copy_scope_limit'
      return $result
    }

    # Cross-check each ID before deriving coverage from its storage association.
    $escaped = $sourceId.Replace('\','\\')
    $filter = "VolumeName = '$escaped' OR VolumeName = '$($escaped.TrimEnd('\'))'"
    $inventoryCopies = @(Get-CimInstance -ClassName Win32_ShadowCopy -Filter $filter -Property ID, VolumeName -OperationTimeoutSec 8)
    if ($inventoryCopies.Count -gt 8) {
      $result.evidence = 'copy_scope_limit'
      return $result
    }
    $listed = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($copy in $inventoryCopies) {
      $id = Get-CanonicalShadowId $copy.ID
      if (-not $id -or (Get-CanonicalVolumeDeviceId $copy.VolumeName) -ine $sourceId -or -not $listed.Add($id)) {
        $result.evidence = 'source_rows_unverified'
        return $result
      }
      $result.source = 'present'
    }
    $associated = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($copy in $copies) {
      $id = Get-CanonicalShadowId $copy.ID
      if (-not $id -or -not $associated.Add($id)) {
        $result.evidence = 'source_rows_unverified'
        return $result
      }
    }
    if (-not $associated.SetEquals($listed)) {
      $result.evidence = 'source_inventory_mismatch'
      return $result
    }
    $result.evidence = 'vss_sources_cross_checked'
    if ($copies.Count -eq 0) {
      if (-not $Inventory) { $Inventory = Get-WindowsSnapshotEvidence }
      if ($Inventory.state -eq 'unknown') { $result.evidence = $Inventory.evidence }
      else { $result.source = 'none_reported'; $result.differentialProtection = 'not_applicable' }
      return $result
    }
    # ShadowOn describes differential data placement, not every copy or backup mechanism.
    $targetIds = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $complete = $true
    foreach ($copy in $copies) {
      $targets = @(Get-CimAssociatedInstance -InputObject $copy -Association Win32_ShadowOn -ResultClassName Win32_Volume -KeyOnly -OperationTimeoutSec 8)
      if ($targets.Count -gt 8) { $result.evidence = 'differential_volume_scope_limit'; return $result }
      if (-not $targets.Count) { $complete = $false }
      foreach ($target in $targets) {
        $targetId = Get-CanonicalVolumeDeviceId $target.DeviceID
        if (-not $targetId) { $complete = $false; continue }
        if ($targetId -ine $sourceId) { $result.differentialStorage = 'another_volume_id_reported' }
        if ($targetIds.Add($targetId) -and $targetIds.Count -gt 8) {
          $result.evidence = 'differential_volume_scope_limit'
          return $result
        }
      }
    }
    if (-not $complete) { $result.evidence = 'differential_location_unreported' }
    elseif ($result.differentialStorage -eq 'unknown') { $result.differentialStorage = 'source_volume_reported_for_all' }

    $protectionComplete = $complete
    foreach ($targetId in $targetIds) {
      $protection = Get-LocalVolumeEvidence -DeviceId $targetId
      if ($protection.status -eq 'not_protected') {
        $result.differentialProtection = 'at_least_one_target_not_protected'
        return $result
      }
      if ($protection.status -ne 'protected') { $protectionComplete = $false }
    }
    if ($protectionComplete -and $targetIds.Count) { $result.differentialProtection = 'all_reported_targets_protected' }
  } catch { $result.evidence = Get-MetadataFailure $_ }
  return $result
}

function Get-UnknownVolumeEvidence([string]$Reason) {
  return @{
    status='unknown'; evidence=$Reason
    shadowCopies=@{source='unknown'; differentialStorage='unknown'; differentialProtection='unknown'; evidence=$Reason}
  }
}

$volumeCache = @{}
function Get-LocalMountEvidence([string]$Mount) {
  try {
    $volumes = @(Get-CimInstance -ClassName Win32_Volume -Filter "DriveLetter = '$Mount'" -Property DeviceID, DriveLetter -OperationTimeoutSec 8)
    $id = if ($volumes.Count -eq 1 -and $volumes[0].DriveLetter -ieq $Mount) {
      Get-CanonicalVolumeDeviceId $volumes[0].DeviceID
    }
    if (-not $id) { return Get-UnknownVolumeEvidence 'unresolved_volume' }
    if (-not $volumeCache.ContainsKey($id)) {
      $encryption = Get-LocalVolumeEvidence -DeviceId $id
      $volumeCache[$id] = @{
        status=$encryption.status; evidence=$encryption.evidence
        shadowCopies=(Get-LocalVolumeShadowEvidence $volumes[0] $id $snapshotInventory)
      }
    }
    return $volumeCache[$id]
  } catch { return Get-UnknownVolumeEvidence (Get-MetadataFailure $_) }
}

function Get-LocalPathEvidence([string]$Path) {
  try {
    $full = Assert-OwnedJournalPath $Path
    $mount = [IO.Path]::GetPathRoot($full).TrimEnd('\')
    if ($mount -cnotmatch '^[A-Za-z]:$') { throw 'Unexpected local volume.' }
    $observed = Get-LocalMountEvidence $mount
    return @{
      status=$observed.status; evidence=$observed.evidence
      onWindowsVolume=($mount -ieq [IO.Path]::GetPathRoot([Environment]::SystemDirectory).TrimEnd('\'))
      shadowCopies=$observed.shadowCopies
    }
  } catch { return Get-UnknownVolumeEvidence 'unresolved_local_path' }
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

if ($MetadataFunctionsOnly) { return }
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
  readOnly=$true; tokenScope=Get-MetadataTokenScope; localVolumeEvidence=$volumes; journalActivationEvaluated=$false
  windowsPaging=Get-WindowsPagingEvidence
  windowsSystemDumps=Get-WindowsSystemDumpEvidence
  windowsVolumeSnapshots=$snapshotInventory
  dockerDatabaseBackingVolume='unverified'; walTempAndSwap='unverified'; syncAndSnapshotExclusion='unverified'
} | ConvertTo-Json -Depth 6 -Compress
