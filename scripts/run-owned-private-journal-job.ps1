[CmdletBinding(DefaultParameterSetName='Run')]
param(
  [Parameter(Mandatory, ParameterSetName='Verify')][string]$VerifyBundle,
  [Parameter(Mandatory, ParameterSetName='Verify')][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedBundleSha256
)
$ErrorActionPreference = 'Stop'
$jobSources = @(
  'scripts/run-owned-private-journal-job.ps1',
  'scripts/owned-private-journal-job-worker.mjs',
  'scripts/lib/owned-private-journal-job.ps1',
  'scripts/lib/owned-private-journal-vault.ps1',
  'scripts/lib/owned-private-journal-operator.mjs',
  'scripts/lib/owned-private-journal-psql.mjs',
  'scripts/lib/owned-backend.mjs',
  'scripts/lib/owned-process-input.mjs'
)

# This bootstrap runs before any script can be imported from the package.
function Assert-JobLocation([string]$Path, [bool]$Directory) {
  if (-not $IsWindows -or -not [IO.Path]::IsPathFullyQualified($Path)) { throw 'Private job path refused.' }
  $full = [IO.Path]::GetFullPath($Path)
  $drive = [IO.Path]::GetPathRoot($full)
  if ($full -notmatch '^[A-Za-z]:\\' -or $full.Substring(2).Contains(':') -or
      $full -match '(?i)(^|[\\/])OneDrive[^\\/]*([\\/]|$)' -or [IO.DriveInfo]::new($drive).DriveType -ne 'Fixed') {
    throw 'Private job path refused.'
  }
  foreach ($name in @('OneDrive','OneDriveConsumer','OneDriveCommercial')) {
    $configured = [Environment]::GetEnvironmentVariable($name)
    if ($configured -and [IO.Path]::IsPathFullyQualified($configured)) {
      $sync = [IO.Path]::GetFullPath($configured).TrimEnd('\','/')
      if ($full.Equals($sync,[StringComparison]::OrdinalIgnoreCase) -or $full.StartsWith($sync+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Synced job location refused.' }
    }
  }
  for ($p=$full; $p -ne $drive; $p=[IO.Path]::GetDirectoryName($p)) {
    if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected job location refused.' }
  }
  $item = Get-Item -LiteralPath $full -Force
  if ($item.PSIsContainer -ne $Directory -or $item.LinkType) { throw 'Unexpected job item.' }
  $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl = Get-Acl -LiteralPath $full
  if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $owner.Value -or
      ($Directory -and -not $acl.AreAccessRulesProtected)) { throw 'Private job ownership required.' }
  foreach ($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
    if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin @($owner.Value,'S-1-5-18')) { throw 'Job access is too broad.' }
  }
  return $full
}

function Open-JobFile([string]$Path, [int]$Limit) {
  $safe = Assert-JobLocation $Path $false
  $file = [IO.File]::Open($safe,'Open','Read','Read')
  if ($file.Length -lt 1 -or $file.Length -gt $Limit) { $file.Dispose(); throw 'Job file size refused.' }
  return $file
}

function Read-JobFile($File) {
  $bytes = [byte[]]::new([int]$File.Length)
  $File.ReadExactly($bytes,0,$bytes.Length)
  return ,$bytes
}

function Lock-JobBundle([string]$Root, [string]$Digest) {
  if ($Digest -cnotmatch '^[a-f0-9]{64}$') { throw 'Job package not enrolled.' }
  $package = Assert-JobLocation $Root $true
  $handles = [Collections.Generic.List[IO.FileStream]]::new()
  $complete = $false
  try {
    $expected = @{
      '' = @('manifest.json','scripts')
      'scripts' = @('run-owned-private-journal-job.ps1','owned-private-journal-job-worker.mjs','lib')
      'scripts/lib' = @($jobSources | Where-Object { $_.StartsWith('scripts/lib/') } | ForEach-Object { [IO.Path]::GetFileName($_) })
    }
    foreach ($dir in @('','scripts','scripts/lib')) {
      $path = if ($dir) { Assert-JobLocation (Join-Path $package $dir) $true } else { $package }
      $actual = @(Get-ChildItem -LiteralPath $path -Force | Select-Object -First 20 -ExpandProperty Name)
      if (Compare-Object -CaseSensitive -ReferenceObject $expected[$dir] -DifferenceObject $actual) { throw 'Unexpected job package inventory.' }
    }
    $manifest = Open-JobFile (Join-Path $package 'manifest.json') 16KB
    $handles.Add($manifest)
    $bytes = Read-JobFile $manifest
    if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant() -cne $Digest) { throw 'Job package manifest changed.' }
    $spec = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes)) -AsHashtable -Depth 5
    if ($spec.Count -ne 3 -or $spec.version -ne 1 -or $spec.revision -cnotmatch '^[a-f0-9]{40}$' -or $spec.files.Count -ne $jobSources.Count) { throw 'Invalid job package manifest.' }
    for ($i=0; $i -lt $jobSources.Count; $i++) {
      $record = $spec.files[$i]
      if ($record.Count -ne 2 -or $record.path -cne $jobSources[$i] -or $record.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid job package entry.' }
      $file = Open-JobFile (Join-Path $package $record.path) 128KB
      $handles.Add($file)
      if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($file)).ToLowerInvariant() -cne $record.sha256) { throw 'Job package file changed.' }
    }
    $complete = $true
    return @{ handles=$handles; revision=$spec.revision }
  } finally {
    if (-not $complete) { foreach ($file in $handles) { $file.Dispose() } }
  }
}

$enrollment = $null; $bundle = $null
try {
  if ($PSCmdlet.ParameterSetName -eq 'Verify') {
    # No imports, enrollment, Docker, or execution in this verification mode.
    $bundle = Lock-JobBundle $VerifyBundle $ExpectedBundleSha256
    [Console]::WriteLine((@{verified=$true; revision=$bundle.revision; files=$jobSources.Count} | ConvertTo-Json -Compress))
    exit 0
  }
  $runtime = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'WineSnapOwned'
  $root = Join-Path $runtime 'dev11-retention'
  $binary = Join-Path $root 'bin'
  $entry = [IO.Path]::GetFullPath((Join-Path $binary 'scripts/run-owned-private-journal-job.ps1'))
  if (-not $IsWindows -or -not $PSCommandPath.Equals($entry,[StringComparison]::OrdinalIgnoreCase)) { throw 'Uninstalled private journal job refused.' }
  $null = Assert-JobLocation $runtime $true
  $null = Assert-JobLocation $root $true
  $enrollment = Open-JobFile (Join-Path $root 'enrollment.dpapi') 8KB
  $entropy = [Text.Encoding]::UTF8.GetBytes('WineSnap:DEV-11:retention-job:v1')
  $plain = [Security.Cryptography.ProtectedData]::Unprotect((Read-JobFile $enrollment),$entropy,'CurrentUser')
  try {
    $bound = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($plain)) -AsHashtable -Depth 6
    if ($bound.version -ne 1 -or $bound.pin.mode -cne 'owned') { throw 'Owned job enrollment required.' }
    $bundle = Lock-JobBundle $binary $bound.bundleSha256
  } finally { [Array]::Clear($plain,0,$plain.Length) }
  . (Join-Path $PSScriptRoot 'lib/owned-private-journal-job.ps1')
  $job = Invoke-OwnedJournalScheduledRun $root
  if ($job.completed -and $job.healthPublished) { exit 0 }
} catch { } finally {
  if ($enrollment) { $enrollment.Dispose() }
  if ($bundle) { foreach ($file in $bundle.handles) { $file.Dispose() } }
}
# Never print enrollment, paths or backend errors.
exit 1
