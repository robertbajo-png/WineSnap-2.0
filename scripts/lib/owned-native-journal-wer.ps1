# Read-only LocalDumps metadata. Change WER flags only in a dedicated journal process.
function Initialize-NativeJournalWer {
  if (-not $IsWindows) { throw 'Windows error reporting API unavailable.' }
  if ('WineSnapNativeJournalWer' -as [type]) { return }
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public static class WineSnapNativeJournalWer {
    private const uint NoHeap = 1, Queue = 2, QueueUpload = 8;
    private const uint UnexpectedReportQueue = Queue | QueueUpload;
    private const int NotRegistered = unchecked((int)0x80070490);
    private const int FileNotFound = 2;
    private const uint KeyQueryValue = 1, View64 = 0x0100, View32 = 0x0200;
    private const string LocalDumps = @"SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps";
    private static readonly IntPtr LocalMachine = new IntPtr(unchecked((int)0x80000002));

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern int WerGetFlags(IntPtr process, out uint flags);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern int WerGetFlags(SafeProcessHandle process, out uint flags);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern int WerSetFlags(uint flags);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern int RegOpenKeyExW(IntPtr key, string subkey, uint options,
        uint rights, out SafeRegistryHandle result);

    [DllImport("advapi32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern int RegQueryInfoKeyW(SafeRegistryHandle key, IntPtr keyClass,
        IntPtr keyClassLength, IntPtr reserved, IntPtr subkeys, IntPtr maxSubkeyLength,
        IntPtr maxClassLength, out uint values, IntPtr maxValueNameLength, IntPtr maxValueLength,
        IntPtr securityDescriptor, IntPtr lastWriteTime);

    public static string ClassifyLocalDumpKey(int openStatus, int queryStatus, uint valueCount) {
        if (openStatus == FileNotFound) return "absent";
        if (openStatus != 0 || queryStatus != 0) return "unknown";
        return valueCount == 0 ? "readable_empty" : "values_present";
    }

    public static string InspectLocalDumpKey(bool view64, string image) {
        var path = String.IsNullOrEmpty(image) ? LocalDumps : LocalDumps + "\\" + image;
        var opened = RegOpenKeyExW(LocalMachine, path, 0,
            KeyQueryValue | (view64 ? View64 : View32), out var key);
        using (key) {
            if (opened != 0) return ClassifyLocalDumpKey(opened, 0, 0);
            if (key == null || key.IsInvalid) return "unknown";
            var zero = IntPtr.Zero;
            var queried = RegQueryInfoKeyW(key, zero, zero, zero, zero, zero, zero,
                out uint values, zero, zero, zero, zero);
            return ClassifyLocalDumpKey(opened, queried, values);
        }
    }

    private static bool Restricted(uint flags) =>
        (flags & (NoHeap | UnexpectedReportQueue)) == NoHeap;

    public static bool RestrictCurrent() {
        var current = GetCurrentProcess();
        var initial = WerGetFlags(current, out uint before);
        if (initial == NotRegistered) before = 0;
        return (initial == 0 || initial == NotRegistered) &&
            (before & UnexpectedReportQueue) == 0 &&
            WerSetFlags(before | NoHeap) == 0 &&
            WerGetFlags(current, out uint after) == 0 && Restricted(after);
    }

    public static string Observe(SafeProcessHandle process) {
        var result = WerGetFlags(process, out uint flags);
        if (result == NotRegistered) return "not_registered";
        if (result != 0) return "unknown";
        return Restricted(flags) ? "no_heap" : "not_restricted";
    }
}
'@
}

function Get-NativeJournalLocalDumpView([bool]$Use64BitView, [string[]]$Images) {
  $evidence = [ordered]@{machine='unknown'; perImage=[ordered]@{}}
  foreach ($name in $Images) { $evidence.perImage[$name] = 'unknown' }
  try {
    Initialize-NativeJournalWer
    $evidence.machine = [WineSnapNativeJournalWer]::InspectLocalDumpKey($Use64BitView, '')
    foreach ($name in $Images) {
      $evidence.perImage[$name] = [WineSnapNativeJournalWer]::InspectLocalDumpKey($Use64BitView, $name)
    }
  } catch {
    # Keep errors and any actual registry values out of the report.
  }
  return $evidence
}

function Test-NativeJournalLocalDumpView($Evidence, [string[]]$Images) {
  if ($Evidence.machine -cnotin @('absent','readable_empty') -or
    $Evidence.perImage -isnot [Collections.IDictionary]) { return $false }
  foreach ($name in $Images) {
    if ($Evidence.perImage[$name] -cne 'absent') { return $false }
  }
  return $true
}

function Get-NativeJournalLocalDumpScope(
  [ValidateSet('pwsh.exe','node.exe','msedgewebview2.exe')][string[]]$Images = @('pwsh.exe','node.exe','msedgewebview2.exe')
) {
  $registry32 = Get-NativeJournalLocalDumpView $false $Images
  $registry64 = if ([Environment]::Is64BitOperatingSystem) { Get-NativeJournalLocalDumpView $true $Images }
  $accepted = (Test-NativeJournalLocalDumpView $registry32 $Images) -and (
    -not [Environment]::Is64BitOperatingSystem -or (Test-NativeJournalLocalDumpView $registry64 $Images))
  return [ordered]@{
    registry32=$registry32; registry64=$registry64; noObservedOverrides=$accepted
  }
}

function Enter-NativeJournalWerScope(
  [ValidateSet('node.exe','msedgewebview2.exe')][string[]]$ChildImages = @()
) {
  if (-not (Get-NativeJournalLocalDumpScope (@('pwsh.exe') + $ChildImages)).noObservedOverrides) {
    throw 'The journal process LocalDumps settings are configured or unverified.'
  }
  Initialize-NativeJournalWer
  if (-not [WineSnapNativeJournalWer]::RestrictCurrent()) {
    throw 'The journal process WER heap policy could not be verified.'
  }
}

function Get-NativeJournalWerState([Diagnostics.Process]$Process) {
  try {
    Initialize-NativeJournalWer
    if ($Process.HasExited) { return 'unknown' }
    return [WineSnapNativeJournalWer]::Observe($Process.SafeHandle)
  } catch { return 'unknown' }
}

function Assert-NativeJournalWerScope {
  $current = [Diagnostics.Process]::GetCurrentProcess()
  try {
    if ((Get-NativeJournalWerState $current) -cne 'no_heap' -or
      -not (Get-NativeJournalLocalDumpScope @('pwsh.exe')).noObservedOverrides) {
      throw 'The journal process diagnostic scope could not be verified.'
    }
  } finally { $current.Dispose() }
}
