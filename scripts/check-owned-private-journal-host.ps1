$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')

# Only provider metadata for the identified local volumes. Do not read protectors or settings.
function Get-LocalVolumeEvidence([string]$Mount) {
  $status = 'unknown'; $provider = 'unavailable'
  try {
    $volume = @(Get-CimInstance -Namespace 'root/CIMV2/Security/MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -Filter "DriveLetter = '$Mount'" -ErrorAction Stop)
    if ($volume.Count -eq 1) {
      $protection = Invoke-CimMethod -InputObject $volume[0] -MethodName GetProtectionStatus -ErrorAction Stop
      $conversion = Invoke-CimMethod -InputObject $volume[0] -MethodName GetConversionStatus -ErrorAction Stop
      if ($protection.ReturnValue -eq 0 -and $conversion.ReturnValue -eq 0) {
        $provider = 'BitLocker'
        if ($protection.ProtectionStatus -eq 1 -and $conversion.ConversionStatus -eq 1 -and $conversion.EncryptionPercentage -eq 100) { $status = 'protected' }
        elseif ($protection.ProtectionStatus -eq 0) { $status = 'not_protected' }
      }
    }
  } catch {
    if ($_.Exception.StatusCode -eq 'AccessDenied' -or $_.Exception -is [UnauthorizedAccessException]) { $provider = 'access_denied' }
  }
  return @{status=$status; evidence=$provider}
}

$locations = [ordered]@{
  windows = [Environment]::SystemDirectory
  project = (Split-Path -Parent $PSScriptRoot)
  userProfile = [Environment]::GetFolderPath('UserProfile')
}
$cache = @{}; $volumes = [ordered]@{}
foreach ($name in $locations.Keys) {
  try {
    $path = Assert-OwnedJournalPath $locations[$name]
    $mount = [IO.Path]::GetPathRoot($path).TrimEnd('\')
    if ($mount -cnotmatch '^[A-Za-z]:$') { throw 'Unexpected local volume.' }
    if (-not $cache.ContainsKey($mount)) { $cache[$mount] = Get-LocalVolumeEvidence $mount }
    $volumes[$name] = $cache[$mount]
  } catch { $volumes[$name] = @{status='unknown'; evidence='unresolved_local_path'} }
}
[ordered]@{
  readOnly=$true; localVolumeEvidence=$volumes; journalActivationEvaluated=$false
  dockerDatabaseBackingVolume='unverified'; walTempAndSwap='unverified'; syncAndSnapshotExclusion='unverified'
} | ConvertTo-Json -Depth 4 -Compress
