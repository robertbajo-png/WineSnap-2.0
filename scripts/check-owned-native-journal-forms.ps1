$ErrorActionPreference = 'Stop'
$report = [ordered]@{ synthetic=$true; realUseQualified=$false; completed=$false; phase='scope' }
$http = $null; $auth = $null; $ui = $null

function Invoke-FormsRequest([ValidateSet('journal','export','account-erasure')][string]$Path, [hashtable]$Body) {
  $uri = 'http://127.0.0.1:' + $auth.port + '/api/dev11/' + $Path
  $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post, $uri)
  $response = $null
  try {
    $request.Headers.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $auth.token)
    $request.Headers.Add('Origin', 'http://127.0.0.1:5291')
    $request.Headers.Add('x-winesnap-viewer-proof', $auth.proof)
    $request.Content = [Net.Http.StringContent]::new((ConvertTo-Json $Body -Depth 6 -Compress), [Text.Encoding]::UTF8, 'application/json')
    $response = $http.Send($request)
    if (-not $response.Headers.CacheControl.NoStore) { throw 'Unexpected journal response.' }
    $value = $null
    if ($response.IsSuccessStatusCode) {
      if ($response.Content.Headers.ContentType.MediaType -cne 'application/json') { throw 'Unexpected journal response.' }
      $value = ConvertFrom-Json -InputObject ($response.Content.ReadAsStringAsync().GetAwaiter().GetResult()) -AsHashtable -Depth 10 -DateKind String
    }
    return @{ status=[int]$response.StatusCode; body=$value }
  } finally {
    if ($response) { $response.Dispose() }
    $request.Dispose()
  }
}

function Assert-FormsCheck([bool]$Condition) {
  if (-not $Condition) { throw 'Synthetic Windows Forms assertion failed.' }
}

function Confirm-FormsProcess {
  Assert-FormsCheck ([WineSnapFormsFixtureWindow]::HasDetachedPipes())
  $self = [Diagnostics.Process]::GetCurrentProcess()
  try { Assert-FormsCheck ((Get-NativeJournalWerState $self) -ceq 'no_heap') }
  finally { $self.Dispose() }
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
  $exe = Assert-OwnedJournalPath ([Environment]::ProcessPath)
  Assert-FormsCheck ([IO.Path]::GetFileName($exe) -ieq 'pwsh.exe' -and
    $env:WINESNAP_FORMS_RUNTIME_SHA256 -cmatch '^[a-f0-9]{64}$' -and
    (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ieq $env:WINESNAP_FORMS_RUNTIME_SHA256)
  Enter-NativeJournalWerScope

  $report.phase = 'detach_console'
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
  Confirm-FormsProcess
  $report.detachedConsoleWithPipes = $true

  $report.phase = 'fixture_input'
  $line = [Console]::ReadLine()
  Assert-FormsCheck ($line -and $line.Length -le 5400)
  $auth = ConvertFrom-Json -InputObject $line -Depth 3 -AsHashtable
  $line = $null
  Assert-FormsCheck ($auth.Count -eq 7 -and $auth.ContainsKey('portionEstimate') -and
    $auth.protocol -ceq 'winesnap-native-forms-fixture-v2' -and
    $auth.step -is [string] -and $auth.step -cin @('owner','peer','without_estimate','held') -and
    $auth.run -is [string] -and $auth.run -cmatch '^[a-f0-9]{16}$' -and
    $auth.proof -is [string] -and $auth.proof -cmatch '^[a-f0-9]{64}$' -and
    ($auth.port -is [int] -or $auth.port -is [long]) -and
    $auth.port -ge 20000 -and $auth.port -le 65535 -and
    $auth.token -is [string] -and
    $auth.token -cmatch '^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$')
  $portion = $auth.portionEstimate
  if ($null -ne $portion) {
    Assert-FormsCheck (($portion -is [int] -or $portion -is [long] -or $portion -is [double] -or $portion -is [decimal]) -and
      [double]::IsFinite([double]$portion) -and $portion -ge 0)
  }
  $payload = $auth.token.Split('.')[1].Replace('-', '+').Replace('_', '/')
  $payload += '=' * ((4 - $payload.Length % 4) % 4)
  $identity = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload))) -Depth 5 -AsHashtable
  $kind = if ($auth.step -ceq 'peer') { 'peer' } else { 'owner' }
  Assert-FormsCheck ($identity.email -ceq ('planning-' + $kind + '-' + $auth.run + '@example.test') -and
    $identity.role -ceq 'authenticated' -and $identity.app_metadata.winesnap_dev11_fixture -ceq $auth.run)
  $identity = $null; $payload = $null

  $report.phase = 'native_controls'
  Add-Type -AssemblyName System.Windows.Forms
  $handler = [Net.Http.HttpClientHandler]::new()
  $handler.UseProxy = $false; $handler.UseCookies = $false; $handler.AllowAutoRedirect = $false
  $http = [Net.Http.HttpClient]::new($handler)
  $http.Timeout = [TimeSpan]::FromSeconds(43)
  $http.MaxResponseContentBufferSize = 256KB
  $report.phase = 'build_forms'
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-forms.ps1')
  $ui = New-FormsJournal $portion
  Clear-FormsJournal
  $report.phase = 'verify_forms_process'
  Confirm-FormsProcess
  $report.phase = 'show_fixture'
  $null = [WineSnapFormsFixtureWindow]::ShowWindow($ui.form.Handle, 4)
  [Windows.Forms.Application]::DoEvents()
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-forms-journey.ps1')
  Invoke-FormsJournalJourney $auth.step
  Confirm-FormsProcess
  $report.nativeFormsControls = $ui.tabs -is [Windows.Forms.TabControl]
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
    Clear-FormsJournal
    $ui.form.Dispose()
    $ui.timer.Dispose()
  }
  if ($http) { $http.Dispose() }
  if ($auth) { $auth.Clear() }
}
$report | ConvertTo-Json -Depth 4 -Compress
if (-not $report.completed) { exit 1 }
