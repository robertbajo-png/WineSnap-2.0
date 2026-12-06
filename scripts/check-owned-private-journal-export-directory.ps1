param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
. (Join-Path $PSScriptRoot 'lib/owned-native-journal-copy-scope.ps1')

try {
  $null = Assert-OwnedNativeJournalCopyDirectory $Directory
  'private_journal_export_path_verified'
} catch { exit 1 }
