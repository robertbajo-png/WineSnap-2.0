$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows is required for the boot recovery rehearsal.' }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-webview-retirement.ps1')
$null = [IO.Directory]::CreateDirectory((Get-WebViewFixtureOutput))

function New-TestWebViewBoot([long]$At, [long]$Record, [long]$Uptime) {
  return @{BootAt=$At; EventAt=($At + 1000); EventRecord=$Record; ObservedAt=($At + $Uptime); Uptime=$Uptime}
}

function New-BootControl {
  $id = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $root = New-OwnedJournalDirectory (Get-WebViewFixturePath $id)
  $canary = Assert-OwnedJournalPath (Join-Path $root 'boot-canary.bin')
  $file = [IO.File]::Open($canary, 'CreateNew', 'Write', 'None')
  try { $file.WriteByte(0) } finally { $file.Dispose() }
  return @{Id=$id; Root=$root; Canary=$canary; Launch=(Join-Path $root 'launched.dpapi'); Exit=(Join-Path $root 'retired.dpapi')}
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
[ordered]@{
  synthetic=$true; realUseQualified=$false; realWindowsMetadataCrossChecked=$true; realSameBootHeld=$true
  insufficientBootProofHeld=$true; simulatedLaterBootRecovery=$true; copiedLaunchDenied=$true
  invalidExitReceiptDenied=$true; lockedRetryPassed=$true; controlFixturesCleaned=$true; realRebootPerformed=$false
} | ConvertTo-Json -Compress
