param(
  [Parameter(Mandatory)][string]$Fixture,
  [int]$LauncherProcessId,
  [long]$LauncherStarted,
  [switch]$ExerciseFailure,
  [switch]$ExerciseViewerFailure,
  [switch]$ApplicationFixture,
  [switch]$ExerciseLauncherExit
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'owned-native-journal-webview-retirement.ps1')
. (Join-Path $PSScriptRoot 'owned-native-journal-wer.ps1')
$report = [ordered]@{
  synthetic=$true; realUseQualified=$false; completed=$false; phase='scope'
  vendorUploadEvaluated=$false; systemCrashCaptureEvaluated=$false; backupCoverageEvaluated=$false
}
$form = $null; $controller = $null; $proxy = $null; $browser = $null
$launcher = $null; $workerGate = $null; $directoryLease = $null
$browserExit = @{events=0; id=0; kind=$null}
$viewerFailure = @{observed=$false}
$onViewerFailure = { $viewerFailure.observed = $true }

function Assert-ViewerLauncher {
  if ($launcher.HasExited) {
    $report.phase = 'launcher_lost'
    $report.launcherExitObserved = $true
    throw 'The verified fixture launcher exited.'
  }
}

function Assert-ViewerAvailable {
  Assert-ViewerLauncher
  if ($viewerFailure.observed) {
    $report.phase = 'viewer_process_failure'
    $report.viewerFailureObserved = $true
    throw 'The journal viewer reported a process failure.'
  }
}

function Wait-ViewerCondition([scriptblock]$Condition, [switch]$AllowUnavailable) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while ($true) {
    if (-not $AllowUnavailable) { Assert-ViewerAvailable }
    if (& $Condition) {
      if (-not $AllowUnavailable) { Assert-ViewerAvailable }
      return
    }
    if ($clock.Elapsed.TotalSeconds -ge 15) { throw 'Fixture did not reach the expected state.' }
    [Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 20
  }
}

function Confirm-ViewerShutdown {
  if (-not $browser -or -not $report.runtimeAndProfileVerified) { return }
  Wait-ViewerCondition { $browserExit.events -gt 0 -and $browser.HasExited } -AllowUnavailable
  if ($browserExit.events -ne 1 -or $browserExit.id -ne $browser.Id -or $browserExit.kind -cne 'Normal') {
    throw 'The verified browser group did not report normal shutdown.'
  }
  $report.browserExitVerified = $true
  $report.browserGroupExitKind = 'Normal'
}

function Assert-NoWebViewOverrides {
  if (Get-ChildItem Env: | Where-Object { $_.Name -like 'WEBVIEW2_*' }) { throw 'WebView environment override.' }
  foreach ($hive in @('CurrentUser','LocalMachine')) {
    foreach ($view in @('Registry32','Registry64')) {
      $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, $view)
      try {
        foreach ($name in @('BrowserExecutableFolder','UserDataFolder','AdditionalBrowserArguments','ReleaseChannelPreference','ChannelSearchKind','ReleaseChannels')) {
          $key = $base.OpenSubKey(('SOFTWARE\Policies\Microsoft\Edge\WebView2\' + $name), $false)
          if ($key) {
            try { if ($key.ValueCount -gt 0) { throw 'WebView registry override.' } }
            finally { $key.Dispose() }
          }
        }
      } finally { $base.Dispose() }
    }
  }
}

function Get-FixtureReportFolderEvidence([string]$Path, [string]$Profile) {
  if (-not [IO.Path]::IsPathFullyQualified($Path)) { return 'unresolved' }
  $target = [IO.Path]::GetFullPath($Path)
  if (-not $target.StartsWith($Profile + '\', [StringComparison]::OrdinalIgnoreCase)) { return 'outside_fixture_profile' }
  try {
    $target = Assert-OwnedJournalPath $target
    $item = Get-Item -LiteralPath $target -Force
    if (-not $item.PSIsContainer) { return 'unexpected_item' }
    $acl = Get-Acl -LiteralPath $target
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $sid = [Security.Principal.SecurityIdentifier]
    if ($acl.GetOwner($sid).Value -cne $owner) { return 'owner_unverified' }
    $control = [Security.AccessControl.FileSystemRights]::FullControl
    $directAllows = @{}
    foreach ($rule in $acl.GetAccessRules($true, $true, $sid)) {
      if ($rule.AccessControlType -ne 'Allow') { continue }
      if ($rule.IdentityReference.Value -notin @($owner, 'S-1-5-18')) { return 'broader_acl_observed' }
      if (($rule.FileSystemRights -band $control) -eq $control -and
        -not ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)) {
        $directAllows[$rule.IdentityReference.Value] = $true
      }
    }
    if (-not $directAllows[$owner] -or -not $directAllows['S-1-5-18']) { return 'required_acl_entries_unverified' }
    return 'owner_system_acl_observed'
  } catch [System.Management.Automation.ItemNotFoundException] {
    return 'uncreated_under_fixture_profile'
  } catch { return 'unverified_under_fixture_profile' }
}

function Get-FixtureRendererWerEvidence($Environment, [Diagnostics.Process]$Browser, [string]$Executable, [DateTime]$OpenedAfter) {
  $evidence = [ordered]@{listed=0; matchingNoHeap=0; notRestricted=0; notRegistered=0; unknown=0; exactBrowserGroup=$false}
  try {
    $snapshot = @($Environment.GetProcessInfos())
    $browsers = @($snapshot | Where-Object { $_.Kind -eq 'Browser' })
    $renderers = @($snapshot | Where-Object { $_.Kind -eq 'Renderer' })
    if ($browsers.Count -ne 1 -or $browsers[0].ProcessId -ne $Browser.Id -or $Browser.HasExited -or
      $renderers.Count -lt 1 -or $renderers.Count -gt 16) { return $evidence }
    $evidence.exactBrowserGroup = $true
    $evidence.listed = $renderers.Count
    foreach ($renderer in $renderers) {
      $process = $null; $state = 'unknown'
      try {
        $process = [Diagnostics.Process]::GetProcessById([int]$renderer.ProcessId)
        $null = $process.SafeHandle
        if ($process.StartTime.ToUniversalTime() -ge $OpenedAfter -and $process.MainModule.FileName -ieq $Executable) {
          $state = Get-NativeJournalWerState $process
        }
      } catch { $state = 'unknown' }
      finally { if ($process) { $process.Dispose() } }
      switch ($state) {
        'no_heap' { $evidence.matchingNoHeap++ }
        'not_restricted' { $evidence.notRestricted++ }
        'not_registered' { $evidence.notRegistered++ }
        default { $evidence.unknown++ }
      }
    }
  } catch { $evidence.exactBrowserGroup = $false }
  return $evidence
}

try {
  $project = Assert-OwnedJournalPath (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
  $out = Assert-OwnedJournalPath (Join-Path $project 'dist')
  $root = Assert-OwnedJournalPrivate $Fixture $true
  if ([IO.Path]::GetDirectoryName($root) -ine $out -or [IO.Path]::GetFileName($root) -cnotmatch '^dev11-webview-[a-f0-9]{12}$' -or
    -not [Console]::IsOutputRedirected -or $env:DOTNET_EnableDiagnostics -cne '0' -or
    [Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') { throw 'Unapproved fixture scope.' }
  $id = [IO.Path]::GetFileName($root).Substring('dev11-webview-'.Length)
  $workerGate = Enter-WebViewFixtureOperation $id
  if (-not $workerGate) { throw 'The exact profile already has an active operation.' }
  if (Test-WebViewFixtureEntryExists (Join-Path $root 'retired.dpapi')) {
    $report.phase = 'retired_fixture'
    throw 'A retired test profile cannot be opened again.'
  }
  if (Test-WebViewFixtureEntryExists (Join-Path $root 'launched.dpapi')) {
    $report.phase = 'previous_launch'
    throw 'A test profile with an earlier launch cannot be opened again.'
  }
  $directoryLease = Open-WebViewFixtureDirectory $id
  if ($LauncherProcessId -lt 1 -or $LauncherStarted -lt 1 -or
    ($ExerciseLauncherExit -and ($ExerciseFailure -or $ExerciseViewerFailure -or $ApplicationFixture)) -or
    ($ExerciseViewerFailure -and ($ExerciseFailure -or $ApplicationFixture))) { throw 'Fixture launcher identity required.' }
  $metadata = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $PID" -Property ParentProcessId -OperationTimeoutSec 5
  if ($metadata.ParentProcessId -ne $LauncherProcessId) { throw 'Fixture launcher is not the verified parent.' }
  $launcher = [Diagnostics.Process]::GetProcessById($LauncherProcessId)
  $null = $launcher.SafeHandle
  if ($launcher.HasExited -or $launcher.StartTime.ToUniversalTime().Ticks -ne $LauncherStarted) {
    throw 'Fixture launcher identity changed.'
  }
  Enter-NativeJournalWerScope -ChildImages 'msedgewebview2.exe'
  $report.viewerHostWerHeapRestricted = $true
  if ($ApplicationFixture) {
    if ($ExerciseFailure -or -not [Console]::IsInputRedirected) { throw 'Application fixture only accepts private input.' }
    $line = [Console]::ReadLine()
    if (-not $line -or $line.Length -gt 4096) { throw 'Application fixture input refused.' }
    $applicationRequest = ConvertFrom-Json -AsHashtable -Depth 2 -InputObject $line
    if ($applicationRequest.Count -ne 6 -or $applicationRequest.protocol -cne 'winesnap-webview-journal-fixture-v1' -or
      $applicationRequest.step -cnotin @('record','peer','withdraw') -or
      ($applicationRequest.proxyPort -isnot [int] -and $applicationRequest.proxyPort -isnot [long]) -or
      $applicationRequest.proxyPort -lt 20000 -or $applicationRequest.proxyPort -gt 65535 -or
      $applicationRequest.viewerProof -isnot [string] -or $applicationRequest.password -isnot [string] -or
      $applicationRequest.email -isnot [string] -or
      $applicationRequest.viewerProof -cnotmatch '^[a-f0-9]{64}$' -or
      $applicationRequest.password -cnotmatch '^[a-f0-9]{48}$') { throw 'Application fixture input refused.' }
    $kind = if ($applicationRequest.step -ceq 'peer') { 'peer' } else { 'owner' }
    if ($applicationRequest.email -cnotmatch ('^planning-' + $kind + '-[a-f0-9]{16}@example\.test$')) { throw 'Disposable account required.' }
  }
  $profile = Assert-OwnedJournalPrivate (Join-Path $root 'profile') $true
  $sdk = Assert-OwnedJournalPrivate (Join-Path $root 'sdk') $true
  $core = Assert-OwnedJournalPrivate (Join-Path $sdk 'Microsoft.Web.WebView2.Core.dll') $false
  $null = Assert-OwnedJournalPrivate (Join-Path $sdk 'WebView2Loader.dll') $false

  $report.phase = 'launch_policy'
  Assert-NoWebViewOverrides
  $application = Assert-OwnedJournalPath (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\EdgeWebView\Application')
  $installed = Get-ChildItem -LiteralPath $application -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' -and
    [IO.File]::Exists((Join-Path $_.FullName 'msedgewebview2.exe')) } | Sort-Object -Property { [version]$_.Name } -Descending | Select-Object -First 1
  if (-not $installed) { throw 'An existing WebView2 runtime is required.' }
  $executable = Assert-OwnedJournalPath (Join-Path $installed.FullName 'msedgewebview2.exe')
  $signature = Get-AuthenticodeSignature -LiteralPath $executable
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)') { throw 'Existing runtime signature unverified.' }
  $digest = (Get-FileHash -LiteralPath $executable).Hash.ToLowerInvariant()

  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -Path $core
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class WineSnapWebViewCommandLine {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern IntPtr CommandLineToArgvW(string commandLine, out int count);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern IntPtr LocalFree(IntPtr address);

    [DllImport("user32.dll", ExactSpelling = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
    private static extern bool ShowWindow(IntPtr window, int command);

    public static void ShowWithoutActivation(IntPtr window) { ShowWindow(window, 4); }

    public static string[] Parse(string commandLine) {
        var argv = CommandLineToArgvW(commandLine, out var count);
        if (argv == IntPtr.Zero) throw new InvalidOperationException("Command line unavailable");
        try {
            var args = new string[count];
            for (var i = 0; i < count; i++)
                args[i] = Marshal.PtrToStringUni(Marshal.ReadIntPtr(argv, i * IntPtr.Size));
            return args;
        } finally { LocalFree(argv); }
    }
}
'@
  [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($sdk)
  $proxyPort = if ($ApplicationFixture) { [int]$applicationRequest.proxyPort } else {
    $proxy = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $proxy.Start(8)
    $proxy.LocalEndpoint.Port
  }
  $proxyArgument = '--proxy-server=http://127.0.0.1:' + $proxyPort

  $report.phase = 'environment'
  $options = [Microsoft.Web.WebView2.Core.CoreWebView2EnvironmentOptions]::new()
  $options.IsCustomCrashReportingEnabled = $true
  $options.ExclusiveUserDataFolderAccess = $true
  $options.AllowSingleSignOnUsingOSPrimaryAccount = $false
  $options.AdditionalBrowserArguments = "$proxyArgument --proxy-bypass-list=<-loopback> --disable-quic --disable-background-networking --disable-component-update --disable-sync --disable-backgrounding-occluded-windows"
  Assert-ViewerLauncher
  Write-WebViewLaunchRecord $id $directoryLease
  Assert-ViewerLauncher
  $openedAfter = [DateTime]::UtcNow.AddSeconds(-1)
  $opening = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync($installed.FullName, $profile, $options)
  # Finish identifying an in-flight startup so it can be closed, without navigating.
  Wait-ViewerCondition { $opening.IsCompleted } -AllowUnavailable
  $environment = $opening.GetAwaiter().GetResult()
  $environment.add_BrowserProcessExited({ param($sender, $event)
    $browserExit.events += 1
    $browserExit.id = $event.BrowserProcessId
    $browserExit.kind = $event.BrowserProcessExitKind.ToString()
  })
  if ($environment.BrowserVersionString -cne $installed.Name -or
    [IO.Path]::TrimEndingDirectorySeparator($environment.UserDataFolder) -ine $profile) { throw 'Unexpected runtime destination.' }
  $report.runtimeVersion = $environment.BrowserVersionString
  $report.runtimeExecutableSha256 = $digest
  $report.customReportingRequested = $options.IsCustomCrashReportingEnabled

  $report.phase = 'controller'
  $form = [Windows.Forms.Form]::new()
  $form.ShowInTaskbar = $false
  $controllerOptions = $environment.CreateCoreWebView2ControllerOptions()
  $controllerOptions.IsInPrivateModeEnabled = $true
  $controllerTask = $environment.CreateCoreWebView2ControllerAsync($form.Handle, $controllerOptions)
  Wait-ViewerCondition { $controllerTask.IsCompleted } -AllowUnavailable
  $controller = $controllerTask.GetAwaiter().GetResult()
  $controller.IsVisible = $false
  $view = $controller.CoreWebView2
  $view.add_ProcessFailed($onViewerFailure)
  if (-not $view.Profile.IsInPrivateModeEnabled) { throw 'InPrivate profile was not confirmed.' }
  $report.inPrivateVerified = $true

  $report.phase = 'runtime_process'
  $pidValue = [int]$view.BrowserProcessId
  if ($pidValue -lt 1) { throw 'Missing runtime process identity.' }
  $runtime = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $pidValue" -Property ExecutablePath,CommandLine,CreationDate -OperationTimeoutSec 5
  if ($runtime.ExecutablePath -ine $executable -or $runtime.CreationDate.ToUniversalTime() -lt $openedAfter -or
    -not $runtime.CommandLine -or (Get-FileHash -LiteralPath $executable).Hash -ine $digest) { throw 'Runtime process mismatch.' }
  $browser = [Diagnostics.Process]::GetProcessById($pidValue)
  $report.executableMatched = $true
  $arguments = [WineSnapWebViewCommandLine]::Parse($runtime.CommandLine)
  $proxyArgs = @($arguments | Where-Object { $_ -like '--proxy-server=*' })
  $profileArgs = @($arguments | Where-Object { $_ -like '--user-data-dir=*' })
  $report.loopbackProxyMatched = $proxyArgs.Count -eq 1 -and $proxyArgs[0] -ceq $proxyArgument -and
    '--proxy-bypass-list=<-loopback>' -cin $arguments -and '--no-proxy-server' -cnotin $arguments
  $report.externalDebuggerRequested = [bool]($arguments | Where-Object { $_ -like '--remote-debugging-*' })
  if ($profileArgs.Count -eq 1) {
    $runtimeProfile = [IO.Path]::TrimEndingDirectorySeparator($profileArgs[0].Substring('--user-data-dir='.Length))
    $report.profileSelection = if ($runtimeProfile -ieq $profile) { 'fixture_root' }
      elseif ($runtimeProfile -ieq (Join-Path $profile 'EBWebView')) { 'fixture_engine_subdirectory' }
      else { 'unexpected' }
  } else { $report.profileSelection = 'missing_or_ambiguous' }
  if (-not $report.loopbackProxyMatched -or $report.externalDebuggerRequested -or
    $report.profileSelection -notin @('fixture_root','fixture_engine_subdirectory')) { throw 'Unexpected fixture process options.' }
  $null = Assert-OwnedJournalPath $runtimeProfile
  $report.runtimeAndProfileVerified = $true
  $report.browserWerHeapState = Get-NativeJournalWerState $browser
  Assert-ViewerAvailable
  $report.phase = 'failure_destination'
  $report.failureFolder = Get-FixtureReportFolderEvidence $environment.FailureReportFolderPath $profile
  if ($report.failureFolder -cne 'owner_system_acl_observed') { throw 'Unverified reporting destination.' }
  $failureFolder = Assert-OwnedJournalPath $environment.FailureReportFolderPath
  . (Join-Path (Split-Path -Parent $PSScriptRoot) 'check-owned-native-journal-host.ps1') -EvidenceFunctionsOnly
  $report.failureFolderCloudFiles = Get-NativeCloudFilesEvidence $failureFolder
  if ($report.failureFolderCloudFiles -cne 'outside_registered_root') { throw 'Reporting folder Cloud Files scope unverified.' }

  if ((Get-FixtureReportFolderEvidence (Join-Path $root 'temp') $profile) -cne 'outside_fixture_profile') {
    throw 'The destination check did not refuse a sibling of the profile.'
  }
  $aclFixture = New-OwnedJournalDirectory (Join-Path $failureFolder 'synthetic-acl-probe')
  try {
    $acl = Get-Acl -LiteralPath $aclFixture
    $authenticated = [Security.Principal.SecurityIdentifier]::new('S-1-5-11')
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($authenticated, 'Read', 'Allow'))
    [IO.FileSystemAclExtensions]::SetAccessControl([IO.DirectoryInfo]::new($aclFixture), $acl)
    if ((Get-FixtureReportFolderEvidence $aclFixture $profile) -cne 'broader_acl_observed') {
      throw 'The destination check did not identify a broader ACL.'
    }
  } finally { [IO.Directory]::Delete($aclFixture) }
  $report.outOfProfileAndBroaderAclRefused = $true

  # Confirm inherited file permissions without requesting or opening a crash dump.
  $canary = Assert-OwnedJournalPath (Join-Path $failureFolder 'synthetic-cleanup-probe.txt')
  $stream = [IO.File]::Open($canary, 'CreateNew', 'Write', 'None')
  try { $stream.WriteByte(0) } finally { $stream.Dispose() }
  $null = Assert-OwnedJournalPrivate $canary $false
  $report.privateSyntheticFileCreatedForCleanup = $true
  if ($ExerciseFailure) {
    $report.phase = 'synthetic_failure'
    $report.failureInjected = $true
    throw 'Controlled fixture failure before navigation.'
  }

  $report.phase = 'navigation'
  Assert-ViewerAvailable
  $view.Settings.AreDevToolsEnabled = $false
  $view.Settings.IsWebMessageEnabled = $false
  $view.Settings.IsReputationCheckingRequired = $false
  $view.Profile.IsPasswordAutosaveEnabled = $false
  $view.Profile.IsGeneralAutofillEnabled = $false
  $view.add_NewWindowRequested({ param($sender, $event) $event.Handled = $true })
  $view.add_PermissionRequested({ param($sender, $event) $event.State = 'Deny' })
  $view.add_DownloadStarting({ param($sender, $event) $event.Cancel = $true })
  $view.AddWebResourceRequestedFilter('*', 'All', 'All')
  if ($ApplicationFixture) {
    . (Join-Path $PSScriptRoot 'owned-native-journal-webview-journey.ps1')
    Invoke-JournalViewerJourney $applicationRequest
  } else {
    $page = 'https://journal-viewer-fixture.invalid/'
    $blocked = 'https://outside-viewer-fixture.invalid/pixel'
    $asset = $page + 'viewer-probe.txt'
    $test = @{document=$false; deniedResource=$false; deniedNavigation=$false; allowedProbe=$false; deniedProbe=$false; faultNavigation=$false}
    $view.add_NavigationStarting({ param($sender, $event)
      if ($viewerFailure.observed -or $event.Uri -cne $page) {
        $event.Cancel = $true
        if ($viewerFailure.observed -and $event.Uri -ceq $page) { $test.faultNavigation = $true }
        if ($event.Uri -ceq $blocked) { $test.deniedNavigation = $true }
      }
    })
    $view.add_WebResourceRequested({ param($sender, $event)
      if ($viewerFailure.observed) {
        $event.Response = $environment.CreateWebResourceResponse($null, 403, 'Forbidden', 'Cache-Control: no-store')
        if ($event.Request.Uri -ceq $asset) { $test.deniedProbe = $true }
      } elseif ($ExerciseViewerFailure -and $event.Request.Uri -ceq $asset -and $event.Request.Method -ceq 'GET') {
        $event.Response = $environment.CreateWebResourceResponse($null, 204, 'No Content', 'Cache-Control: no-store')
        $test.allowedProbe = $true
      } elseif ($event.Request.Uri -ceq $page -and $event.Request.Method -ceq 'GET' -and $event.ResourceContext -eq 'Document') {
        $html = '<title>Private journal fixture</title><p>Synthetic viewer check</p><img src="' + $blocked + '">'
        $body = [IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($html), $false)
        $headers = "Content-Type: text/html; charset=utf-8`r`nCache-Control: no-store`r`nContent-Security-Policy: default-src 'none'; connect-src 'self'; img-src https://outside-viewer-fixture.invalid"
        $event.Response = $environment.CreateWebResourceResponse($body, 200, 'OK', $headers)
        $test.document = $true
      } else {
        $event.Response = $environment.CreateWebResourceResponse($null, 403, 'Forbidden', 'Cache-Control: no-store')
        if ($event.Request.Uri -ceq $blocked) { $test.deniedResource = $true }
      }
    })
    $view.Navigate($page)
    Wait-ViewerCondition { $test.document -and $test.deniedResource -and $view.DocumentTitle -ceq 'Private journal fixture' }
    $view.Navigate($blocked)
    Wait-ViewerCondition { $test.deniedNavigation }
    $report.syntheticPageAndResourceDenialVerified = $true
    $report.crossOriginNavigationDenied = $true
    $report.rendererWerEvidence = Get-FixtureRendererWerEvidence $environment $browser $executable $openedAfter
    if ($ExerciseViewerFailure) {
      $probeScript = "fetch('/viewer-probe.txt', {cache:'no-store'}).catch(() => {}); true"
      $probe = $view.ExecuteScriptAsync($probeScript)
      Wait-ViewerCondition { $probe.IsCompleted -and $test.allowedProbe }
      # Exercise the event handler without crashing a process or generating a dump.
      & $onViewerFailure
      $report.viewerFailureSimulated = $true
      $probe = $view.ExecuteScriptAsync($probeScript)
      Wait-ViewerCondition { $probe.IsCompleted -and $test.deniedProbe } -AllowUnavailable
      $view.Navigate($page)
      Wait-ViewerCondition { $test.faultNavigation } -AllowUnavailable
      $report.allowedResourceBeforeFailure = $test.allowedProbe
      $report.resourceAndNavigationDeniedAfterFailure = $test.deniedProbe -and $test.faultNavigation
      Assert-ViewerAvailable
    }
    if ($ExerciseLauncherExit) {
      [Console]::WriteLine('launcher-exit-ready-v1')
      [Console]::Out.Flush()
      Wait-ViewerCondition { $false }
    }
  }
  Assert-ViewerAvailable
  $report.phase = 'stopping'
  $controller.Close()
  $controller = $null
  Confirm-ViewerShutdown
  $report.phase = 'complete'
  $report.completed = $true
} catch {
  $failure = $_.Exception.GetBaseException()
  $report.failureType = $failure.GetType().Name
  $report.failureCode = '0x{0:x8}' -f $failure.HResult
} finally {
  try {
    if ($controller) { $controller.Close() }
    if (-not $report.browserExitVerified) { Confirm-ViewerShutdown }
  } catch { $report.browserExitVerified = $false }
  finally {
    try {
      if ($form) { $form.Dispose() }
      if ($browser) { $browser.Dispose() }
      if ($proxy) { $proxy.Stop() }
      if ($report.browserExitVerified) {
        $report.launcherExitObserved = $report.launcherExitObserved -eq $true -or $launcher.HasExited
        $reason = if ($report.launcherExitObserved) { 'launcher_exit' } else { 'normal_exit' }
        Write-WebViewRetirementReceipt $id $directoryLease $reason
        $report.retirementReceiptWritten = $true
      }
    } finally {
      if ($directoryLease) { $directoryLease.Dispose() }
      if ($workerGate) { $workerGate.ReleaseMutex(); $workerGate.Dispose() }
      if ($launcher) { $launcher.Dispose() }
    }
  }
}
if (-not $report.launcherExitObserved) { $report | ConvertTo-Json -Compress }
if (-not $report.completed -or -not $report.retirementReceiptWritten) { exit 1 }
