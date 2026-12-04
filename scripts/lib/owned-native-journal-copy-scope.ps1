# Inspect only Cloud Files registration for the exact local destination.
function ConvertFrom-NativeCloudFilesResult([int]$Result) {
  switch ($Result) {
    0 { 'inside_registered_root' }
    0x80070186 { 'outside_registered_root' } # ERROR_CLOUD_FILE_NOT_UNDER_SYNC_ROOT
    default { 'unknown' }
  }
}

function Get-NativeCloudFilesEvidence([string]$Path) {
  try {
    if (-not ('WineSnapNativeJournalCloudFiles' -as [type])) {
      Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class WineSnapNativeJournalCloudFiles {
    [DllImport("CldApi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern int CfGetSyncRootInfoByPath(
        string path, int infoClass, out long rootId, uint bytes, IntPtr returnedLength);

    public static int Query(string path) {
        // Only CF_SYNC_ROOT_INFO_BASIC is requested. Do not retain the root ID.
        return CfGetSyncRootInfoByPath(path, 0, out _, sizeof(long), IntPtr.Zero);
    }
}
'@
    }
    ConvertFrom-NativeCloudFilesResult ([WineSnapNativeJournalCloudFiles]::Query($Path))
  } catch { 'unknown' }
}

function Assert-OwnedJournalInheritingDirectory([string]$Directory) {
  $target = Assert-OwnedJournalPrivate $Directory $true
  $sid = [Security.Principal.SecurityIdentifier]
  $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $acl = Get-Acl -LiteralPath $target
  $rules = @($acl.GetAccessRules($true, $true, $sid))
  $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
  $full = [Security.AccessControl.FileSystemRights]::FullControl
  foreach ($account in @($owner, 'S-1-5-18')) {
    $matches = @($rules | Where-Object {
      $_.IdentityReference.Value -ceq $account -and
      $_.AccessControlType -eq 'Allow' -and -not $_.IsInherited -and
      ($_.FileSystemRights -band $full) -eq $full -and
      $_.InheritanceFlags -eq $inherit -and $_.PropagationFlags -eq 'None'
    })
    if (-not $matches.Count) { throw 'Journal destination does not inherit private file access.' }
  }
  return $target
}

function Assert-OwnedNativeJournalCopyDirectory([string]$Directory) {
  $target = Assert-OwnedJournalInheritingDirectory $Directory
  if ((Get-NativeCloudFilesEvidence $target) -cne 'outside_registered_root') {
    throw 'The journal destination was not verified outside registered Cloud Files roots.'
  }
  return $target
}

function Assert-OwnedNativeJournalStoreScope([string]$Directory) {
  $target = Assert-OwnedNativeJournalCopyDirectory $Directory
  foreach ($name in @('journal-native.sqlite', 'journal-native.sqlite-wal', 'journal-native.sqlite-shm')) {
    $null = Assert-OwnedJournalPrivate (Join-Path $target $name) $false
  }
}

function Assert-OwnedNativeJournalWitnessScope([string]$Directory) {
  $target = Assert-OwnedNativeJournalCopyDirectory $Directory
  foreach ($name in @('journal-witness.sqlite', 'journal-witness.sqlite-wal', 'journal-witness.sqlite-shm')) {
    $file = Join-Path $target $name
    if (Test-Path -LiteralPath $file) { $null = Assert-OwnedJournalPrivate $file $false }
  }
}
