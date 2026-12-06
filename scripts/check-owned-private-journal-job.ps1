param(
  [ValidateSet('Setup','Tick','HideAnchor','ReturnAnchor','Cleanup')][string]$Action,
  [ValidatePattern('^[a-f0-9]{32}$')][string]$Fixture,
  [ValidatePattern('^[a-f0-9]{40}$')][string]$BundleRevision,
  [ValidatePattern('^[a-f0-9]{64}$')][string]$ManifestSha256
)
$ErrorActionPreference = 'Stop'
$WarningPreference = 'SilentlyContinue'
if (-not $IsWindows -or -not $Fixture -or -not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected) { exit 1 }
if ([bool]$BundleRevision -ne [bool]$ManifestSha256) { exit 1 }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-job.ps1')

function Require([bool]$Value) { if (-not $Value) { throw 'Isolated retention job assertion failed.' } }
function Timespan([string]$Value) { return [Xml.XmlConvert]::ToTimeSpan($Value) }
$report = [ordered]@{synthetic=$true; completed=$false; phase='fixture_path'}
$folder = Assert-OwnedJournalPath (Join-Path (Split-Path -Parent $PSScriptRoot) ('dist\journal-job-' + $Fixture))
$vault = Join-Path $folder 'vault'
$archives = Join-Path $vault 'archives'
$anchor = Join-Path $vault 'anchor.dpapi'
$held = Join-Path $folder 'held-anchor.dpapi'

try {
  switch ($Action) {
    'Setup' {
      $report.phase = 'isolated_enrollment'
      $line = [Console]::ReadLine()
      Require ($line -and $line.Length -lt 8192)
      $request = ConvertFrom-Json -InputObject $line -AsHashtable -Depth 6
      Require ($request.pin.mode -ceq 'fixture' -and $request.pin.backendId -cmatch '^([a-f0-9]{16})\1$')
      $node = Assert-OwnedJournalPath $request.node
      [void][IO.Directory]::CreateDirectory((Assert-OwnedJournalPath ([IO.Path]::GetDirectoryName($folder))))
      $null = New-OwnedJournalDirectory $folder
      Initialize-OwnedJournalVault $vault $request.pin.journalId
      $binding = @{ version=1; node=$node; nodeSha256=(Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash.ToLowerInvariant(); pin=$request.pin }
      $plain = [Text.Encoding]::UTF8.GetBytes(($binding | ConvertTo-Json -Depth 5 -Compress))
      try { Write-OwnedJournalCipher (Join-Path $folder 'enrollment.dpapi') ([Security.Cryptography.ProtectedData]::Protect($plain, $script:JournalJobEntropy, 'CurrentUser')) }
      finally { [Array]::Clear($plain, 0, $plain.Length) }
      $report.phase = 'task_definition_without_register'
      $entry = Join-Path $PSScriptRoot 'run-owned-private-journal-job.ps1'
      $def = New-OwnedJournalTaskDefinition $entry ([DateTime]::Now.AddHours(1))
      Require ($def.Actions.Count -eq 1 -and $def.Actions[0].Execute -ceq (Get-Process -Id $PID).Path -and
        $def.Actions[0].Arguments.EndsWith('"' + $entry + '"') -and $def.Actions[0].Arguments.Contains('-WindowStyle Hidden'))
      $user = $def.Principal.UserId
      $sid = if ($user -match '^S-1-') { $user } else { ([Security.Principal.NTAccount]::new($user)).Translate([Security.Principal.SecurityIdentifier]).Value }
      Require ($sid -ceq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -and
        [string]$def.Principal.RunLevel -in @('Limited','0') -and [string]$def.Principal.LogonType -in @('Interactive','3') -and
        $def.Triggers.Count -eq 2 -and $def.Triggers[0].CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger')
      Require ($def.Settings.StartWhenAvailable -eq $true -and [string]$def.Settings.MultipleInstances -in @('IgnoreNew','2') -and
        $def.Settings.RestartCount -eq 3 -and (Timespan $def.Settings.RestartInterval) -eq [TimeSpan]::FromMinutes(10) -and
        (Timespan $def.Settings.ExecutionTimeLimit) -eq [TimeSpan]::FromMinutes(4) -and
        (Timespan $def.Triggers[1].Repetition.Interval) -eq [TimeSpan]::FromHours(1))
      $report.nativeTaskDefinitionVerified = $true
    }
    'Tick' {
      $report.phase = 'maintenance'
      if ($BundleRevision) {
        $report.phase = 'verified_staged_worker'
        $parent = Split-Path -Parent $PSScriptRoot
        $package = Assert-OwnedJournalPath (Join-Path $parent "dist/dev11-job-bundle-$BundleRevision")
        $trusted = Join-Path $PSScriptRoot 'run-owned-private-journal-job.ps1'
        $receipt = & (Get-Process -Id $PID).Path -NoProfile -NonInteractive -File $trusted -VerifyBundle $package -ExpectedBundleSha256 $ManifestSha256
        Require ($LASTEXITCODE -eq 0 -and $receipt)
        $checked = $receipt | ConvertFrom-Json
        Require ($checked.verified -eq $true -and $checked.revision -ceq $BundleRevision)
        . (Join-Path $package 'scripts/lib/owned-private-journal-job.ps1')
        Require ($script:JournalJobScripts -ceq [IO.Path]::GetFullPath((Join-Path $package 'scripts')))
        $report.stagedWorkerVerified = $true
        $report.phase = 'maintenance'
      }
      $result = Invoke-OwnedJournalScheduledRun $folder $true
      Require ($result.phase -cin @('vault','retire_files','expire_readings','capture','publish_health','done'))
      $report.tick = @{completed=[bool]$result.completed; healthPublished=[bool]$result.healthPublished;
        archiveWritten=[bool]$result.archiveWritten; prunedReadings=[int]$result.prunedReadings; phase=$result.phase}
    }
    'HideAnchor' {
      $null = Assert-OwnedJournalPrivate $folder $true
      [IO.File]::Move((Assert-OwnedJournalPrivate $anchor $false), $held)
    }
    'ReturnAnchor' {
      $null = Assert-OwnedJournalPrivate $vault $true
      [IO.File]::Move((Assert-OwnedJournalPrivate $held $false), $anchor)
    }
    'Cleanup' {
      foreach ($item in @($archives, $vault, $folder)) {
        if (-not [IO.Directory]::Exists($item)) { continue }
        $target = Assert-OwnedJournalPrivate $item $true
        Require ($target -ceq $folder -or $target.StartsWith($folder + '\', [StringComparison]::OrdinalIgnoreCase))
        foreach ($file in (Get-ChildItem -LiteralPath $target -Force)) {
          Require ($file.Name -cmatch '^(enrollment\.dpapi|anchor\.dpapi|held-anchor\.dpapi|operation\.lock|journal-\d{8}-\d{9}\.wsj|pending-[a-f0-9]{32}\.sealed)$')
          [IO.File]::Delete((Assert-OwnedJournalPrivate $file.FullName $false))
        }
        [IO.Directory]::Delete($target)
      }
      $report.fixtureRemoved = -not [IO.Directory]::Exists($folder)
    }
  }
  $report.completed = $true
} catch {
  $report.failureType = $_.Exception.GetType().Name
  $report.failureFrames = @($_.ScriptStackTrace -split '\r?\n' | ForEach-Object { if ($_ -match ': line (\d+)$') { [int]$Matches[1] } })
}
[Console]::WriteLine(($report | ConvertTo-Json -Depth 4 -Compress))
if (-not $report.completed -or ($Action -eq 'Tick' -and -not $report.tick.completed)) { exit 1 }
