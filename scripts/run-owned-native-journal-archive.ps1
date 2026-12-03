$ErrorActionPreference = 'Stop'

function Read-NativeJournalFrame([int]$Limit) {
  $line = [Console]::ReadLine()
  if (-not $line -or $line.Length -gt $Limit) { throw 'Private archive frame refused.' }
  return ConvertFrom-Json -InputObject $line -AsHashtable -Depth 5
}

function Send-NativeJournalFrame($Frame) {
  [Console]::WriteLine(($Frame | ConvertTo-Json -Compress -Depth 5))
}

try {
  if (-not $IsWindows -or $args.Count -or -not [Console]::IsInputRedirected -or
    -not [Console]::IsOutputRedirected -or -not [Console]::IsErrorRedirected -or
    $env:DOTNET_EnableDiagnostics -cne '0' -or $env:POWERSHELL_TELEMETRY_OPTOUT -cne '1') { exit 1 }
  . (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-wer.ps1')
  . (Join-Path $PSScriptRoot 'lib/owned-native-journal-copy-scope.ps1')
  Enter-NativeJournalWerScope
  $request = Read-NativeJournalFrame 4096
  if ($request.Count -ne 5 -or $request.protocol -cne 'winesnap-native-archive-v2' -or
    $request.root -isnot [string] -or $request.installation -isnot [string]) { exit 1 }
  $null = Assert-OwnedNativeJournalCopyDirectory $request.root
  $null = Assert-OwnedNativeJournalCopyDirectory (Join-Path $request.root 'archives')

  if ($request.action -ceq 'tick' -and $request.Contains('prunedReadings')) {
    $prune = {
      if ($null -eq $request.prunedReadings) { throw 'Native journal unavailable.' }
      return $request.prunedReadings
    }
    $capture = {
      Send-NativeJournalFrame @{ request='capture' }
      $frame = Read-NativeJournalFrame 360KB
      if ($frame.Count -eq 1 -and $frame.deferred -is [bool] -and $frame.deferred) { return }
      if ($frame.Count -ne 1 -or $frame.bytes -isnot [string]) { throw 'Native capture refused.' }
      return ,([Convert]::FromBase64String($frame.bytes))
    }
    $report = Invoke-OwnedJournalMaintenance $request.root $request.installation $prune $capture -Native
    Send-NativeJournalFrame @{ report=$report }
  } elseif ($request.action -ceq 'read' -and $request.archive -is [string]) {
    $entry = $null; $vault = $null
    try {
      $vault = Open-OwnedJournalVault $request.root $request.installation -Native
      $entry = Read-OwnedJournalRestorableEntry $vault $request.archive
      Send-NativeJournalFrame @{ bytes=[Convert]::ToBase64String($entry.Bytes) }
    } finally {
      if ($entry) { [Array]::Clear($entry.Bytes, 0, $entry.Bytes.Length) }
      Close-OwnedJournalVault $vault
    }
  } else { exit 1 }
} catch { exit 1 }
