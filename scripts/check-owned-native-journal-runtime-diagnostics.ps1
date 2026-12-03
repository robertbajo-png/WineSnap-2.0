$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'The journal runtime diagnostics fixture requires Windows.' }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-wer.ps1')
$powershell = Assert-OwnedJournalPath ([Environment]::ProcessPath)
if ([IO.Path]::GetFileName($powershell) -ine 'pwsh.exe') { throw 'PowerShell Core required.' }

Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;

public static class WineSnapDiagnosticPipe {
    [DllImport("kernel32.dll", EntryPoint = "WaitNamedPipeW", CharSet = CharSet.Unicode,
        ExactSpelling = true, SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool WaitNamedPipe(string name, uint milliseconds);

    public static string Observe(int pid) {
        if (WaitNamedPipe(@"\\.\pipe\dotnet-diagnostic-" + pid, 250)) return "present";
        return Marshal.GetLastPInvokeError() == 2 ? "not_found" : "unknown";
    }
}
'@

function Test-FixtureDiagnostics([string]$Setting, [switch]$RestrictWer) {
  $start = [Diagnostics.ProcessStartInfo]::new($powershell)
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  $start.Environment.Clear()
  foreach ($name in @('APPDATA','LOCALAPPDATA','SystemRoot','TEMP','TMP','USERPROFILE','WINDIR')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $start.Environment[$name] = $value }
  }
  $start.Environment['DOTNET_EnableDiagnostics'] = $Setting
  $start.Environment['POWERSHELL_TELEMETRY_OPTOUT'] = '1'
  $start.Environment['WSJ_WER_LIB'] = Join-Path $PSScriptRoot 'lib/owned-native-journal-wer.ps1'
  $start.Environment['WSJ_LIMIT_WER'] = if ($RestrictWer) { '1' } else { '0' }
  $code = '$ErrorActionPreference="Stop"; if ($env:WSJ_LIMIT_WER -eq "1") { . $env:WSJ_WER_LIB; Enter-NativeJournalWerScope }; [Console]::WriteLine("ready"); $null=[Console]::ReadLine()'
  foreach ($argument in @('-NoProfile','-NonInteractive','-Command',$code)) {
    $start.ArgumentList.Add($argument)
  }
  $child = [Diagnostics.Process]::Start($start)
  try {
    $ready = $child.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(10)).GetAwaiter().GetResult()
    if ($ready -cne 'ready' -or $child.HasExited) { throw 'Diagnostic pipe fixture did not start.' }
    $status = [WineSnapDiagnosticPipe]::Observe($child.Id)
    $wer = Get-NativeJournalWerState $child
    $child.StandardInput.Close()
    if (-not $child.WaitForExit(5000) -or $child.ExitCode -ne 0) { throw 'Diagnostic pipe fixture did not exit cleanly.' }
    return @{Pipe=$status; Wer=$wer}
  } finally {
    if (-not $child.HasExited) { $child.Kill(); $null = $child.WaitForExit(5000) }
    $child.Dispose()
  }
}

$control = Test-FixtureDiagnostics '1'
$restricted = Test-FixtureDiagnostics '0' -RestrictWer
if ($control.Pipe -cne 'present' -or $restricted.Pipe -cne 'not_found') {
  throw 'The supported .NET diagnostic endpoint behavior was not verified.'
}
if ($control.Wer -cnotin @('not_restricted','not_registered') -or $restricted.Wer -cne 'no_heap') {
  throw 'The Windows report heap flag control or readback failed.'
}
@{synthetic=$true; diagnosticPipeControl=$control.Pipe; diagnosticPipeRestricted=$restricted.Pipe
  werControl=$control.Wer; werRestricted=$restricted.Wer; systemCrashCaptureEvaluated=$false} |
  ConvertTo-Json -Compress
