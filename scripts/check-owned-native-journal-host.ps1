param(
  [switch]$EvidenceFunctionsOnly,
  [switch]$LocalDumpScopeOnly,
  [switch]$RecoveryPlacementOnly,
  [string]$WitnessRoot
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'The journal host check requires Windows.' }
. (Join-Path $PSScriptRoot 'check-owned-private-journal-host.ps1') -MetadataFunctionsOnly
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-copy-scope.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-wer.ps1')

function Initialize-NativeJournalMetadataApi {
  if ('WineSnap.NativeJournalMetadata' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace WineSnap {
    public static class NativeJournalMetadata {
        [ComImport, Guid("6A5FEA5B-BF8F-4EE5-B8C3-44D8A0D7331C")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFhConfigMgr {
            [PreserveSig] int LoadConfiguration();
        }

        public static int LoadFileHistoryConfiguration() {
            var clsid = new Guid("ED43BB3C-09E9-498a-9DF6-2177244C6DB4");
            var instance = Activator.CreateInstance(Type.GetTypeFromCLSID(clsid, true));
            try { return ((IFhConfigMgr)instance).LoadConfiguration(); }
            finally { Marshal.ReleaseComObject(instance); }
        }
    }
}
'@
}

function ConvertFrom-NativeFileHistoryResult([int]$Result) {
  switch ($Result) {
    0 { 'configuration_loaded_scope_unverified' }
    0x80040301 { 'configuration_file_not_found' } # FHCFG_E_CONFIG_FILE_NOT_FOUND
    default { 'unknown' }
  }
}

function Get-NativeFileHistoryEvidence {
  try {
    Initialize-NativeJournalMetadataApi
    ConvertFrom-NativeFileHistoryResult ([WineSnap.NativeJournalMetadata]::LoadFileHistoryConfiguration())
  } catch { 'unknown' }
}

function Get-NativeJournalDirectoryEvidence([string]$Path, [switch]$ExpectPrivateAcl) {
  $result = [ordered]@{
    observedScope = 'unresolved'
    privateAcl = if ($ExpectPrivateAcl) { 'unknown' } else { 'not_checked' }
    cloudFiles = 'unknown'
    volume = Get-UnknownVolumeEvidence 'unresolved_local_path'
  }
  try {
    $target = [IO.Path]::TrimEndingDirectorySeparator((Assert-OwnedJournalPath $Path))
    $observed = [IO.Path]::GetPathRoot($target)
    # Never treat a missing directory as a checked destination, or a link as local.
    $segments = $target.Substring($observed.Length).Split('\', [StringSplitOptions]::RemoveEmptyEntries)
    foreach ($segment in $segments) {
      $next = Join-Path $observed $segment
      try { $item = Get-Item -LiteralPath $next -Force -ErrorAction Stop }
      catch [System.Management.Automation.ItemNotFoundException] { break }
      if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        return $result
      }
      $observed = $next
    }

    if ($observed -ieq $target) {
      $result.observedScope = 'exact_directory'
      if ($ExpectPrivateAcl) {
        try {
          $null = Assert-OwnedJournalInheritingDirectory $observed
          $result.privateAcl = 'private_inheritable_acl_observed'
        } catch { $result.privateAcl = 'private_acl_unverified' }
      }
    } else {
      $result.observedScope = 'existing_ancestor_only'
      if ($ExpectPrivateAcl) { $result.privateAcl = 'not_provisioned' }
    }
    $result.cloudFiles = Get-NativeCloudFilesEvidence $observed
    $result.volume = Get-LocalPathEvidence $observed
  } catch {
    # Errors can contain real paths. Return only the evidence collected so far.
  }
  return $result
}

function Get-NativeJournalCandidatePaths {
  $ownedRoot = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'WineSnapOwned'
  $nativeRoot = Join-Path $ownedRoot 'private-journal-native'
  return [ordered]@{
    store = Join-Path $nativeRoot 'store'
    storeKey = Join-Path $nativeRoot 'key'
    archiveVault = Join-Path $nativeRoot 'vault'
    export = Join-Path $ownedRoot 'private-journal-exports'
  }
}

function Get-NativeLetteredFixedVolumeMap {
  try {
    $rows = @(Get-CimInstance -ClassName Win32_Volume -Filter 'DriveType = 3 AND DriveLetter IS NOT NULL' `
      -Property DriveType, DriveLetter, DeviceID -OperationTimeoutSec 8)
    if ($rows.Count -lt 1 -or $rows.Count -gt 26) { return }
    $volumes = @{}
    $ids = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($row in $rows) {
      $drive = [string]$row.DriveLetter
      $id = Get-CanonicalVolumeDeviceId $row.DeviceID
      if ($row.DriveType -ne 3 -or $drive -notmatch '^[a-z]:$' -or -not $id -or
        $volumes.ContainsKey($drive) -or -not $ids.Add($id)) { return }
      $volumes[$drive] = $id
    }
    $systemDrive = [IO.Path]::GetPathRoot([Environment]::SystemDirectory).TrimEnd('\')
    if ($volumes.ContainsKey($systemDrive)) { return $volumes }
  } catch {
    # Provider failure is unknown, not an empty inventory.
  }
}

function Get-NativePlacementVolumeId([string]$Path, $Evidence, [hashtable]$Volumes) {
  if ($Volumes -and $Evidence.observedScope -in @('exact_directory','existing_ancestor_only')) {
    return $Volumes[[IO.Path]::GetPathRoot($Path).TrimEnd('\')]
  }
}

function Compare-NativeRecoveryVolumes([string]$Candidate, [string[]]$Planned) {
  if (-not $Candidate -or -not $Planned.Count -or '' -in $Planned) { return 'unverified' }
  if ($Candidate -in $Planned) { return 'shares_planned_volume' }
  return 'different_from_planned_volumes'
}

function Get-NativeJournalRecoveryPlacement([string]$CandidateWitnessRoot) {
  $volumes = Get-NativeLetteredFixedVolumeMap
  $candidatePaths = Get-NativeJournalCandidatePaths
  $systemDrive = [IO.Path]::GetPathRoot([Environment]::SystemDirectory).TrimEnd('\')
  $plannedVolumes = @()
  $planMapped = [bool]$volumes
  if ($volumes) { $plannedVolumes += $volumes[$systemDrive] }
  $planned = [ordered]@{}
  foreach ($name in $candidatePaths.Keys) {
    $path = $candidatePaths[$name]
    $evidence = Get-NativeJournalDirectoryEvidence $path -ExpectPrivateAcl
    $planned[$name] = $evidence
    $id = Get-NativePlacementVolumeId $path $evidence $volumes
    if ($id) { $plannedVolumes += $id } else { $planMapped = $false }
  }

  $witness = [ordered]@{ selection='not_selected'; volumeRelation='not_assessed' }
  if ($CandidateWitnessRoot) {
    try {
      $root = [IO.Path]::TrimEndingDirectorySeparator((Assert-OwnedJournalPath $CandidateWitnessRoot))
      if ($root -ieq [IO.Path]::GetPathRoot($root)) { throw 'Select a witness directory, not a drive root.' }
      foreach ($path in $candidatePaths.Values) {
        if ($path -ieq $root -or $path.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) -or
          $root.StartsWith($path + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Witness overlaps planned data.' }
      }
      $witness = [ordered]@{ selection='candidate_examined'; volumeRelation='unverified'; directories=[ordered]@{} }
      $exactVolumeIds = @(foreach ($name in @('root','control','key')) {
        $path = if ($name -eq 'root') { $root } else { Join-Path $root $name }
        $evidence = Get-NativeJournalDirectoryEvidence $path -ExpectPrivateAcl
        $witness.directories[$name] = $evidence
        if ($evidence.observedScope -eq 'exact_directory') {
          Get-NativePlacementVolumeId $path $evidence $volumes
        }
      })
      if ($planMapped -and $exactVolumeIds.Count -eq 3 -and @($exactVolumeIds | Select-Object -Unique).Count -eq 1) {
        $witness.volumeRelation = Compare-NativeRecoveryVolumes $exactVolumeIds[0] $plannedVolumes
      }
    } catch { $witness = [ordered]@{ selection='refused_scope'; volumeRelation='not_assessed' } }
  }

  return [ordered]@{
    protocol='winesnap-native-journal-recovery-placement-v1'
    readOnly=$true
    fixedVolumesWithLetters=[ordered]@{
      inventory=if ($volumes) { 'observed' } else { 'unverified' }
      count=if ($volumes) { $volumes.Count }
      outsideWindowsAndPlannedData=if ($planMapped) { @($volumes.Values | Where-Object { $_ -notin $plannedVolumes }).Count }
    }
    plannedDirectories=$planned
    witness=$witness
    independentBackupAndSyncCoverage='not_verified'
    journalActivationEvaluated=$false
  }
}

$modeCount = @($EvidenceFunctionsOnly,$LocalDumpScopeOnly,$RecoveryPlacementOnly).Where({ $_ }).Count
if ($modeCount -gt 1 -or ($PSBoundParameters.ContainsKey('WitnessRoot') -and
  (-not $RecoveryPlacementOnly -or [string]::IsNullOrWhiteSpace($WitnessRoot)))) {
  throw 'Witness placement requires the separate read-only recovery placement mode.'
}
if ($EvidenceFunctionsOnly) { return }

if ($LocalDumpScopeOnly) {
  [ordered]@{
    protocol='winesnap-native-journal-local-dump-scope-v1'
    readOnly=$true
    windowsLocalDumps=Get-NativeJournalLocalDumpScope
    effectiveCrashCapture='not_verified'
  } | ConvertTo-Json -Depth 6 -Compress
  return
}

$snapshotInventory = Get-WindowsSnapshotEvidence
if ($RecoveryPlacementOnly) {
  Get-NativeJournalRecoveryPlacement $WitnessRoot | ConvertTo-Json -Depth 8 -Compress
  return
}
$destinations = [ordered]@{}
$candidatePaths = Get-NativeJournalCandidatePaths
foreach ($name in $candidatePaths.Keys) {
  $destinations[$name] = Get-NativeJournalDirectoryEvidence $candidatePaths[$name] -ExpectPrivateAcl
}
$destinations.currentUserTemp = Get-NativeJournalDirectoryEvidence ([IO.Path]::GetTempPath())
$destinations.currentUserWerDefault = Get-NativeJournalDirectoryEvidence (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CrashDumps')

[ordered]@{
  protocol = 'winesnap-native-journal-host-preflight-v2'
  readOnly = $true
  tokenScope = Get-MetadataTokenScope
  candidateDirectories = $destinations
  windowsPaging = Get-WindowsPagingEvidence
  windowsSystemDumps = Get-WindowsSystemDumpEvidence
  windowsVolumeSnapshots = $snapshotInventory
  windowsLocalDumps = Get-NativeJournalLocalDumpScope
  currentUserFileHistory = Get-NativeFileHistoryEvidence
  effectiveCrashCapture = 'not_verified'
  independentBackupAndSyncCoverage = 'not_verified'
  journalActivationEvaluated = $false
} | ConvertTo-Json -Depth 8 -Compress
