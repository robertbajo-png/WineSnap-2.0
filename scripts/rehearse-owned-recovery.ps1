param([ValidatePattern('^owned-\d{8}-\d{9}\.dpapi$')][string]$BackupFile)
$ErrorActionPreference='Stop'
if(-not $IsWindows){throw 'PowerShell 7 on Windows is required.'}
. (Join-Path $PSScriptRoot 'lib/owned-windows-runtime.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-restore-process.ps1')
$directory=Get-OwnedRuntimeDirectory
$backups=Join-Path $directory 'backups'
$id=[guid]::NewGuid().ToString('N').Substring(0,16)
$report=[ordered]@{project='winesnap-owned-local';completed=$false;productionTouched=$false;hostedTestTouched=$false;cleanupCompleted=$false;cleanupInventoryVerified=$false;portableRecoveryVerified=$false}
$plain=$null;$phase='private_archive'
$operationLock=$null
$acquired=$false
function Assert-Private([string]$Path,[switch]$AllowInherited) {
  $item=Get-Item -LiteralPath $Path -Force
  if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected private archive refused.'}
  $acl=Get-Acl -LiteralPath $Path
  if(-not $AllowInherited -and -not $acl.AreAccessRulesProtected){throw 'Private archive permissions required.'}
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  foreach($rule in $acl.Access){
    $sid=$rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
    if($rule.AccessControlType -eq 'Allow' -and $sid -notin @($owner,'S-1-5-18')){throw 'Archive readable by another account.'}
  }
}
try {
  $operationLock=Open-OwnedRuntimeLock -Name operation -WaitMs 120000
  $acquired=[bool]$operationLock
  if(-not $acquired){$report.skipped='operation_already_running';throw 'Owned operation is already running.'}
  Assert-Private $directory;Assert-Private $backups
  if(-not $BackupFile){$BackupFile=(Get-ChildItem -LiteralPath $backups -File | Where-Object {$_.Name -match '^owned-\d{8}-\d{9}\.dpapi$'} | Sort-Object Name -Descending | Select-Object -First 1).Name}
  if(-not $BackupFile){throw 'No owned archive exists.'}
  $file=Join-Path $backups $BackupFile
  Assert-Private $file -AllowInherited
  $item=Get-Item -LiteralPath $file -Force
  if($item.Length -gt 130MB -or $item.Length -lt 1){throw 'Unexpected archive size.'}
  $encrypted=[IO.File]::ReadAllBytes($file)
  $archiveHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($encrypted)).ToLowerInvariant()
  $plain=[Security.Cryptography.ProtectedData]::Unprotect($encrypted,$null,'CurrentUser')
  $encrypted=$null
  $phase='isolated_restore'
  $restored=Invoke-OwnedIsolatedRestore -Plain $plain -Run $id
  foreach($property in $restored.PSObject.Properties){$report[$property.Name]=$property.Value}
  $report.backupFile=$BackupFile
  $report.backupArchiveSha256=$archiveHash
} catch {
  $report.completed=$false
  if(-not $report.failure){$report.failure='owned_restore_not_accepted'}
  if(-not $report.phase){$report.phase=$phase}
} finally {
  if($plain){[Array]::Clear($plain,0,$plain.Length)}
  if($acquired){
    $report.cleanupInventoryVerified=$false
    $report.cleanupCompleted=$false
    try {
      $cleanup=Complete-OwnedIsolatedRestoreCleanup -Run $id
      $report.cleanupInventoryVerified=$cleanup.cleanupInventoryVerified
      $report.cleanupCompleted=$cleanup.cleanupCompleted
    } catch { $report.cleanupCompleted=$false }
    if(-not $report.cleanupCompleted){
      $report.completed=$false
      if(-not $report.failure){$report.failure='owned_restore_cleanup_not_verified'}
    }
    $report.checkedAt=[DateTime]::UtcNow.ToString('o')
    $report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $directory 'restore-status.json') -Encoding utf8
  }
  if($operationLock){$operationLock.Dispose()}
}
$report | ConvertTo-Json -Depth 8
if(-not $report.completed -and -not $report.skipped){exit 1}
exit 0
