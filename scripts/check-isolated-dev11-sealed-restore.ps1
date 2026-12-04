param([Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{16}$')][string]$Run)
$ErrorActionPreference='Stop'
if(-not $IsWindows -or $args.Count -or -not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected){throw 'Expected synthetic input through private Windows pipes.'}
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-restore-process.ps1')
$directory=Join-Path (Split-Path -Parent $PSScriptRoot) "dist/dev11-sealed-restore-$Run"
$report=[ordered]@{synthetic=$true;completed=$false;cleanupCompleted=$false;archiveRemoved=$false;phase='fixture_input'}
$inputBuffer=[byte[]]::new(65536)
$stream=[IO.MemoryStream]::new()
$plain=$null;$decoded=$null;$sealed=$null;$file=$null
$created=$false;$attempted=$false
try {
  $inputStream=[Console]::OpenStandardInput()
  while(($count=$inputStream.Read($inputBuffer,0,$inputBuffer.Length)) -gt 0){
    if($stream.Length+$count -gt 32MB){throw 'Oversized synthetic archive.'}
    $stream.Write($inputBuffer,0,$count)
  }
  $plain=$stream.ToArray()
  $fixture=[Text.Encoding]::UTF8.GetString($plain) | ConvertFrom-Json -AsHashtable -Depth 30
  if($fixture.version -ne 2 -or $fixture.project -cne 'winesnap-owned-local' -or
    $fixture.configuration.installationId -cne ($Run+$Run) -or $fixture.writeQuiesced -ne $true){throw 'Archive does not belong to this isolated fixture.'}
  $fixture=$null
  $report.phase='seal_synthetic_archive'
  $directory=New-OwnedJournalDirectory $directory
  $created=$true
  $stamp=[DateTime]::UtcNow
  $report.backupFile='owned-'+$stamp.ToString('yyyyMMdd-HHmmssfff',[Globalization.CultureInfo]::InvariantCulture)+'.dpapi'
  $file=Join-Path $directory $report.backupFile
  $sealed=[Security.Cryptography.ProtectedData]::Protect($plain,$null,'CurrentUser')
  [IO.File]::WriteAllBytes($file,$sealed)
  [Array]::Clear($sealed,0,$sealed.Length)
  $sealed=Read-OwnedJournalFile $file 33MB
  $report.backupArchiveSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($sealed)).ToLowerInvariant()
  $decoded=[Security.Cryptography.ProtectedData]::Unprotect($sealed,$null,'CurrentUser')
  $plainHash=[Security.Cryptography.SHA256]::HashData($plain)
  if(-not [Security.Cryptography.CryptographicOperations]::FixedTimeEquals($plainHash,[Security.Cryptography.SHA256]::HashData($decoded))){throw 'Synthetic archive roundtrip failed.'}
  $report.encryptedRoundtripVerified=$true
  $report.backupCheckedAt=[DateTime]::UtcNow.ToString('o')
  [Array]::Clear($plain,0,$plain.Length);$plain=$null
  $report.phase='isolated_restore'
  $attempted=$true
  $report.restore=Invoke-OwnedIsolatedRestore -Plain $decoded -Run $Run
  $report.completed=$report.restore.completed -eq $true
} catch {
  $report.failureLine=$_.InvocationInfo.ScriptLineNumber
} finally {
  foreach($bytes in @($inputBuffer,$plain,$decoded,$sealed,$stream.GetBuffer())){
    if($bytes){[Array]::Clear($bytes,0,$bytes.Length)}
  }
  $stream.Dispose()
  if($attempted){
    try {
      $cleanup=Complete-OwnedIsolatedRestoreCleanup -Run $Run
      $report.cleanupInventoryVerified=$cleanup.cleanupInventoryVerified
      $report.cleanupCompleted=$cleanup.cleanupCompleted
    } catch { $report.cleanupCompleted=$false }
  }
  if($report.completed -and $report.cleanupCompleted){
    $report.phase='verify_sealed_archive_after_restore'
    $observed=$null
    try {
      $files=@(Get-ChildItem -LiteralPath (Assert-OwnedJournalPrivate $directory $true) -Force)
      if($files.Count -ne 1 -or $files[0].Name -cne $report.backupFile){throw 'Unexpected synthetic archive inventory.'}
      $observed=Read-OwnedJournalFile $file 33MB
      $report.observedArchiveNames=@($files[0].Name)
      $report.observedArchiveSha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($observed)).ToLowerInvariant()
      if($report.observedArchiveSha256 -cne $report.backupArchiveSha256){throw 'Synthetic archive changed after restore.'}
    } catch {
      $report.completed=$false
      $report.failureLine=$_.InvocationInfo.ScriptLineNumber
    } finally {if($observed){[Array]::Clear($observed,0,$observed.Length)}}
  }
  if($created){
    try {
      if($file -and (Test-Path -LiteralPath $file)){
        [IO.File]::Delete((Assert-OwnedJournalPrivate $file $false))
      }
      [IO.Directory]::Delete((Assert-OwnedJournalPrivate $directory $true))
      $report.archiveRemoved=$true
    } catch { $report.archiveRemoved=$false }
  }
  $report.restoredCheckedAt=[DateTime]::UtcNow.ToString('o')
  $report.completed=$report.completed -and $report.cleanupCompleted -and $report.archiveRemoved
  if($report.completed){$report.phase='complete'}
  $report | ConvertTo-Json -Compress -Depth 8
  if(-not $report.completed){exit 1}
}
