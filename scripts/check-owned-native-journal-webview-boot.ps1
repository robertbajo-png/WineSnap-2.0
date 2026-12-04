[CmdletBinding(DefaultParameterSetName='Rehearsal')]
param(
  [Parameter(Mandatory, ParameterSetName='Prepare')][switch]$PrepareRestartFixture,
  [Parameter(Mandatory, ParameterSetName='Verify')][ValidatePattern('^[a-f0-9]{12}$', Options='CultureInvariant')][string]$VerifyRestartFixture,
  [Parameter(Mandatory, ParameterSetName='Discard')][ValidatePattern('^[a-f0-9]{12}$', Options='CultureInvariant')][string]$DiscardRestartFixture
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows is required for the boot recovery rehearsal.' }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-copy-scope.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-retirement.ps1')
if ($PSCmdlet.ParameterSetName -cin @('Rehearsal','Prepare')) {
  $null = [IO.Directory]::CreateDirectory((Get-WebViewFixtureOutput))
}

function New-TestWebViewBoot([long]$At, [long]$Record, [long]$Uptime) {
  return @{BootAt=$At; EventAt=($At + 1000); EventRecord=$Record; ObservedAt=($At + $Uptime); Uptime=$Uptime}
}

function New-BootControl([switch]$Restart) {
  $id = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $root = New-OwnedJournalDirectory (Get-WebViewFixturePath $id)
  $canary = Assert-OwnedJournalPath (Join-Path $root 'boot-canary.bin')
  $control = @{Id=$id; Root=$root; Canary=$canary; Launch=(Join-Path $root 'launched.dpapi'); Exit=(Join-Path $root 'retired.dpapi')}
  try {
    if ($Restart) { $null = Assert-OwnedNativeJournalCopyDirectory $root }
    [byte[]]$content = if ($Restart) { $script:JournalUtf8.GetBytes("winesnap-restart-control-v1:${id}") } else { @(0) }
    $file = [IO.File]::Open($canary, 'CreateNew', 'Write', 'None')
    try { $file.Write($content, 0, $content.Length); $file.Flush($true) } finally { $file.Dispose() }
    return $control
  } catch { Remove-BootControl $control; throw }
}

function Remove-BootControl($Control) {
  if (-not (Test-Path -LiteralPath $Control.Root)) { return }
  $root = Assert-OwnedJournalPrivate (Get-WebViewFixturePath $Control.Id) $true
  foreach ($name in @('boot-canary.bin','launched.dpapi','retired.dpapi')) {
    $file = Join-Path $root $name
    if (Test-WebViewFixtureEntryExists $file) { [IO.File]::Delete((Assert-OwnedJournalPrivate $file $false)) }
  }
  [IO.Directory]::Delete($root, $false)
}

function Write-ControlLaunch($Control) {
  $lease = Open-WebViewFixtureDirectory $Control.Id
  try { Write-WebViewLaunchRecord $Control.Id $lease }
  finally { $lease.Dispose() }
}

function Read-PreparedRestartBoot([string]$Id, $Lease) {
  $root = Assert-OwnedNativeJournalCopyDirectory (Get-WebViewFixturePath $Id)
  $names = @(Get-ChildItem -LiteralPath $root -Force | Select-Object -First 3 -ExpandProperty Name)
  if ($names.Count -ne 2 -or (Compare-Object @('boot-canary.bin','launched.dpapi') $names -CaseSensitive)) {
    throw 'Only an exact synthetic restart control without a shutdown receipt is accepted.'
  }
  $canary = Read-OwnedJournalFile (Join-Path $root 'boot-canary.bin') 64
  if ($script:JournalUtf8.GetString($canary) -cne "winesnap-restart-control-v1:${Id}") {
    throw 'Restart control marker refused.'
  }
  $boot = Read-WebViewLaunchRecord $Id $Lease
  if (-not (Test-WebViewBootSnapshot $boot)) { throw 'Recorded Windows boot evidence is unavailable.' }
  return $boot
}

function New-PreparedRestartFixture {
  $before = Get-WebViewBootEvidence
  if (-not (Test-WebViewBootSnapshot $before) -or $before.Uptime -lt 600000L) {
    throw 'Prepare requires consistent Windows metadata and at least ten minutes of uptime.'
  }
  $control = New-BootControl -Restart
  $prepared = $false
  try {
    $lease = Open-WebViewFixtureDirectory $control.Id
    try {
      Write-WebViewLaunchRecord $control.Id $lease
      $saved = Read-PreparedRestartBoot $control.Id $lease
      if ($saved.BootAt -ne $before.BootAt -or $saved.EventRecord -ne $before.EventRecord) {
        throw 'The Windows boot changed during preparation.'
      }
    } finally { $lease.Dispose() }
    if ((Remove-WebViewRetiredFixture $control.Id) -cne 'held' -or -not [IO.File]::Exists($control.Canary)) {
      throw 'The synthetic restart fixture was not held during the current boot.'
    }
    $prepared = $true
    return [ordered]@{
      synthetic=$true; realUseQualified=$false; state='prepared'; fixtureId=$control.Id
      sameBootHeld=$true; realLaterBootVerified=$false; rebootRequestedByTool=$false
      waitBeforeRestartSeconds=180
      verifyBeforeBootUptimeSeconds=[long][Math]::Floor(($saved.Uptime - $script:WebViewBootMarginMs) / 1000)
    }
  } finally { if (-not $prepared) { Remove-BootControl $control } }
}

function Invoke-PreparedRestartFixture([string]$Id, [switch]$Discard) {
  $root = Get-WebViewFixturePath $Id
  $worker = Enter-WebViewFixtureOperation $Id
  if (-not $worker) { return 'busy' }
  $lease = $null
  try {
    try {
      if (-not (Test-WebViewFixtureEntryExists $root)) { return 'absent' }
      $lease = Open-WebViewFixtureDirectory $Id
      $saved = Read-PreparedRestartBoot $Id $lease
    } catch { return 'unrecognized' }
    if (-not $Discard -and -not (Test-WebViewLaterBoot $saved (Get-WebViewBootEvidence))) { return 'held' }
    $lease.Dispose()
    $lease = $null
    if ($Discard) {
      Remove-BootControl @{Id=$Id; Root=$root}
      return 'discarded'
    }
    # Keep the worker lock while the existing recovery path re-checks boot and file identity.
    return (Remove-VerifiedWebViewFixture $Id)
  } finally {
    if ($lease) { $lease.Dispose() }
    $worker.ReleaseMutex(); $worker.Dispose()
  }
}

if ($PSCmdlet.ParameterSetName -ne 'Rehearsal') {
  $operation = Enter-WebViewFixtureOperation
  if (-not $operation) { throw 'Another WebView2 fixture operation is active.' }
  try {
    if ($PrepareRestartFixture) { New-PreparedRestartFixture | ConvertTo-Json -Compress }
    else {
      $id = if ($VerifyRestartFixture) { $VerifyRestartFixture } else { $DiscardRestartFixture }
      $discard = $PSCmdlet.ParameterSetName -eq 'Discard'
      $state = Invoke-PreparedRestartFixture $id -Discard:$discard
      [ordered]@{
        synthetic=$true; realUseQualified=$false; fixtureId=$id; state=$state
        realLaterBootVerified=(-not $discard -and $state -ceq 'removed'); rebootRequestedByTool=$false
      } | ConvertTo-Json -Compress
    }
  } finally { $operation.ReleaseMutex(); $operation.Dispose() }
  return
}

function Assert-RealSameBootHeld {
  $actual = Get-WebViewBootEvidence
  if (-not (Test-WebViewBootSnapshot $actual)) { throw 'Windows boot metadata unavailable for this rehearsal.' }
  $control = New-BootControl
  try {
    Write-ControlLaunch $control
    $lease = Open-WebViewFixtureDirectory $control.Id
    try { $saved = Read-WebViewLaunchRecord $control.Id $lease }
    finally { $lease.Dispose() }
    if ($saved.BootAt -ne $actual.BootAt -or $saved.EventRecord -ne $actual.EventRecord) {
      throw 'The launch receipt did not record the current Windows boot.'
    }
    $pwsh = Assert-OwnedJournalPath ([Environment]::ProcessPath)
    $runner = Join-Path $PSScriptRoot 'check-owned-native-journal-webview.ps1'
    $result = & $pwsh -NoLogo -NoProfile -NonInteractive -File $runner -RecoverFixture $control.Id
    if ($LASTEXITCODE -ne 0) { throw 'Same-boot child recovery failed.' }
    $report = ConvertFrom-Json -AsHashtable -InputObject ($result -join '')
    if ($report.retirement -cne 'held' -or -not [IO.File]::Exists($control.Canary)) {
      throw 'The live Windows boot did not keep the unretired fixture.'
    }
  } finally { Remove-BootControl $control }
}

function Assert-SimulatedLaterBootRetirement($Saved, $Later) {
  $observed = $Saved
  # Only this disposable test scope substitutes the Windows reader.
  function Get-WebViewBootEvidence { return $observed }

  $control = New-BootControl
  $copy = $null
  $gate = $null
  try {
    Write-ControlLaunch $control
    $copy = New-BootControl
    Write-OwnedJournalCipher $copy.Launch (Read-OwnedJournalFile $control.Launch 4096)
    $observed = $Later
    $gate = Enter-WebViewFixtureOperation
    if (-not $gate) { throw 'The rehearsal could not take the fixture operation lock.' }
    if ((Remove-WebViewRetiredFixture $copy.Id) -cne 'held' -or -not [IO.File]::Exists($copy.Canary)) {
      throw 'A copied launch record authorized removal.'
    }

    Write-OwnedJournalCipher $control.Exit ([byte[]]@(1,2,3))
    if ((Remove-WebViewRetiredFixture $control.Id) -cne 'held' -or -not [IO.File]::Exists($control.Canary)) {
      throw 'Boot evidence bypassed an invalid shutdown receipt.'
    }
    [IO.File]::Delete((Assert-OwnedJournalPrivate $control.Exit $false))
    $locked = [IO.File]::Open($control.Canary, 'Open', 'Read', 'None')
    try {
      if ((Remove-WebViewRetiredFixture $control.Id) -cne 'cleanup_pending' -or -not [IO.File]::Exists($control.Launch)) {
        throw 'A failed removal did not preserve the launch record.'
      }
    } finally { $locked.Dispose() }
    if ((Remove-WebViewRetiredFixture $control.Id) -cne 'removed' -or (Test-Path -LiteralPath $control.Root) -or
      (Remove-WebViewRetiredFixture $control.Id) -cne 'absent') { throw 'Simulated later-boot retirement failed.' }
  } finally {
    if ($gate) { $gate.ReleaseMutex(); $gate.Dispose() }
    if ($copy) { Remove-BootControl $copy }
    Remove-BootControl $control
  }
}

function Assert-RestartFixtureWorkflow($Saved, $Later) {
  $observed = $Saved
  function Get-WebViewBootEvidence { return $observed }

  $gate = Enter-WebViewFixtureOperation
  if (-not $gate) { throw 'The restart rehearsal could not take the fixture operation lock.' }
  $prepared = $null
  $unmarked = $null
  $discarded = $null
  try {
    $prepared = New-PreparedRestartFixture
    $unmarked = New-BootControl
    Write-ControlLaunch $unmarked
    if ((Invoke-PreparedRestartFixture $prepared.fixtureId) -cne 'held' -or
      (Invoke-PreparedRestartFixture $unmarked.Id -Discard) -cne 'unrecognized') {
      throw 'Same-boot removal or discarding another fixture was not refused.'
    }
    $discarded = New-PreparedRestartFixture
    if ((Invoke-PreparedRestartFixture $discarded.fixtureId -Discard) -cne 'discarded' -or
      (Test-Path -LiteralPath (Get-WebViewFixturePath $discarded.fixtureId))) {
      throw 'Discard did not remove the exact synthetic control.'
    }
    $observed = $Later
    if ((Invoke-PreparedRestartFixture $unmarked.Id) -cne 'unrecognized' -or
      (Invoke-PreparedRestartFixture $prepared.fixtureId) -cne 'removed' -or
      (Invoke-PreparedRestartFixture $prepared.fixtureId) -cne 'absent') {
      throw 'Later-boot verification failed or accepted the wrong fixture.'
    }
  } finally {
    try {
      if ($unmarked) { Remove-BootControl $unmarked }
      foreach ($record in @($prepared,$discarded)) {
        if ($record) { Remove-BootControl @{Id=$record.fixtureId; Root=(Get-WebViewFixturePath $record.fixtureId)} }
      }
    } finally { $gate.ReleaseMutex(); $gate.Dispose() }
  }
}

$saved = New-TestWebViewBoot 1796000000000L 700 28800000
$later = New-TestWebViewBoot ($saved.ObservedAt + 3600000) 750 600000
$sameBoot = New-TestWebViewBoot $saved.BootAt 700 30000000
$uptimeOnly = New-TestWebViewBoot $saved.BootAt 700 600000
$wallClockOnly = New-TestWebViewBoot $later.BootAt 750 30000000
$nonIncreasingEvent = New-TestWebViewBoot $later.BootAt 700 600000
$tooClose = New-TestWebViewBoot ($saved.ObservedAt + 60000) 750 600000
$inconsistent = $later.Clone()
$inconsistent.EventAt += 180000
if (-not (Test-WebViewLaterBoot $saved $later)) { throw 'The consistent later-boot control was not accepted.' }
foreach ($rejected in @($sameBoot,$uptimeOnly,$wallClockOnly,$nonIncreasingEvent,$tooClose,$inconsistent,$null)) {
  if (Test-WebViewLaterBoot $saved $rejected) { throw 'Incomplete boot proof was accepted.' }
}
Assert-RealSameBootHeld
Assert-SimulatedLaterBootRetirement $saved $later
Assert-RestartFixtureWorkflow $saved $later
[ordered]@{
  synthetic=$true; realUseQualified=$false; realWindowsMetadataCrossChecked=$true; realSameBootHeld=$true
  insufficientBootProofHeld=$true; simulatedLaterBootRecovery=$true; copiedLaunchDenied=$true
  invalidExitReceiptDenied=$true; lockedRetryPassed=$true; preparedRestartWorkflowSimulated=$true
  controlFixturesCleaned=$true; realRebootPerformed=$false
} | ConvertTo-Json -Compress
