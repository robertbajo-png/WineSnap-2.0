param(
  [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Revision,
  [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ManifestSha256
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
function Require([bool]$Condition) { if (-not $Condition) { throw 'Staged package check failed.' } }
function Verify-Stage([string]$Package,[string]$Digest) {
  $response = & $pwsh -NoProfile -NonInteractive -File $verify -VerifyBundle $Package -ExpectedBundleSha256 $Digest
  if ($LASTEXITCODE -ne 0) { return $false }
  $receipt = $response | ConvertFrom-Json
  return ($receipt.verified -eq $true -and $receipt.revision -ceq $Revision -and $receipt.files -eq 8)
}

$root = Split-Path -Parent $PSScriptRoot
$output = Assert-OwnedJournalPath (Join-Path $root 'dist')
$target = Join-Path $output "dev11-job-bundle-$Revision"
$scratch = Join-Path $output ('dev11-job-bundle-check-' + [Guid]::NewGuid().ToString('N'))
$pwsh = (Get-Process -Id $PID).Path
$verify = Join-Path $PSScriptRoot 'run-owned-private-journal-job.ps1'
$report = [ordered]@{installed=$false; verified=$false; scratchCleaned=$false; phase='revision_bytes'}
$created = $false; $allowed = @()
try {
  Require (Verify-Stage $target $ManifestSha256)
  $manifest = Read-OwnedJournalFile (Join-Path $target 'manifest.json') 16KB
  $spec = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($manifest)) -AsHashtable
  $allowed = @(@($spec.files.path) + 'manifest.json' + 'scripts/lib/fixture-extra.txt' | ForEach-Object { [IO.Path]::GetFullPath((Join-Path $scratch $_)) })
  foreach ($record in $spec.files) {
    $blob = git -C $root rev-parse "${Revision}:$($record.path)"
    Require ($LASTEXITCODE -eq 0 -and $blob -cmatch '^[a-f0-9]{40}$')
    $object = git -C $root hash-object --no-filters -- (Join-Path $target $record.path)
    Require ($LASTEXITCODE -eq 0 -and $object -ceq $blob)
  }
  $report.allBytesMatchCommit = $true
  $entry = Join-Path $target 'scripts/run-owned-private-journal-job.ps1'
  $unexpected = & $pwsh -NoProfile -NonInteractive -File $entry
  Require ($LASTEXITCODE -eq 1 -and -not $unexpected)
  $report.stagedEntryRefusedNormalRun = $true

  $null = New-OwnedJournalDirectory $scratch
  $created = $true
  foreach ($dir in @('scripts','scripts/lib')) { $null = New-OwnedJournalDirectory (Join-Path $scratch $dir) }
  foreach ($record in $spec.files) { [IO.File]::Copy((Join-Path $target $record.path),(Join-Path $scratch $record.path),$false) }
  $scratchManifest = Join-Path $scratch 'manifest.json'
  [IO.File]::WriteAllBytes($scratchManifest,$manifest)
  Require (Verify-Stage $scratch $ManifestSha256)

  $report.phase = 'tamper_rejection'
  $worker = Join-Path $scratch 'scripts/owned-private-journal-job-worker.mjs'
  $original = [IO.File]::ReadAllBytes($worker)
  [IO.File]::WriteAllBytes($worker,[Text.Encoding]::UTF8.GetBytes('// synthetic modification'))
  Require (-not (Verify-Stage $scratch $ManifestSha256))
  [IO.File]::WriteAllBytes($worker,$original)
  $report.modifiedScriptRefused = $true
  [IO.File]::WriteAllBytes($scratchManifest,[byte[]]($manifest + 32))
  Require (-not (Verify-Stage $scratch $ManifestSha256))
  [IO.File]::WriteAllBytes($scratchManifest,$manifest)
  $report.modifiedManifestRefused = $true

  $extra = Join-Path $scratch 'scripts/lib/fixture-extra.txt'
  [IO.File]::WriteAllText($extra,'synthetic unexpected entry')
  Require (-not (Verify-Stage $scratch $ManifestSha256))
  [IO.File]::Delete((Assert-OwnedJournalPrivate $extra $false))
  $report.extraFileRefused = $true

  $report.phase = 'access_rejection'
  $directory = Get-Item -LiteralPath (Join-Path $scratch 'scripts/lib')
  $acl = Get-Acl -LiteralPath $directory.FullName
  $rule = [Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-32-545'),'Read','Allow')
  $acl.AddAccessRule($rule)
  [IO.FileSystemAclExtensions]::SetAccessControl($directory,$acl)
  try { Require (-not (Verify-Stage $scratch $ManifestSha256)) }
  finally { $acl.RemoveAccessRuleSpecific($rule); [IO.FileSystemAclExtensions]::SetAccessControl($directory,$acl) }
  $report.broaderAclRefused = $true
  Require (Verify-Stage $scratch $ManifestSha256)
  Require (Verify-Stage $target $ManifestSha256)
  $report.phase = 'done'; $report.verified = $true
} catch {
  $report.errorType = $_.Exception.GetType().Name
  $report.failureLine = $_.InvocationInfo.ScriptLineNumber
  $report.failureFrames = @($_.ScriptStackTrace -split '\r?\n' | ForEach-Object { if ($_ -match ': line (\d+)$') { [int]$Matches[1] } })
} finally {
  if ($created) {
    try {
      foreach ($dir in @((Join-Path $scratch 'scripts/lib'),(Join-Path $scratch 'scripts'),$scratch)) {
        if (-not [IO.Directory]::Exists($dir)) { continue }
        $safe = Assert-OwnedJournalPrivate $dir $true
        foreach ($file in (Get-ChildItem -LiteralPath $safe -Force)) {
          Require ($file.FullName -cin $allowed -and -not $file.PSIsContainer)
          [IO.File]::Delete((Assert-OwnedJournalPrivate $file.FullName $false))
        }
        [IO.Directory]::Delete($safe)
      }
    } catch { $report.cleanupError = $_.Exception.GetType().Name }
  }
  $report.scratchCleaned = -not [IO.Directory]::Exists($scratch)
}
$report | ConvertTo-Json -Compress
if (-not $report.verified -or -not $report.scratchCleaned) { exit 1 }
