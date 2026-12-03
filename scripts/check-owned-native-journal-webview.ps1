param([switch]$ExerciseFailure, [switch]$ApplicationFixture)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64') {
  throw 'The journal WebView2 fixture requires Windows x64.'
}
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')

$applicationInput = $null
if ($ApplicationFixture) {
  if ($ExerciseFailure -or -not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected) {
    throw 'The journal application fixture requires private input and output pipes.'
  }
  $applicationInput = [Console]::ReadLine()
  if (-not $applicationInput -or $applicationInput.Length -gt 4096) { throw 'Fixture input refused.' }
}

$project = Assert-OwnedJournalPath (Split-Path -Parent $PSScriptRoot)
$out = Assert-OwnedJournalPath (Join-Path $project 'dist')
$null = [IO.Directory]::CreateDirectory($out)
$sdkVersion = '1.0.4022.49'
$sdkDigest = 'ee9de67e5bb9ef3a96c5689b2efc8188e2df160a0e79234c0404243782fde5fb'
$cache = Assert-OwnedJournalPath (Join-Path $out ('webview2-sdk-' + $sdkVersion))
if (-not [IO.Directory]::Exists($cache)) { $null = New-OwnedJournalDirectory $cache }
$null = Assert-OwnedJournalPrivate $cache $true
$package = Assert-OwnedJournalPath (Join-Path $cache ('Microsoft.Web.WebView2.' + $sdkVersion + '.nupkg'))
if (-not [IO.File]::Exists($package)) {
  $uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
  Invoke-WebRequest -Uri $uri -MaximumRedirection 0 -TimeoutSec 30 -OutFile $package
}
$null = Assert-OwnedJournalPrivate $package $false

function Expand-VerifiedWebViewSdk([string]$Destination) {
  $stream = [IO.File]::Open($package, 'Open', 'Read', 'Read')
  $zip = $null
  try {
    $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream))
    if ($digest -ine $sdkDigest) { throw 'WebView2 SDK package digest mismatch.' }
    $stream.Position = 0
    $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Read, $true)
    $files = @{
      'Microsoft.Web.WebView2.Core.dll' = 'lib_manual/netcoreapp3.0/Microsoft.Web.WebView2.Core.dll'
      'WebView2Loader.dll' = 'runtimes/win-x64/native/WebView2Loader.dll'
    }
    foreach ($name in $files.Keys) {
      $entry = $zip.GetEntry($files[$name])
      if (-not $entry -or $entry.Length -lt 1 -or $entry.Length -gt 8MB) { throw 'Unexpected SDK payload.' }
      $file = Assert-OwnedJournalPath (Join-Path $Destination $name)
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $file, $false)
      $null = Assert-OwnedJournalPrivate $file $false
      $signature = Get-AuthenticodeSignature -LiteralPath $file
      if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)') {
        throw 'Microsoft SDK binary signature could not be verified.'
      }
    }
  } finally {
    if ($zip) { $zip.Dispose() }
    $stream.Dispose()
  }
}

function Remove-WebViewFixture([string]$Directory) {
  $resolved = Assert-OwnedJournalPath $Directory
  if ($resolved -ine $fixture -and -not $resolved.StartsWith($fixture + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Cleanup is limited to the exact disposable fixture.'
  }
  foreach ($child in Get-ChildItem -LiteralPath $resolved -Force) {
    if ($child.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected fixture item refused.' }
    if ($child.PSIsContainer) { Remove-WebViewFixture $child.FullName }
    else { [IO.File]::Delete($child.FullName) }
  }
  [IO.Directory]::Delete($resolved)
}

$fixture = New-OwnedJournalDirectory (Join-Path $out ('dev11-webview-' + [guid]::NewGuid().ToString('N').Substring(0, 12)))
$child = $null
try {
  $sdk = New-OwnedJournalDirectory (Join-Path $fixture 'sdk')
  $null = New-OwnedJournalDirectory (Join-Path $fixture 'profile')
  $temp = New-OwnedJournalDirectory (Join-Path $fixture 'temp')
  Expand-VerifiedWebViewSdk $sdk
  $pwsh = Assert-OwnedJournalPath ([Environment]::ProcessPath)
  if ([IO.Path]::GetFileName($pwsh) -ine 'pwsh.exe') { throw 'Use an existing PowerShell Core runtime.' }
  $start = [Diagnostics.ProcessStartInfo]::new($pwsh)
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true; $start.RedirectStandardInput = $true
  $start.WorkingDirectory = $fixture
  $start.Environment.Clear()
  foreach ($name in @('APPDATA','LOCALAPPDATA','OneDrive','OneDriveConsumer','OneDriveCommercial','ProgramFiles(x86)','SystemRoot','USERPROFILE','WINDIR')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $start.Environment[$name] = $value }
  }
  $start.Environment['DOTNET_EnableDiagnostics'] = '0'
  $start.Environment['POWERSHELL_TELEMETRY_OPTOUT'] = '1'
  $start.Environment['TEMP'] = $temp
  $start.Environment['TMP'] = $temp
  foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-fixture.ps1'),'-Fixture',$fixture)) {
    $start.ArgumentList.Add($arg)
  }
  if ($ExerciseFailure) { $start.ArgumentList.Add('-ExerciseFailure') }
  if ($ApplicationFixture) { $start.ArgumentList.Add('-ApplicationFixture') }
  $child = [Diagnostics.Process]::Start($start)
  if ($ApplicationFixture) { $child.StandardInput.WriteLine($applicationInput) }
  $child.StandardInput.Close()
  $stdout = $child.StandardOutput.ReadToEndAsync()
  $stderr = $child.StandardError.ReadToEndAsync()
  $timeout = if ($ApplicationFixture) { 155000 } else { 90000 }
  if (-not $child.WaitForExit($timeout)) { throw 'The isolated WebView2 process did not finish in time.' }
  $response = $stdout.GetAwaiter().GetResult()
  $null = $stderr.GetAwaiter().GetResult()
  if ($response.Length -gt 4096) { throw 'Unbounded WebView2 fixture report.' }
  $report = ConvertFrom-Json -AsHashtable -InputObject $response
  if ($report.synthetic -ne $true -or $report.realUseQualified -ne $false) { throw 'Invalid WebView2 fixture report.' }
  $completed = if ($ExerciseFailure) {
    $child.ExitCode -eq 1 -and $report.completed -eq $false -and $report.phase -ceq 'synthetic_failure' -and
      $report.failureInjected -eq $true -and $report.browserExitVerified -eq $true -and
      $report.privateSyntheticFileCreatedForCleanup -eq $true -and -not $report.syntheticPageAndResourceDenialVerified
  } else { $child.ExitCode -eq 0 -and $report.completed -eq $true -and $report.browserExitVerified -eq $true }
} finally {
  if ($child) {
    if (-not $child.HasExited) { $child.Kill($true); $null = $child.WaitForExit(5000) }
    $child.Dispose()
  }
  $null = Assert-OwnedJournalPrivate $fixture $true
  Remove-WebViewFixture $fixture
}
if (Test-Path -LiteralPath $fixture) { throw 'The disposable profile was not removed.' }
$report.fixtureCleaned = $true
$report.checkPassed = $completed
$report | ConvertTo-Json -Depth 6 -Compress
if (-not $completed) { exit 1 }
