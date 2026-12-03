$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'These fixtures require Windows filesystem and ACLs.' }

$loadResult = . (Join-Path $PSScriptRoot 'check-owned-native-journal-host.ps1') -EvidenceFunctionsOnly
if ($null -ne $loadResult -or ('WineSnap.NativeJournalMetadata' -as [type]) -or ('WineSnapNativeJournalCloudFiles' -as [type])) {
  throw 'Loading the probe functions must not run the host inspection.'
}

function Assert-ProbeState($Actual, $Expected, [string]$Check) {
  if ($Actual -cne $Expected) { throw "Unexpected probe classification: $Check" }
}

Assert-ProbeState (ConvertFrom-NativeCloudFilesResult 0) 'inside_registered_root' 'cloud files success'
Assert-ProbeState (ConvertFrom-NativeCloudFilesResult 0x80070186) 'outside_registered_root' 'explicitly outside cloud root'
foreach ($code in @(1, 0x80070002, 0x80070005, 0x8007007a)) {
  Assert-ProbeState (ConvertFrom-NativeCloudFilesResult $code) 'unknown' 'inconclusive cloud result'
}
Assert-ProbeState (ConvertFrom-NativeFileHistoryResult 0) 'configuration_loaded_scope_unverified' 'file history load'
Assert-ProbeState (ConvertFrom-NativeFileHistoryResult 0x80040301) 'configuration_file_not_found' 'specific absent file history config'
foreach ($code in @(1, 0x80070002, 0x80070005, 0x80040300)) {
  Assert-ProbeState (ConvertFrom-NativeFileHistoryResult $code) 'unknown' 'inconclusive file history result'
}

$fakeKey = [pscustomobject]@{ testNames=@('fixture_other_value') }
$fakeKey | Add-Member -MemberType ScriptMethod -Name GetValueNames -Value { $this.testNames }
Assert-ProbeState (Get-NativeWerDumpKeyEvidence $null).configuration 'key_absent' 'absent WER key'
Assert-ProbeState (Get-NativeWerDumpKeyEvidence $fakeKey).configuration 'key_present_no_recognized_values' 'present WER key without settings'
$fakeKey.testNames = @('DumpCount')
$keyState = Get-NativeWerDumpKeyEvidence $fakeKey
Assert-ProbeState $keyState.configuration 'settings_present' 'recognized WER settings'
Assert-ProbeState $keyState.folderOverride $false 'no folder override'
$fakeKey.testNames = @('DumpFolder')
Assert-ProbeState (Get-NativeWerDumpKeyEvidence $fakeKey).folderOverride $true 'presence of folder override'

$project = Assert-OwnedJournalPath (Split-Path -Parent $PSScriptRoot)
$out = Assert-OwnedJournalPath (Join-Path $project 'dist')
$null = [IO.Directory]::CreateDirectory($out)
$workspaceFixture = Assert-OwnedJournalPath (Join-Path $out ('native-host-metadata-fixture-' + [guid]::NewGuid().ToString('N')))
$null = New-OwnedJournalDirectory $workspaceFixture
$private = Join-Path $workspaceFixture 'private'
$ordinary = Join-Path $workspaceFixture 'ordinary'
$link = Join-Path $workspaceFixture 'redirected'
$file = Join-Path $workspaceFixture 'not-a-folder'
try {
  $null = New-OwnedJournalDirectory $private
  $null = [IO.Directory]::CreateDirectory($ordinary)
  [IO.File]::WriteAllBytes($file, [byte[]]@(0))
  $null = New-Item -ItemType Junction -Path $link -Target $private

  Assert-ProbeState (Assert-OwnedNativeJournalCopyDirectory $private) $private 'actual fixed local copy scope'
  $observations = [Collections.Generic.List[string]]::new()
  $simulatedCopyScope = 'outside_registered_root'
  function Get-NativeCloudFilesEvidence([string]$Path) {
    $observations.Add($Path)
    return $simulatedCopyScope
  }
  function Get-LocalPathEvidence([string]$Path) {
    $observations.Add($Path)
    return Get-UnknownVolumeEvidence 'access_denied'
  }

  foreach ($simulatedCopyScope in @('inside_registered_root','unknown')) {
    $accepted = $true
    try { $null = Assert-OwnedNativeJournalCopyDirectory $private }
    catch { $accepted = $false }
    Assert-ProbeState $accepted $false 'native copy guard refuses non-affirmative evidence'
  }
  Assert-ProbeState $observations.Count 2 'each copy guard checks the exact directory'
  $observations.Clear()
  $simulatedCopyScope = 'outside_registered_root'

  $proof = Get-NativeJournalDirectoryEvidence $private -ExpectPrivateAcl
  Assert-ProbeState $proof.observedScope 'exact_directory' 'existing private scope'
  Assert-ProbeState $proof.privateAcl 'private_inheritable_acl_observed' 'private ACL'
  Assert-ProbeState $proof.cloudFiles 'outside_registered_root' 'directory cloud scope'
  Assert-ProbeState $proof.volume.evidence 'access_denied' 'directory volume denial preserved'
  Assert-ProbeState ($observations.Count) 2 'metadata queried only for the existing path'
  foreach ($value in $observations) { Assert-ProbeState $value $private 'exact path queried' }
  $observations.Clear()

  $missing = Join-Path $private 'new/future'
  $forecast = Get-NativeJournalDirectoryEvidence $missing -ExpectPrivateAcl
  Assert-ProbeState $forecast.observedScope 'existing_ancestor_only' 'ancestor-only scope'
  Assert-ProbeState $forecast.privateAcl 'not_provisioned' 'missing directory has no ACL evidence'
  Assert-ProbeState ($observations.Count) 2 'only ancestor metadata queried'
  foreach ($value in $observations) { Assert-ProbeState $value $private 'nearest existing ancestor queried' }
  if (Test-Path -LiteralPath (Join-Path $private 'new')) { throw 'Read-only probe provisioned a directory.' }
  $observations.Clear()

  Assert-ProbeState (Get-NativeJournalDirectoryEvidence $ordinary -ExpectPrivateAcl).privateAcl 'private_acl_unverified' 'inherited ACL is not a private proven destination'
  $observations.Clear()
  foreach ($refused in @($link, (Join-Path $link 'new'), $file, (Join-Path $file 'new'), (Join-Path $private 'OneDrive/new'))) {
    $result = Get-NativeJournalDirectoryEvidence $refused -ExpectPrivateAcl
    Assert-ProbeState $result.observedScope 'unresolved' 'file, redirect or cloud path refused'
    Assert-ProbeState $result.cloudFiles 'unknown' 'refused path carries no positive evidence'
    Assert-ProbeState $result.privateAcl 'unknown' 'refused path has no private ACL evidence'
  }
  Assert-ProbeState ($observations.Count) 0 'no metadata calls on refused paths'
  $output = @($proof, $forecast, $result) | ConvertTo-Json -Depth 8 -Compress
  if ($output -match 'native-host-metadata-fixture-|not-a-folder|[A-Za-z]:\\|Volume\{') {
    throw 'Path or identifier escaped the report.'
  }
} finally {
  if (Test-Path -LiteralPath $link) { [IO.Directory]::Delete($link) }
  if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) }
  foreach ($directory in @($ordinary, $private, $workspaceFixture)) {
    if ([IO.Directory]::Exists($directory)) { [IO.Directory]::Delete($directory) }
  }
}

'Native Windows journal metadata fixtures passed.'
