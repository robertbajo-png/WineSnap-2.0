[CmdletBinding(DefaultParameterSetName='Launch')]
param(
  [Parameter(ParameterSetName='Launch')][switch]$ExerciseFailure,
  [Parameter(ParameterSetName='Launch')][switch]$ExerciseViewerFailure,
  [Parameter(ParameterSetName='Launch')][switch]$ApplicationFixture,
  [Parameter(ParameterSetName='Launch')][switch]$LeaveAfterVerifiedExit,
  [Parameter(ParameterSetName='Launch')][switch]$ExerciseLauncherExit,
  [Parameter(Mandatory, ParameterSetName='Recovery')][ValidatePattern('^[a-f0-9]{12}$', Options='CultureInvariant')][string]$RecoverFixture
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64') {
  throw 'The journal WebView2 fixture requires Windows x64.'
}
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-retirement.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-wer.ps1')

function Expand-VerifiedWebViewSdk([string]$Destination, [string]$Package) {
  $digestExpected = 'ee9de67e5bb9ef3a96c5689b2efc8188e2df160a0e79234c0404243782fde5fb'
  $stream = [IO.File]::Open($Package, 'Open', 'Read', 'Read')
  $zip = $null
  try {
    $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream))
    if ($digest -ine $digestExpected) { throw 'WebView2 SDK package digest mismatch.' }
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

function Invoke-WebViewFixture {
  if ($LeaveAfterVerifiedExit -and ($ExerciseFailure -or $ExerciseViewerFailure -or $ApplicationFixture)) {
    throw 'Only the blank standalone fixture can defer retirement.'
  }
  if ($ExerciseLauncherExit -and ($ExerciseFailure -or $ExerciseViewerFailure -or $ApplicationFixture -or $LeaveAfterVerifiedExit)) {
    throw 'Only the blank standalone fixture can exercise launcher loss.'
  }
  if ($ExerciseViewerFailure -and ($ExerciseFailure -or $ApplicationFixture)) {
    throw 'Only the blank standalone fixture can exercise a viewer process failure signal.'
  }
  Enter-NativeJournalWerScope -ChildImages 'msedgewebview2.exe'
  $applicationInput = $null
  if ($ApplicationFixture) {
    if ($ExerciseFailure -or -not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected) {
      throw 'The journal application fixture requires private input and output pipes.'
    }
    $applicationInput = [Console]::ReadLine()
    if (-not $applicationInput -or $applicationInput.Length -gt 4096) { throw 'Fixture input refused.' }
  }

  $out = Get-WebViewFixtureOutput
  $null = [IO.Directory]::CreateDirectory($out)
  $sdkVersion = '1.0.4022.49'
  $cache = Assert-OwnedJournalPath (Join-Path $out ('webview2-sdk-' + $sdkVersion))
  if (-not [IO.Directory]::Exists($cache)) { $null = New-OwnedJournalDirectory $cache }
  $null = Assert-OwnedJournalPrivate $cache $true
  $package = Assert-OwnedJournalPath (Join-Path $cache ('Microsoft.Web.WebView2.' + $sdkVersion + '.nupkg'))
  if (-not [IO.File]::Exists($package)) {
    $uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
    Invoke-WebRequest -Uri $uri -MaximumRedirection 0 -TimeoutSec 30 -OutFile $package
  }
  $null = Assert-OwnedJournalPrivate $package $false

  $id = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $fixture = New-OwnedJournalDirectory (Get-WebViewFixturePath $id)
  $lease = $null
  $child = $null
  $launchAttempted = $false
  $shutdownObserved = $false
  $detached = $false
  $completed = $false
  $retirement = 'held'
  try {
    $lease = Open-WebViewFixtureDirectory $id
    $sdk = New-OwnedJournalDirectory (Join-Path $fixture 'sdk')
    $null = New-OwnedJournalDirectory (Join-Path $fixture 'profile')
    $temp = New-OwnedJournalDirectory (Join-Path $fixture 'temp')
    Expand-VerifiedWebViewSdk $sdk $package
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
    $current = [Diagnostics.Process]::GetCurrentProcess()
    try {
      foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-fixture.ps1'),
        '-Fixture',$fixture,'-LauncherProcessId',[string]$current.Id,'-LauncherStarted',[string]$current.StartTime.ToUniversalTime().Ticks)) {
        $start.ArgumentList.Add($arg)
      }
    } finally { $current.Dispose() }
    if ($ExerciseFailure) { $start.ArgumentList.Add('-ExerciseFailure') }
    if ($ExerciseViewerFailure) { $start.ArgumentList.Add('-ExerciseViewerFailure') }
    if ($ApplicationFixture) { $start.ArgumentList.Add('-ApplicationFixture') }
    if ($ExerciseLauncherExit) { $start.ArgumentList.Add('-ExerciseLauncherExit') }
    $launchAttempted = $true
    $child = [Diagnostics.Process]::Start($start)
    if ($ApplicationFixture) { $child.StandardInput.WriteLine($applicationInput) }
    $child.StandardInput.Close()
    $stderr = $child.StandardError.ReadToEndAsync()
    if ($ExerciseLauncherExit) {
      $ready = $child.StandardOutput.ReadLineAsync()
      if (-not $ready.Wait(40000) -or $ready.Result -cne 'launcher-exit-ready-v1' -or
        $child.HasExited -or (Test-Path -LiteralPath (Join-Path $fixture 'retired.dpapi'))) {
        throw 'A live viewer without a receipt was not confirmed.'
      }
      $gate = Enter-WebViewFixtureOperation $id
      if ($gate) {
        $gate.ReleaseMutex(); $gate.Dispose()
        throw 'The ready viewer did not hold its fixture lock.'
      }
      $detached = $true
      return ([ordered]@{
        synthetic=$true; realUseQualified=$false; retirement='awaiting_viewer'; fixtureId=$id; liveBeforeLauncherExit=$true
      } | ConvertTo-Json -Compress)
    }
    $stdout = $child.StandardOutput.ReadToEndAsync()
    $timeout = if ($ApplicationFixture) { 155000 } else { 90000 }
    if (-not $child.WaitForExit($timeout)) { throw 'The isolated WebView2 process did not finish in time.' }
    $response = $stdout.GetAwaiter().GetResult()
    $null = $stderr.GetAwaiter().GetResult()
    if ($response.Length -gt 4096) { throw 'Unbounded WebView2 fixture report.' }
    $report = ConvertFrom-Json -AsHashtable -InputObject $response
    if ($report.synthetic -ne $true -or $report.realUseQualified -ne $false) { throw 'Invalid WebView2 fixture report.' }
    $shutdownObserved = $report.browserExitVerified -is [bool] -and $report.browserExitVerified -and
      $report.browserGroupExitKind -ceq 'Normal' -and $report.runtimeAndProfileVerified -eq $true -and
      $report.retirementReceiptWritten -eq $true
    $completed = $shutdownObserved -and $(if ($ExerciseFailure) {
      $child.ExitCode -eq 1 -and $report.completed -eq $false -and $report.phase -ceq 'synthetic_failure' -and
        $report.failureInjected -eq $true -and $report.privateSyntheticFileCreatedForCleanup -eq $true -and
        -not $report.syntheticPageAndResourceDenialVerified
    } elseif ($ExerciseViewerFailure) {
      $child.ExitCode -eq 1 -and $report.completed -eq $false -and $report.phase -ceq 'viewer_process_failure' -and
        $report.viewerFailureSimulated -eq $true -and $report.viewerFailureObserved -eq $true -and
        $report.allowedResourceBeforeFailure -eq $true -and $report.resourceAndNavigationDeniedAfterFailure -eq $true
    } else { $child.ExitCode -eq 0 -and $report.completed -eq $true })
  } finally {
    $canRetire = $lease -and (-not $launchAttempted -or $shutdownObserved)
    try {
      if ($child) {
        try {
          if (-not $detached -and -not $child.HasExited) { $child.Kill($true); $null = $child.WaitForExit(5000) }
        } finally { $child.Dispose() }
      }
      if ($canRetire -and -not $launchAttempted) {
        Write-WebViewRetirementReceipt $id $lease 'not_started'
      }
    } finally { if ($lease) { $lease.Dispose() } }
    if ($canRetire) {
      $retirement = if ($LeaveAfterVerifiedExit -and $completed) { 'deferred' } else { Remove-WebViewRetiredFixture $id }
    }
  }
  $report.retirement = $retirement
  $report.fixtureCleaned = $retirement -ceq 'removed'
  $report.checkPassed = $completed -and $retirement -cin @('removed','deferred')
  if ($retirement -cne 'removed') { $report.fixtureId = $id }
  $report | ConvertTo-Json -Depth 6 -Compress
  if (-not $report.checkPassed) { exit 1 }
}

$mutex = Enter-WebViewFixtureOperation
if (-not $mutex -and -not $RecoverFixture) { throw 'Another WebView2 fixture operation is active.' }
try {
  if ($RecoverFixture) {
    $result = if ($mutex) { Remove-WebViewRetiredFixture $RecoverFixture } else { 'busy' }
    [ordered]@{ synthetic=$true; realUseQualified=$false; retirement=$result } | ConvertTo-Json -Compress
  } else { Invoke-WebViewFixture }
} finally {
  if ($mutex) { $mutex.ReleaseMutex(); $mutex.Dispose() }
}
