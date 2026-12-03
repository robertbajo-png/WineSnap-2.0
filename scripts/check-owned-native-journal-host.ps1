param([switch]$EvidenceFunctionsOnly, [switch]$LocalDumpScopeOnly)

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
$ownedRoot = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'WineSnapOwned'
$nativeRoot = Join-Path $ownedRoot 'private-journal-native'
$destinations = [ordered]@{
  store = Get-NativeJournalDirectoryEvidence (Join-Path $nativeRoot 'store') -ExpectPrivateAcl
  storeKey = Get-NativeJournalDirectoryEvidence (Join-Path $nativeRoot 'key') -ExpectPrivateAcl
  archiveVault = Get-NativeJournalDirectoryEvidence (Join-Path $nativeRoot 'vault') -ExpectPrivateAcl
  export = Get-NativeJournalDirectoryEvidence (Join-Path $ownedRoot 'private-journal-exports') -ExpectPrivateAcl
  currentUserTemp = Get-NativeJournalDirectoryEvidence ([IO.Path]::GetTempPath())
  currentUserWerDefault = Get-NativeJournalDirectoryEvidence (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CrashDumps')
}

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
