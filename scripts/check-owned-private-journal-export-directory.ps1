param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')

try {
  $target = Assert-OwnedJournalPrivate $Directory $true
  $sid = [Security.Principal.SecurityIdentifier]
  $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $acl = Get-Acl -LiteralPath $target
  $rules = @($acl.GetAccessRules($true, $true, $sid))
  $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
  $full = [Security.AccessControl.FileSystemRights]::FullControl
  foreach ($account in @($owner, 'S-1-5-18')) {
    $matches = @($rules | Where-Object {
      $_.IdentityReference.Value -ceq $account -and
      $_.AccessControlType -eq 'Allow' -and -not $_.IsInherited -and
      ($_.FileSystemRights -band $full) -eq $full -and
      $_.InheritanceFlags -eq $inherit -and $_.PropagationFlags -eq 'None'
    })
    if (-not $matches.Count) { throw 'Export directory does not inherit private file access.' }
  }
  'private_journal_export_path_verified'
} catch { exit 1 }
