param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Revision)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
$root = Assert-OwnedJournalPath (Split-Path -Parent $PSScriptRoot)
$git = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source
$current = & $git -C $root rev-parse HEAD
if ($LASTEXITCODE -or $current -cne $Revision) { throw 'Use the exact reviewed checkout revision.' }
$dirty = & $git -C $root status --porcelain=v1 --untracked-files=normal
if ($LASTEXITCODE -or $dirty) { throw 'A clean checkout is required to stage this bundle.' }

$sources = @(
  'scripts/run-owned-private-journal-job.ps1',
  'scripts/owned-private-journal-job-worker.mjs',
  'scripts/lib/owned-private-journal-job.ps1',
  'scripts/lib/owned-private-journal-vault.ps1',
  'scripts/lib/owned-private-journal-operator.mjs',
  'scripts/lib/owned-private-journal-psql.mjs',
  'scripts/lib/owned-backend.mjs',
  'scripts/lib/owned-process-input.mjs'
)

function Get-JobBlob([string]$Path) {
  $start = [Diagnostics.ProcessStartInfo]::new($git)
  $start.WorkingDirectory = $root
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  foreach ($arg in @('cat-file','blob',"${Revision}:$Path")) { $start.ArgumentList.Add($arg) }
  $child = [Diagnostics.Process]::Start($start)
  $buffer = [IO.MemoryStream]::new()
  try {
    $copy = $child.StandardOutput.BaseStream.CopyToAsync($buffer)
    $null = $child.StandardError.ReadToEndAsync()
    if (-not $child.WaitForExit(15000)) { $child.Kill($true); $null = $child.WaitForExit(5000); throw 'Source blob read timed out.' }
    $null = $copy.WaitAsync([TimeSpan]::FromSeconds(3)).GetAwaiter().GetResult()
    if ($child.ExitCode -ne 0 -or $buffer.Length -lt 1 -or $buffer.Length -gt 128KB) { throw 'Unexpected source blob.' }
    return ,$buffer.ToArray()
  } finally { $child.Dispose(); $buffer.Dispose() }
}

$output = Assert-OwnedJournalPath (Join-Path $root 'dist')
[void][IO.Directory]::CreateDirectory($output)
$destination = Assert-OwnedJournalPath (Join-Path $output "dev11-job-bundle-$Revision")
if (Test-Path -LiteralPath $destination) { throw 'Existing staged bundles are never replaced.' }
$scratch = Join-Path $output ('dev11-job-stage-' + [Guid]::NewGuid().ToString('N'))
$created = $false
try {
  $null = New-OwnedJournalDirectory $scratch
  $created = $true
  $null = New-OwnedJournalDirectory (Join-Path $scratch 'scripts')
  $null = New-OwnedJournalDirectory (Join-Path $scratch 'scripts/lib')
  $entries = foreach ($path in $sources) {
    $blob = Get-JobBlob $path
    [IO.File]::WriteAllBytes((Join-Path $scratch $path), $blob)
    [ordered]@{path=$path; sha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($blob)).ToLowerInvariant()}
  }
  $manifest = [ordered]@{version=1; revision=$Revision; files=@($entries)} | ConvertTo-Json -Depth 4 -Compress
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes($manifest)
  $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
  [IO.File]::WriteAllBytes((Join-Path $scratch 'manifest.json'),$bytes)
  $pwsh = (Get-Process -Id $PID).Path
  $result = & $pwsh -NoProfile -NonInteractive -File (Join-Path $PSScriptRoot 'run-owned-private-journal-job.ps1') -VerifyBundle $scratch -ExpectedBundleSha256 $digest
  if ($LASTEXITCODE -or -not $result) { throw 'Staged job bundle verification failed.' }
  $receipt = $result | ConvertFrom-Json
  if ($receipt.verified -ne $true -or $receipt.revision -cne $Revision -or $receipt.files -ne $sources.Count) { throw 'Unexpected staging receipt.' }
  $safeScratch = Assert-OwnedJournalPrivate $scratch $true
  [IO.Directory]::Move($safeScratch,$destination)
  $created = $false
  @{staged=$true; revision=$Revision; manifestSha256=$digest; files=$sources.Count; installed=$false} | ConvertTo-Json -Compress
} finally {
  if ($created) {
    $allowedFiles = @($sources + 'manifest.json' | ForEach-Object { [IO.Path]::GetFullPath((Join-Path $scratch $_)) })
    foreach ($dir in @((Join-Path $scratch 'scripts/lib'),(Join-Path $scratch 'scripts'),$scratch)) {
      if (-not [IO.Directory]::Exists($dir)) { continue }
      $checked = Assert-OwnedJournalPrivate $dir $true
      foreach ($file in (Get-ChildItem -LiteralPath $checked -Force)) {
        if ($file.FullName -cnotin $allowedFiles -or $file.PSIsContainer) { throw 'Unexpected staging item preserved.' }
        [IO.File]::Delete((Assert-OwnedJournalPrivate $file.FullName $false))
      }
      [IO.Directory]::Delete($checked)
    }
  }
}
