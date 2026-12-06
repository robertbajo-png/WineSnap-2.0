# This boundary is only for generated DEV-11 fixtures in this checkout.
. (Join-Path $PSScriptRoot 'owned-native-journal-webview-boot.ps1')

function Get-WebViewFixtureOutput {
  return (Assert-OwnedJournalPath (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'dist'))
}

function Get-WebViewFixturePath([string]$Id) {
  if ($Id -cnotmatch '^[a-f0-9]{12}$') { throw 'A disposable WebView2 fixture ID is required.' }
  return (Join-Path (Get-WebViewFixtureOutput) ('dev11-webview-' + $Id))
}

function Enter-WebViewFixtureOperation([string]$Id) {
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $path = if ($Id) { Get-WebViewFixturePath $Id } else { Get-WebViewFixtureOutput }
  $key = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($script:JournalUtf8.GetBytes("$sid|" + $path.ToUpperInvariant())))
  $mutex = [Threading.Mutex]::new($false, ('Global\WineSnap-DEV11-WebView-' + $key))
  $held = $false
  try {
    try { $held = $mutex.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $held = $true }
    if ($held) { return $mutex }
  } finally { if (-not $held) { $mutex.Dispose() } }
}

function Initialize-WebViewDirectoryApi {
  if (-not ('WineSnapWebViewDirectory' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public sealed class WineSnapWebViewDirectory : IDisposable {
    [StructLayout(LayoutKind.Sequential)]
    private struct FileIdInfo { public ulong Volume, Low, High; }

    [StructLayout(LayoutKind.Sequential)]
    private struct AttributeTagInfo { public uint Attributes, ReparseTag; }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern SafeFileHandle CreateFileW(string path, uint access, uint share,
        IntPtr security, uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle file, int infoClass,
        out FileIdInfo info, uint size);

    [DllImport("kernel32.dll", ExactSpelling = true, SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle file, int infoClass,
        out AttributeTagInfo info, uint size);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    public static extern ulong GetTickCount64();

    private readonly SafeFileHandle handle;
    public string Identity { get; }
    private WineSnapWebViewDirectory(SafeFileHandle handle, string identity) {
        this.handle = handle;
        Identity = identity;
    }

    public static WineSnapWebViewDirectory Open(string path) {
        const uint readAttributes = 0x80, shareReadWrite = 3, openExisting = 3;
        const uint backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
        const uint directory = 0x10, reparsePoint = 0x400;
        const int fileAttributeTagInfo = 9, fileIdInfo = 18;
        // No delete sharing: keep the exact directory from being renamed while verifying it.
        var handle = CreateFileW(path, readAttributes, shareReadWrite, IntPtr.Zero,
            openExisting, backupSemantics | openReparsePoint, IntPtr.Zero);
        try {
            if (handle.IsInvalid ||
                !GetFileInformationByHandleEx(handle, fileAttributeTagInfo, out AttributeTagInfo tag, 8) ||
                !GetFileInformationByHandleEx(handle, fileIdInfo, out FileIdInfo id, 24))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            if ((tag.Attributes & (directory | reparsePoint)) != directory)
                throw new InvalidOperationException("The selected fixture directory is redirected or invalid.");
            return new WineSnapWebViewDirectory(handle, $"{id.Volume:x16}:{id.Low:x16}{id.High:x16}");
        } catch { handle.Dispose(); throw; }
    }

    public void Dispose() => handle.Dispose();
}
'@
  }
}

function Open-WebViewFixtureDirectory([string]$Id) {
  $directory = Assert-OwnedJournalPrivate (Get-WebViewFixturePath $Id) $true
  Initialize-WebViewDirectoryApi
  return [WineSnapWebViewDirectory]::Open($directory)
}

function Get-WebViewReceiptEntropy([string]$Root, $Lease) {
  return ,$script:JournalUtf8.GetBytes('WineSnap:DEV11:WebView:retirement:v1:' + $Root.ToUpperInvariant() + '|' + $Lease.Identity)
}

function Write-WebViewRetirementReceipt([string]$Id, $Lease, [ValidateSet('normal_exit','launcher_exit','not_started')][string]$Reason) {
  $root = Get-WebViewFixturePath $Id
  $text = $Reason
  if ($Reason -cne 'not_started') {
    $writer = [Diagnostics.Process]::GetCurrentProcess()
    try { $text = "worker-v1:${Reason}:$($writer.Id):$($writer.StartTime.ToUniversalTime().Ticks)" }
    finally { $writer.Dispose() }
  }
  $bytes = [Security.Cryptography.ProtectedData]::Protect(
    $script:JournalUtf8.GetBytes($text), (Get-WebViewReceiptEntropy $root $Lease), 'CurrentUser')
  Write-OwnedJournalCipher (Join-Path $root 'retired.dpapi') $bytes
}

function Read-WebViewRetirementReceipt([string]$Id, $Lease) {
  $root = Get-WebViewFixturePath $Id
  $bytes = Read-OwnedJournalFile (Join-Path $root 'retired.dpapi') 4096
  $plain = [Security.Cryptography.ProtectedData]::Unprotect($bytes, (Get-WebViewReceiptEntropy $root $Lease), 'CurrentUser')
  $text = $script:JournalUtf8.GetString($plain)
  # Older normal receipts were sealed by the launcher after the worker had exited.
  if ($text -cin @('normal_exit','not_started')) { return @{Reason=$text} }
  if ($text -cnotmatch '^worker-v1:(normal_exit|launcher_exit):([1-9][0-9]{0,9}):([1-9][0-9]{0,18})$') {
    throw 'Unrecognized retirement receipt.'
  }
  return @{Reason=$Matches[1]; WriterId=[int]$Matches[2]; WriterStarted=[long]$Matches[3]}
}

function Test-WebViewReceiptWriterExited($Proof) {
  if (-not $Proof.WriterId) { return $true }
  try { $writer = [Diagnostics.Process]::GetProcessById($Proof.WriterId) }
  catch [ArgumentException] { return $true }
  try {
    $null = $writer.SafeHandle
    return ($writer.HasExited -or $writer.StartTime.ToUniversalTime().Ticks -ne $Proof.WriterStarted)
  } finally { $writer.Dispose() }
}

function Assert-WebViewFixtureEntry([IO.FileSystemInfo]$Item, [string]$Root) {
  if (-not $Item.FullName.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase) -or
    ($Item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Redirected or out-of-scope fixture item.' }
}

function Remove-WebViewRetiredFixture([string]$Id) {
  # The caller holds the same operation lock used by the launcher.
  $workerGate = Enter-WebViewFixtureOperation $Id
  if (-not $workerGate) { return 'busy' }
  try { Remove-VerifiedWebViewFixture $Id }
  finally { $workerGate.ReleaseMutex(); $workerGate.Dispose() }
}

function Remove-VerifiedWebViewFixture([string]$Id) {
  $root = Get-WebViewFixturePath $Id
  if (-not (Test-Path -LiteralPath $root)) { return 'absent' }
  $receipt = Join-Path $root 'retired.dpapi'
  $lease = $null
  try {
    try {
      $lease = Open-WebViewFixtureDirectory $Id
      if (Test-WebViewFixtureEntryExists $receipt) {
        $proof = Read-WebViewRetirementReceipt $Id $lease
        if (-not (Test-WebViewReceiptWriterExited $proof)) { return 'busy' }
      } else {
        $savedBoot = Read-WebViewLaunchRecord $Id $lease
        if (-not $savedBoot -or -not (Test-WebViewLaterBoot $savedBoot (Get-WebViewBootEvidence))) { return 'held' }
        # Retain whichever proof authorized removal until the rest of the tree is gone.
        $receipt = Join-Path $root 'launched.dpapi'
      }
    } catch { return 'held' }

    # Validate the entire tree before removing any item, and keep the receipt until last.
    $items = [Collections.Generic.List[IO.FileSystemInfo]]::new()
    $todo = [Collections.Generic.Stack[string]]::new()
    $todo.Push($root)
    while ($todo.Count) {
      foreach ($item in Get-ChildItem -LiteralPath (Assert-OwnedJournalPath ($todo.Pop())) -Force) {
        Assert-WebViewFixtureEntry $item $root
        if ($item.FullName -ieq $receipt) { continue }
        if ($items.Count -ge 8192) { throw 'Unbounded fixture tree.' }
        if ($item.PSIsContainer) { $todo.Push($item.FullName) }
        $items.Add($item)
      }
    }
    for ($i = $items.Count - 1; $i -ge 0; $i--) {
      $item = Get-Item -LiteralPath (Assert-OwnedJournalPath $items[$i].FullName) -Force
      Assert-WebViewFixtureEntry $item $root
      if ($item.PSIsContainer) { [IO.Directory]::Delete($item.FullName, $false) }
      else { [IO.File]::Delete($item.FullName) }
    }
    $remaining = @(Get-ChildItem -LiteralPath $root -Force | Select-Object -First 2)
    if ($remaining.Count -ne 1 -or $remaining[0].FullName -ine $receipt) {
      throw 'The verified fixture changed during retirement.'
    }
    [IO.File]::Delete((Assert-OwnedJournalPrivate $receipt $false))
  } catch { return 'cleanup_pending' }
  finally { if ($lease) { $lease.Dispose() } }

  try { [IO.Directory]::Delete((Assert-OwnedJournalPath $root), $false); return 'removed' }
  catch { return 'cleanup_pending' }
}
