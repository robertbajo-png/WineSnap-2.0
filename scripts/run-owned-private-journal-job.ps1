$ErrorActionPreference = 'Stop'
try {
  if (-not $IsWindows -or $args.Count) { throw 'Private journal job invocation refused.' }
  $runtime = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'WineSnapOwned'
  $root = Join-Path $runtime 'dev11-retention'
  $binary = Join-Path $root 'bin'
  $entry = [IO.Path]::GetFullPath((Join-Path $binary 'scripts/run-owned-private-journal-job.ps1'))
  if (-not $PSCommandPath.Equals($entry, [StringComparison]::OrdinalIgnoreCase)) { throw 'Uninstalled private journal job refused.' }
  . (Join-Path $PSScriptRoot 'lib/owned-private-journal-job.ps1')
  $null = Assert-OwnedJournalPrivate $runtime $true
  $null = Assert-OwnedJournalPrivate $binary $true
  $null = Assert-OwnedJournalPrivate $entry $false
  $job = Invoke-OwnedJournalScheduledRun $root
  if ($job.completed -and $job.healthPublished) { exit 0 }
} catch { }
# Do not print transcripts, input/output, paths, identities or database errors.
exit 1
