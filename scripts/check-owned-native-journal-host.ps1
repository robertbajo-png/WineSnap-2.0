param([switch]$EvidenceFunctionsOnly)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'The journal host check requires Windows.' }
. (Join-Path $PSScriptRoot 'check-owned-private-journal-host.ps1') -MetadataFunctionsOnly

function Initialize-NativeJournalMetadataApi {
  if ('WineSnap.NativeJournalMetadata' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace WineSnap {
    public static class NativeJournalMetadata {
        [DllImport("CldApi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        private static extern int CfGetSyncRootInfoByPath(
            string path, int infoClass, out long rootId, uint bytes, IntPtr returnedLength);

        public static int QueryCloudFiles(string path) {
            // CF_SYNC_ROOT_INFO_BASIC holds one LARGE_INTEGER. Do not retain it.
            return CfGetSyncRootInfoByPath(path, 0, out _, sizeof(long), IntPtr.Zero);
        }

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

function ConvertFrom-NativeCloudFilesResult([int]$Result) {
  switch ($Result) {
    0 { 'inside_registered_root' }
    0x80070186 { 'outside_registered_root' } # ERROR_CLOUD_FILE_NOT_UNDER_SYNC_ROOT
    default { 'unknown' }
  }
}

function Get-NativeCloudFilesEvidence([string]$Path) {
  try {
    Initialize-NativeJournalMetadataApi
    ConvertFrom-NativeCloudFilesResult ([WineSnap.NativeJournalMetadata]::QueryCloudFiles($Path))
  } catch { 'unknown' }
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
        $acl = & (Join-Path $PSScriptRoot 'check-owned-private-journal-export-directory.ps1') -Directory $observed
        $result.privateAcl = if ($acl -ceq 'private_journal_export_path_verified') {
          'private_inheritable_acl_observed'
        } else { 'private_acl_unverified' }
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

function Get-NativeWerDumpKeyEvidence($Key) {
  if (-not $Key) { return @{configuration='key_absent'; folderOverride=$false} }
  $names = $Key.GetValueNames()
  $configured = @('DumpFolder', 'DumpCount', 'DumpType', 'CustomDumpFlags') | Where-Object { $_ -in $names }
  return @{
    configuration = if ($configured) { 'settings_present' } else { 'key_present_no_recognized_values' }
    folderOverride = ('DumpFolder' -in $names)
  }
}

function Get-NativeWerLocalDumps([Microsoft.Win32.RegistryView]$View) {
  $base = $null; $root = $null
  try {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey('LocalMachine', $View)
    $root = $base.OpenSubKey('SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps', $false)
    $global = Get-NativeWerDumpKeyEvidence $root
    $perImage = [ordered]@{}
    if ($root) {
      $images = [ordered]@{node='node.exe'; powershell='pwsh.exe'; edge='msedge.exe'; chrome='chrome.exe'; webView2='msedgewebview2.exe'}
      foreach ($name in $images.Keys) {
        $entry = $root.OpenSubKey($images[$name], $false)
        try { $perImage[$name] = Get-NativeWerDumpKeyEvidence $entry }
        finally { if ($entry) { $entry.Dispose() } }
      }
    }
    return @{inventory='observed'; machine=$global; perImage=$perImage}
  } catch { return @{inventory=(Get-MetadataFailure $_)} }
  finally {
    if ($root) { $root.Dispose() }
    if ($base) { $base.Dispose() }
  }
}

if ($EvidenceFunctionsOnly) { return }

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
  protocol = 'winesnap-native-journal-host-preflight-v1'
  readOnly = $true
  tokenScope = Get-MetadataTokenScope
  candidateDirectories = $destinations
  windowsPaging = Get-WindowsPagingEvidence
  windowsSystemDumps = Get-WindowsSystemDumpEvidence
  windowsVolumeSnapshots = $snapshotInventory
  windowsLocalDumps = [ordered]@{
    registry64 = if ([Environment]::Is64BitOperatingSystem) { Get-NativeWerLocalDumps 'Registry64' } else { @{inventory='not_applicable'} }
    registry32 = Get-NativeWerLocalDumps 'Registry32'
  }
  currentUserFileHistory = Get-NativeFileHistoryEvidence
  effectiveCrashCapture = 'not_verified'
  independentBackupAndSyncCoverage = 'not_verified'
  journalActivationEvaluated = $false
} | ConvertTo-Json -Depth 8 -Compress
