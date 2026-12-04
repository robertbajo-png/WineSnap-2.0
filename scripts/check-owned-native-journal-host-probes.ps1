$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'These fixtures require Windows filesystem and ACLs.' }

$loadResult = . (Join-Path $PSScriptRoot 'check-owned-native-journal-host.ps1') -EvidenceFunctionsOnly
if ($null -ne $loadResult -or ('WineSnap.NativeJournalMetadata' -as [type]) -or
  ('WineSnapNativeJournalCloudFiles' -as [type]) -or ('WineSnapNativeJournalWer' -as [type])) {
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

Initialize-NativeJournalWer
Assert-ProbeState ([WineSnapNativeJournalWer]::ClassifyLocalDumpKey(2, 0, 0)) 'absent' 'explicit registry key absence'
Assert-ProbeState ([WineSnapNativeJournalWer]::ClassifyLocalDumpKey(0, 0, 0)) 'readable_empty' 'readable empty machine key'
Assert-ProbeState ([WineSnapNativeJournalWer]::ClassifyLocalDumpKey(0, 0, 1)) 'values_present' 'configured or unknown value'
foreach ($code in @(3, 5, 6, 234, 1018)) {
  Assert-ProbeState ([WineSnapNativeJournalWer]::ClassifyLocalDumpKey($code, 0, 0)) 'unknown' 'inconclusive registry open'
  Assert-ProbeState ([WineSnapNativeJournalWer]::ClassifyLocalDumpKey(0, $code, 0)) 'unknown' 'inconclusive registry query'
}

$images = @('pwsh.exe','node.exe')
$evidence = @{machine='readable_empty'; perImage=@{'pwsh.exe'='absent';'node.exe'='absent'}}
Assert-ProbeState (Test-NativeJournalLocalDumpView $evidence $images) $true 'no observed supported overrides'
foreach ($machine in @('unknown','values_present')) {
  $evidence.machine = $machine
  Assert-ProbeState (Test-NativeJournalLocalDumpView $evidence $images) $false 'unreviewed or configured machine scope'
}
$evidence.machine = 'absent'
foreach ($node in @('unknown','readable_empty','values_present')) {
  $evidence.perImage['node.exe'] = $node
  Assert-ProbeState (Test-NativeJournalLocalDumpView $evidence $images) $false 'unreviewed or present image scope'
}
$evidence.perImage.Remove('node.exe')
Assert-ProbeState (Test-NativeJournalLocalDumpView $evidence $images) $false 'missing image evidence'

$project = Assert-OwnedJournalPath (Split-Path -Parent $PSScriptRoot)
$out = Assert-OwnedJournalPath (Join-Path $project 'dist')
$null = [IO.Directory]::CreateDirectory($out)
$workspaceFixture = Assert-OwnedJournalPath (Join-Path $out ('native-host-metadata-fixture-' + [guid]::NewGuid().ToString('N')))
$null = New-OwnedJournalDirectory $workspaceFixture
$private = Join-Path $workspaceFixture 'private'
$ordinary = Join-Path $workspaceFixture 'ordinary'
$link = Join-Path $workspaceFixture 'redirected'
$file = Join-Path $workspaceFixture 'not-a-folder'
$witnessRoot = Join-Path $workspaceFixture 'witness'
$witnessControl = Join-Path $witnessRoot 'control'
$witnessKey = Join-Path $witnessRoot 'key'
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

  $systemMount = [IO.Path]::GetPathRoot([Environment]::SystemDirectory).TrimEnd('\')
  $fixtureMount = [IO.Path]::GetPathRoot($workspaceFixture).TrimEnd('\')
  $plannedMounts = @($systemMount, $fixtureMount | Select-Object -Unique)
  $otherMount = @('Q:','X:','Y:','Z:' | Where-Object { $_ -notin $plannedMounts })[0]
  $volumeRows = @(foreach ($mount in @($plannedMounts) + @($otherMount)) {
    @{ DriveLetter=$mount; DriveType=3; DeviceID=('\\?\Volume{' + [guid]::NewGuid().ToString('D') + '}\') }
  })
  function Get-NativeJournalCandidatePaths {
    [ordered]@{
      store=$private; storeKey=(Join-Path $workspaceFixture 'future-key')
      archiveVault=(Join-Path $workspaceFixture 'future-vault'); export=$ordinary
    }
  }
  function Get-CimInstance($ClassName, $Filter, $Property, $OperationTimeoutSec) {
    Assert-ProbeState $ClassName 'Win32_Volume' 'only local volume metadata requested'
    Assert-ProbeState $Filter 'DriveType = 3 AND DriveLetter IS NOT NULL' 'fixed letter scope'
    Assert-ProbeState ($Property -join ',') 'DriveType,DriveLetter,DeviceID' 'projected volume metadata'
    Assert-ProbeState $OperationTimeoutSec 8 'bounded query'
    return $volumeRows
  }

  $unselectedPlacement = Get-NativeJournalRecoveryPlacement
  Assert-ProbeState $unselectedPlacement.fixedVolumesWithLetters.inventory 'observed' 'verified logical inventory'
  Assert-ProbeState $unselectedPlacement.fixedVolumesWithLetters.count $volumeRows.Count 'bounded reported volume count'
  Assert-ProbeState $unselectedPlacement.fixedVolumesWithLetters.outsideWindowsAndPlannedData 1 'a different reported volume is not approval'
  Assert-ProbeState $unselectedPlacement.witness.selection 'not_selected' 'no destination inferred'
  Assert-ProbeState $unselectedPlacement.plannedDirectories.archiveVault.observedScope 'existing_ancestor_only' 'planned data is not established'
  $different = Compare-NativeRecoveryVolumes $volumeRows[-1].DeviceID @($volumeRows[0].DeviceID)
  Assert-ProbeState $different 'different_from_planned_volumes' 'distinct logical volume comparison'

  $missingWitness = Get-NativeJournalRecoveryPlacement $witnessRoot
  Assert-ProbeState $missingWitness.witness.volumeRelation 'unverified' 'a missing witness is not on a verified volume'
  if (Test-Path -LiteralPath $witnessRoot) { throw 'Placement report created a witness directory.' }
  $null = New-OwnedJournalDirectory $witnessRoot
  $null = New-OwnedJournalDirectory $witnessControl
  $onlyControl = Get-NativeJournalRecoveryPlacement $witnessRoot
  Assert-ProbeState $onlyControl.witness.volumeRelation 'unverified' 'the exact key destination is required'
  Assert-ProbeState $onlyControl.witness.directories.key.observedScope 'existing_ancestor_only' 'missing key remains ancestor evidence'
  $null = New-OwnedJournalDirectory $witnessKey
  $shared = Get-NativeJournalRecoveryPlacement $witnessRoot
  Assert-ProbeState $shared.witness.volumeRelation 'shares_planned_volume' 'siblings are not separate volumes'
  Assert-ProbeState $shared.witness.directories.control.privateAcl 'private_inheritable_acl_observed' 'witness ACL checked'
  Assert-ProbeState $shared.independentBackupAndSyncCoverage 'not_verified' 'copy policy is not implied by ACL or volume'
  Assert-ProbeState $shared.journalActivationEvaluated $false 'not an activation decision'
  foreach ($unsafe in @($workspaceFixture, $private, (Join-Path $private 'other'), $link)) {
    $refused = Get-NativeJournalRecoveryPlacement $unsafe
    Assert-ProbeState $refused.witness.selection 'refused_scope' 'overlap or redirect refused'
    Assert-ProbeState $refused.witness.volumeRelation 'not_assessed' 'refusal is not placement evidence'
  }
  $volumeRows[-1].DeviceID = $volumeRows[0].DeviceID
  $ambiguous = Get-NativeJournalRecoveryPlacement $witnessRoot
  Assert-ProbeState $ambiguous.fixedVolumesWithLetters.inventory 'unverified' 'duplicate volume identity refused'
  Assert-ProbeState $ambiguous.witness.volumeRelation 'unverified' 'ambiguous inventory cannot confirm a relation'
  $redacted = @($shared, $unselectedPlacement, $ambiguous) | ConvertTo-Json -Depth 8 -Compress
  if ($redacted -match 'native-host-metadata-fixture-|[A-Za-z]:\\|Volume\{') { throw 'Placement exposed a path or device identity.' }
} finally {
  if (Test-Path -LiteralPath $link) { [IO.Directory]::Delete($link) }
  if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) }
  foreach ($directory in @($witnessKey, $witnessControl, $witnessRoot, $ordinary, $private, $workspaceFixture)) {
    if ([IO.Directory]::Exists($directory)) { [IO.Directory]::Delete($directory) }
  }
}

'Native Windows journal metadata fixtures passed.'
