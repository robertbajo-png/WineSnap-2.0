param([switch]$LaunchExitProbe)

$ErrorActionPreference = 'Stop'
$report = [ordered]@{ synthetic=$true; realUseQualified=$false; completed=$false; phase='scope' }
$launch = $null; $ui = $null; $formsLauncher = $null; $formsSelf = $null
$script:formsRequestSequence = 0

function Write-FormsFrame([System.Collections.IDictionary]$Frame) {
  [Console]::WriteLine((ConvertTo-Json -InputObject $Frame -Depth 8 -Compress))
  [Console]::Out.Flush()
}

function Invoke-FormsRequest([ValidateSet('journal','export','account-erasure')][string]$Path, [hashtable]$Body) {
  $seq = ++$script:formsRequestSequence
  Write-FormsFrame @{ kind='request'; seq=$seq; path=$Path; body=$Body }
  $line = [Console]::ReadLine()
  if (-not (Test-FormsPrivateSession)) { return }
  if (-not $line -or $line.Length -gt (256KB + 2048)) { throw 'Unavailable journal pipe response.' }
  $reply = ConvertFrom-Json -InputObject $line -AsHashtable -Depth 12 -DateKind String
  if ($reply.Count -ne 4 -or -not $reply.ContainsKey('body') -or $reply.kind -cne 'reply' -or
    $reply.seq -ne $seq -or $reply.status -notin @(200,202,204,400,401,403,404,409,429,503)) {
    throw 'Unexpected journal pipe response.'
  }
  return @{ status=$reply.status; body=$reply.body }
}

function Assert-FormsCheck([bool]$Condition) {
  if (-not $Condition) { throw 'Synthetic Windows Forms assertion failed.' }
}

function Open-FormsLauncher {
  $metadata = Get-CimInstance Win32_Process -Filter "ProcessId = $PID" -Property ParentProcessId -OperationTimeoutSec 5
  Assert-FormsCheck ($null -ne $metadata -and $metadata.ParentProcessId -gt 0)
  $parent = [Diagnostics.Process]::GetProcessById($metadata.ParentProcessId)
  $self = [Diagnostics.Process]::GetCurrentProcess()
  try {
    $null = $parent.SafeHandle
    Assert-FormsCheck (-not $parent.HasExited -and $parent.StartTime -lt $self.StartTime)
    return $parent
  } catch {
    $parent.Dispose()
    throw
  } finally { $self.Dispose() }
}

function Test-FormsProcessDiagnostics {
  try {
    # This marker can only refuse access in the two disposable diagnostic journeys.
    if ($launch.step -cin @('diagnostics_idle','diagnostics_reply') -and [IO.File]::Exists($formsDiagnosticMarker)) {
      return $false
    }
    return ($formsSelf -and (Get-NativeJournalWerState $formsSelf) -ceq 'no_heap' -and
      (Get-NativeJournalLocalDumpScope @('pwsh.exe')).noObservedOverrides)
  } catch { return $false }
}

function Confirm-FormsProcess {
  Assert-FormsCheck ([WineSnapFormsFixtureWindow]::HasDetachedPipes() -and (Test-FormsProcessDiagnostics))
  $children = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $PID" -Property ExecutablePath -OperationTimeoutSec 5)
  if ($children.Count) {
    # Windows may retain the system console helper even after the worker detaches.
    $consoleHost = Join-Path ([Environment]::GetFolderPath('System')) 'conhost.exe'
    Assert-FormsCheck ($children.Count -eq 1 -and $children[0].ExecutablePath -ieq $consoleHost)
    $signature = Get-AuthenticodeSignature -LiteralPath $consoleHost
    Assert-FormsCheck ($signature.Status -eq 'Valid' -and $signature.SignerCertificate.Subject -match '(^|, )CN=Microsoft Windows(,|$)')
    $report.detachedSystemConsoleHelperObserved = $true
  }
}

try {
  if (-not $IsWindows -or [Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA' -or
    -not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected -or
    $env:DOTNET_EnableDiagnostics -cne '0' -or $env:POWERSHELL_TELEMETRY_OPTOUT -cne '1') {
    throw 'Only the disposable Windows Forms fixture is supported.'
  }
  . (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-wer.ps1')
  $temp = Assert-OwnedJournalPrivate $env:TEMP $true
  $out = Assert-OwnedJournalPath (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist')
  Assert-FormsCheck ($temp -ieq $env:TMP -and [IO.Path]::GetDirectoryName($temp) -ieq $out -and
    [IO.Path]::GetFileName($temp) -cmatch '^dev11-forms-[a-f0-9-]{36}$')
  $formsDiagnosticMarker = Join-Path $temp 'diagnostic-readback-unavailable.test'
  $exe = Assert-OwnedJournalPath ([Environment]::ProcessPath)
  Assert-FormsCheck ([IO.Path]::GetFileName($exe) -ieq 'pwsh.exe' -and
    $env:WINESNAP_FORMS_RUNTIME_SHA256 -cmatch '^[a-f0-9]{64}$' -and
    (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ieq $env:WINESNAP_FORMS_RUNTIME_SHA256)
  Enter-NativeJournalWerScope

  if ($LaunchExitProbe) {
    $report.phase = 'launch_exit_probe'
    # The test viewer must survive this launcher long enough to close itself.
    $start = [Diagnostics.ProcessStartInfo]::new($exe)
    $start.UseShellExecute = $false; $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
    $start.WorkingDirectory = $temp
    foreach ($arg in @('-NoProfile','-NonInteractive','-STA','-File',$PSCommandPath)) {
      $start.ArgumentList.Add($arg)
    }
    $probe = [Diagnostics.Process]::Start($start)
    $buffer = [byte[]]::new(8192)
    try {
      $inputPipe = [Console]::OpenStandardInput()
      $viewerPipe = $probe.StandardInput.BaseStream
      while (($size = $inputPipe.Read($buffer, 0, $buffer.Length)) -gt 0) {
        $viewerPipe.Write($buffer, 0, $size)
        $viewerPipe.Flush()
      }
      $probe.StandardInput.Close()
      Assert-FormsCheck ($probe.WaitForExit(9000))
      exit $probe.ExitCode
    } finally {
      [Array]::Clear($buffer)
      $probe.Dispose()
    }
  }

  $report.phase = 'detach_console'
  $formsSelf = [Diagnostics.Process]::GetCurrentProcess()
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WineSnapFormsFixtureWindow {
    [DllImport("user32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    public static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern bool FreeConsole();

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern IntPtr GetStdHandle(int standardHandle);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern uint GetFileType(IntPtr handle);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern IntPtr GetConsoleWindow();

    private static bool HasPipes() =>
        GetFileType(GetStdHandle(-10)) == 3 && GetFileType(GetStdHandle(-11)) == 3;

    public static bool HasDetachedPipes() => HasPipes() && GetConsoleWindow() == IntPtr.Zero;
    public static bool DetachOwnConsole() => HasPipes() && FreeConsole() && HasDetachedPipes();
}
'@
  Assert-FormsCheck ([WineSnapFormsFixtureWindow]::DetachOwnConsole())
  [Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
  [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
  Confirm-FormsProcess
  $report.detachedConsoleWithPipes = $true

  $report.phase = 'bind_launcher'
  $formsLauncher = Open-FormsLauncher
  $report.formsLauncherHandleBound = $true
  $report.phase = 'fixture_input'
  $line = [Console]::ReadLine()
  Assert-FormsCheck ($line -and $line.Length -le 512)
  $launch = ConvertFrom-Json -InputObject $line -Depth 3 -AsHashtable
  $line = $null
  Assert-FormsCheck ($launch.Count -eq 4 -and $launch.ContainsKey('portionEstimate') -and
    $launch.kind -ceq 'launch' -and $launch.protocol -ceq 'winesnap-native-forms-fixture-v3' -and
    $launch.step -is [string] -and
    $launch.step -cin @('owner','without_estimate','held','parent_exit','sign_out','switch_account',
      'erasure_status','diagnostics_idle','diagnostics_reply'))
  $portion = $launch.portionEstimate
  $statusOnly = $launch.step -ceq 'erasure_status'
  Assert-FormsCheck (-not $statusOnly -or $null -eq $portion)
  if ($null -ne $portion) {
    Assert-FormsCheck (($portion -is [int] -or $portion -is [long] -or $portion -is [double] -or $portion -is [decimal]) -and
      [double]::IsFinite([double]$portion) -and $portion -ge 0)
  }
  $report.phase = 'native_controls'
  Add-Type -AssemblyName System.Windows.Forms
  $report.phase = 'build_forms'
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-forms.ps1')
  $ui = if ($statusOnly) { New-FormsErasureStatus } else { New-FormsJournal $portion }
  Clear-FormsJournal
  $ui.timer.Start()
  $report.phase = 'verify_forms_process'
  Confirm-FormsProcess
  $report.phase = 'show_fixture'
  $null = [WineSnapFormsFixtureWindow]::ShowWindow($ui.form.Handle, 4)
  [Windows.Forms.Application]::DoEvents()
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-forms-journey.ps1')
  Invoke-FormsJournalJourney $launch.step
  Confirm-FormsProcess
  $report.nativeFormsControls = if ($statusOnly) { $ui.checkErasure -is [Windows.Forms.Button] }
    else { $ui.tabs -is [Windows.Forms.TabControl] }
  $report.werHostRestricted = $true
  $report.noChildRendererObserved = $true
  $report.phase = 'complete'
  $report.completed = $true
} catch {
  $failure = $_.Exception.GetBaseException()
  $report.failureType = $failure.GetType().Name
  $report.failureCode = '0x{0:x8}' -f $failure.HResult
  $source = [IO.Path]::GetFileName($_.InvocationInfo.ScriptName)
  if ($source -cin @('check-owned-native-journal-forms.ps1','owned-native-journal-forms.ps1','owned-native-journal-forms-journey.ps1')) {
    $report.failureSite = $source + ':' + $_.InvocationInfo.ScriptLineNumber
  }
} finally {
  if ($ui) {
    $ui.timer.Stop()
    if (-not $ui.form.IsDisposed) {
      Clear-FormsJournal
      $ui.form.Dispose()
    }
    $ui.timer.Dispose()
  }
  if ($formsLauncher) { $formsLauncher.Dispose() }
  if ($formsSelf) { $formsSelf.Dispose() }
  if ($launch) { $launch.Clear() }
}
Write-FormsFrame @{ kind='result'; report=$report }
if (-not $report.completed) { exit 1 }
