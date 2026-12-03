$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows is required for the retirement rehearsal.' }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-retirement.ps1')

$pwsh = Assert-OwnedJournalPath ([Environment]::ProcessPath)
$runner = Join-Path $PSScriptRoot 'check-owned-native-journal-webview.ps1'
function Invoke-RetirementProcess([string[]]$Arguments) {
  $result = & $pwsh -NoLogo -NoProfile -NonInteractive -File $runner @Arguments
  if ($LASTEXITCODE -ne 0) { throw 'The separate WebView2 process failed.' }
  $report = ConvertFrom-Json -AsHashtable -InputObject ($result -join '')
  if ($report.synthetic -ne $true -or $report.realUseQualified -ne $false) { throw 'Unexpected retirement report.' }
  return $report
}

function Assert-RetirementState([string]$Id, [string]$State) {
  if ((Invoke-RetirementProcess @('-RecoverFixture', $Id)).retirement -cne $State) {
    throw "Expected retirement state: $State"
  }
}

function Assert-ViewerReopenRefused([string]$Root, [string]$Phase) {
  $start = [Diagnostics.ProcessStartInfo]::new($pwsh)
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  $start.Environment.Clear()
  $start.Environment['SystemRoot'] = $env:SystemRoot
  $start.Environment['WINDIR'] = $env:WINDIR
  $start.Environment['TEMP'] = Assert-OwnedJournalPrivate (Join-Path $Root 'temp') $true
  $start.Environment['TMP'] = $start.Environment['TEMP']
  $start.Environment['DOTNET_EnableDiagnostics'] = '0'
  foreach ($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',
    (Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-fixture.ps1'),'-Fixture',$Root)) {
    $start.ArgumentList.Add($arg)
  }
  $test = [Diagnostics.Process]::Start($start)
  try {
    $stdout = $test.StandardOutput.ReadToEndAsync()
    $stderr = $test.StandardError.ReadToEndAsync()
    if (-not $test.WaitForExit(30000)) { throw 'The retired viewer check did not stop in time.' }
    $report = ConvertFrom-Json -AsHashtable -InputObject ($stdout.GetAwaiter().GetResult())
    $null = $stderr.GetAwaiter().GetResult()
    if ($test.ExitCode -ne 1 -or $report.phase -cne $Phase -or $report.runtimeVersion) {
      throw 'The previous fixture was not refused before viewer launch.'
    }
  } finally {
    try { if (-not $test.HasExited) { $test.Kill($true); $null = $test.WaitForExit(5000) } }
    finally { $test.Dispose() }
  }
}

function New-RetirementCanary([string]$Root) {
  $file = Assert-OwnedJournalPath (Join-Path $Root 'retirement-canary.bin')
  $stream = [IO.File]::Open($file, 'CreateNew', 'Write', 'None')
  try { $stream.WriteByte(0) } finally { $stream.Dispose() }
  return (Assert-OwnedJournalPrivate $file $false)
}

function Remove-RetirementControl([string]$Id) {
  $root = Get-WebViewFixturePath $Id
  $null = Assert-OwnedJournalPrivate $root $true
  foreach ($name in @('retirement-canary.bin','retired.dpapi','launched.dpapi')) {
    $file = Join-Path $root $name
    if (Test-Path -LiteralPath $file) { [IO.File]::Delete((Assert-OwnedJournalPrivate $file $false)) }
  }
  $temp = Join-Path $root 'temp'
  if (Test-Path -LiteralPath $temp) { [IO.Directory]::Delete((Assert-OwnedJournalPrivate $temp $true), $false) }
  [IO.Directory]::Delete($root, $false)
}

$launch = Invoke-RetirementProcess @('-LeaveAfterVerifiedExit')
if ($launch.retirement -cne 'deferred' -or $launch.browserGroupExitKind -cne 'Normal' -or
  -not $launch.browserExitVerified -or $launch.fixtureCleaned -or -not $launch.checkPassed) {
  throw 'The real viewer was not left for recovery after a verified exit.'
}
$id = $launch.fixtureId
$root = Get-WebViewFixturePath $id
$receipt = Join-Path $root 'retired.dpapi'
$otherId = [guid]::NewGuid().ToString('N').Substring(0, 12)
$other = $null
$gate = $null
$link = $null
$replacement = $null
$removed = $false
try {
  Assert-ViewerReopenRefused $root 'retired_fixture'
  $sealed = Read-OwnedJournalFile $receipt 4096
  $lease = Open-WebViewFixtureDirectory $id
  try { $originalIdentity = $lease.Identity } finally { $lease.Dispose() }

  $other = New-OwnedJournalDirectory (Get-WebViewFixturePath $otherId)
  $null = New-OwnedJournalDirectory (Join-Path $other 'temp')
  $otherCanary = New-RetirementCanary $other
  Assert-RetirementState $otherId 'held'
  $lease = Open-WebViewFixtureDirectory $otherId
  try { Write-WebViewLaunchRecord $otherId $lease }
  finally { $lease.Dispose() }
  Assert-RetirementState $otherId 'held'
  Assert-ViewerReopenRefused $other 'previous_launch'
  Write-OwnedJournalCipher (Join-Path $other 'retired.dpapi') $sealed
  Assert-RetirementState $otherId 'held'
  if (-not [IO.File]::Exists($otherCanary)) { throw 'The unverified control was altered.' }
  [IO.File]::Delete((Assert-OwnedJournalPrivate (Join-Path $other 'retired.dpapi') $false))
  $lease = Open-WebViewFixtureDirectory $otherId
  try { Write-WebViewRetirementReceipt $otherId $lease 'normal_exit' }
  finally { $lease.Dispose() }
  Assert-RetirementState $otherId 'busy'
  if (-not [IO.File]::Exists($otherCanary)) { throw 'A receipt was used while its writer lived.' }

  $gate = Enter-WebViewFixtureOperation
  if (-not $gate) { throw 'The fixture lock could not be acquired.' }
  try {
    Assert-RetirementState $id 'busy'
    if (-not [IO.File]::Exists($receipt)) { throw 'A concurrent process consumed the receipt.' }
  } finally { $gate.ReleaseMutex(); $gate.Dispose(); $gate = $null }

  $canary = New-RetirementCanary $root
  $link = Assert-OwnedJournalPath (Join-Path $root 'retirement-junction')
  $null = New-Item -ItemType Junction -Path $link -Target $other
  try {
    Assert-RetirementState $id 'cleanup_pending'
    if (-not [IO.File]::Exists($otherCanary) -or -not [IO.File]::Exists($canary)) {
      throw 'Redirected recovery removed an item.'
    }
  } finally {
    $entry = Get-Item -LiteralPath $link -Force
    if ($entry.LinkType -ne 'Junction' -or $entry.LinkTarget -ine $other) { throw 'Unexpected test junction.' }
    [IO.Directory]::Delete($link, $false)
    $link = $null
  }

  $fileLock = [IO.File]::Open($canary, 'Open', 'Read', 'None')
  try {
    Assert-RetirementState $id 'cleanup_pending'
    if (-not [IO.File]::Exists($receipt) -or -not [IO.File]::Exists($canary)) { throw 'No retryable proof remained.' }
  } finally { $fileLock.Dispose() }

  Assert-RetirementState $id 'removed'
  $removed = $true
  Assert-RetirementState $id 'absent'
  $replacement = New-OwnedJournalDirectory (Get-WebViewFixturePath $id)
  $lease = Open-WebViewFixtureDirectory $id
  try {
    if ($lease.Identity -ceq $originalIdentity) { throw 'The control does not have a new directory identity.' }
  } finally { $lease.Dispose() }
  $replacementCanary = New-RetirementCanary $replacement
  Write-OwnedJournalCipher (Join-Path $replacement 'retired.dpapi') $sealed
  Assert-RetirementState $id 'held'
  if (-not [IO.File]::Exists($replacementCanary)) { throw 'The same-path replacement was altered.' }
} finally {
  if ($replacement) { Remove-RetirementControl $id }
  if (-not $removed -and -not $link) { Assert-RetirementState $id 'removed' }
  if ($other) { Remove-RetirementControl $otherId }
}
if ((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $other)) { throw 'A rehearsal directory remained.' }

$handoff = Invoke-RetirementProcess @('-ExerciseLauncherExit')
if ($handoff.retirement -cne 'awaiting_viewer' -or -not $handoff.liveBeforeLauncherExit) {
  throw 'The launcher did not exit while the exact disposable viewer was active.'
}
$lostId = $handoff.fixtureId
$lostRoot = Get-WebViewFixturePath $lostId
$lostReceipt = Join-Path $lostRoot 'retired.dpapi'
$deadline = [Diagnostics.Stopwatch]::StartNew()
while (-not [IO.File]::Exists($lostReceipt)) {
  if ($deadline.Elapsed.TotalSeconds -ge 35) { throw 'The surviving viewer did not record its shutdown.' }
  Start-Sleep -Milliseconds 50
}
$lease = Open-WebViewFixtureDirectory $lostId
try { $lostProof = Read-WebViewRetirementReceipt $lostId $lease }
finally { $lease.Dispose() }
if ($lostProof.Reason -cne 'launcher_exit' -or -not $lostProof.WriterId) {
  throw 'Expected the receipt sealed by the surviving viewer after launcher exit.'
}
$deadline.Restart()
do {
  $state = (Invoke-RetirementProcess @('-RecoverFixture', $lostId)).retirement
  if ($state -ceq 'removed') { break }
  if ($state -cnotin @('busy','held','cleanup_pending') -or $deadline.Elapsed.TotalSeconds -ge 15) {
    throw 'The viewer profile could not be retired after launcher loss.'
  }
  Start-Sleep -Milliseconds 100
} while ($true)
Assert-RetirementState $lostId 'absent'
if (Test-Path -LiteralPath $lostRoot) { throw 'The surviving viewer fixture remained.' }

[ordered]@{
  synthetic=$true; realUseQualified=$false; nativeGroupExitObserved=$true; separateProcessRecovery=$true
  retiredViewerReopenRefused=$true; unverifiedHeld=$true; copiedReceiptRefused=$true; busyHeld=$true; junctionPreflightHeld=$true
  lockedFileRetry=$true; samePathReplacementRefused=$true; idempotentMissingRoot=$true; fixturesCleaned=$true
  liveReceiptWriterHeld=$true; viewerOutlivedLauncher=$true; recoveredAfterLauncherExit=$true; previousLaunchReopenRefused=$true
} | ConvertTo-Json -Compress
