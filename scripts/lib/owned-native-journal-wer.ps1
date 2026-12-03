# Apply only inside a dedicated, disposable journal process.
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

function Enter-NativeJournalWerScope {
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
