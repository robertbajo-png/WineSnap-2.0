$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Synthetic Windows fixture only.' }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')

$program = @'
const { basename } = require('node:path');
const { existsSync, readFileSync, writeSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const mode = process.argv[1];
const path = 'trial.sqlite';
if (process.platform !== 'win32' || !/^journal-native-[a-f0-9]{32}$/.test(basename(process.cwd()))) process.exit(1);
if (mode === 'write') {
  if ([path, path + '-wal', path + '-shm'].some((file) => existsSync(file))) process.exit(1);
  const raw = readFileSync(0, 'utf8');
  if (raw.length > 4096) process.exit(1);
  const input = JSON.parse(raw);
  const envelopes = [input.saved, input.pending].map((value) => {
    if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error('Invalid fixture input');
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length <= 28 || bytes.length > 1024 || bytes.toString('base64') !== value) throw new Error('Invalid fixture size');
    return bytes;
  });
  const db = new DatabaseSync(path);
  if (db.prepare('PRAGMA journal_mode = WAL').get().journal_mode !== 'wal') process.exit(1);
  db.exec('PRAGMA synchronous = FULL; PRAGMA wal_autocheckpoint = 0; PRAGMA temp_store = MEMORY;');
  db.exec('CREATE TABLE fixture (id INTEGER PRIMARY KEY, envelope BLOB NOT NULL) STRICT');
  const insert = db.prepare('INSERT INTO fixture (id, envelope) VALUES (?, ?)');
  db.exec('BEGIN IMMEDIATE');
  insert.run(1, envelopes[0]);
  db.exec('COMMIT');
  db.exec('BEGIN IMMEDIATE');
  insert.run(2, envelopes[1]);
  // Deliberately leave the connection and the second transaction open.
  writeSync(1, 'fixture_wal_ready');
  process.exit(67);
}
if (mode !== 'read' || !existsSync(path)) process.exit(1);
const db = new DatabaseSync(path, { readOnly: true });
const rows = db.prepare('SELECT id, envelope FROM fixture ORDER BY id').all();
db.close();
if (rows.length !== 1 || rows[0].id !== 1) process.exit(1);
writeSync(1, JSON.stringify({ envelope: Buffer.from(rows[0].envelope).toString('base64'), sqlite: process.versions.sqlite }));
'@

function Require([bool]$Condition) { if (-not $Condition) { throw 'Native journal fixture assertion failed.' } }

function Invoke-NativeFixture([string]$Mode, [string]$InputJson, [int]$ExpectedExit) {
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = $node
  $start.WorkingDirectory = Assert-OwnedJournalPrivate $sandbox $true
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  $start.Environment.Clear()
  foreach ($name in @('SystemRoot','windir','USERPROFILE','LOCALAPPDATA','TEMP','TMP')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $start.Environment[$name] = $value }
  }
  foreach ($part in @('-e',$program,$Mode)) { $start.ArgumentList.Add($part) }
  $child = [Diagnostics.Process]::Start($start)
  try {
    $stdout = $child.StandardOutput.ReadToEndAsync(); $stderr = $child.StandardError.ReadToEndAsync()
    if ($InputJson) { $child.StandardInput.WriteLine($InputJson) }
    $child.StandardInput.Close()
    if (-not $child.WaitForExit(15000)) { throw 'Synthetic SQLite process timed out.' }
    $null = $stderr.GetAwaiter().GetResult()
    $result = $stdout.GetAwaiter().GetResult()
    Require ($child.ExitCode -eq $ExpectedExit -and $result.Length -lt 4096)
    return $result
  } finally {
    if (-not $child.HasExited) { $child.Kill(); $child.WaitForExit() }
    $child.Dispose()
  }
}

$report = [ordered]@{ synthetic=$true; installedAppTouched=$false; completed=$false; cleanupCompleted=$false; phase='setup' }
$created = $false; $vault = $null; $plain = $null; $pending = $null; $opened = $null
try {
  $parent = Assert-OwnedJournalPath (Join-Path $env:LOCALAPPDATA 'WineSnapHosting')
  $node = Assert-OwnedJournalPath (Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe')
  Require ([IO.Directory]::Exists($parent) -and [IO.File]::Exists($node))
  $sandbox = New-OwnedJournalDirectory (Join-Path $parent ('journal-native-' + [guid]::NewGuid().ToString('N')))
  $created = $true
  $vaultRoot = Join-Path $sandbox 'test-key'
  $installation = [guid]::NewGuid().ToString()
  Initialize-OwnedJournalVault $vaultRoot $installation
  $vault = Open-OwnedJournalVault $vaultRoot $installation
  $marker = 'synthetic-saved-' + [guid]::NewGuid().ToString('N')
  $pendingMarker = 'synthetic-pending-' + [guid]::NewGuid().ToString('N')
  $plain = [Text.Encoding]::UTF8.GetBytes((@{ fixture=$marker; method='blood'; unit='mmol/L'; value='1.234'; at='2026-12-03T10:01:03+01:00' } | ConvertTo-Json -Compress))
  $pending = [Text.Encoding]::UTF8.GetBytes((@{ fixture=$pendingMarker; method='breath'; unit='ppm'; value='4.23'; at='2026-12-03T10:01:04+01:00' } | ConvertTo-Json -Compress))
  [byte[]]$sealed = Protect-OwnedJournalBytes $vault $plain
  [byte[]]$sealedPending = Protect-OwnedJournalBytes $vault $pending
  Close-OwnedJournalVault $vault; $vault = $null

  $report.phase = 'write_and_interrupt'
  $work = @{saved=[Convert]::ToBase64String($sealed); pending=[Convert]::ToBase64String($sealedPending)} | ConvertTo-Json -Compress
  Require ((Invoke-NativeFixture 'write' $work 67) -ceq 'fixture_wal_ready')
  $report.phase = 'disk_evidence'
  $wal = [Text.Encoding]::Latin1.GetString((Read-OwnedJournalFile (Join-Path $sandbox 'trial.sqlite-wal') 256KB))
  Require ($wal.Contains([Text.Encoding]::Latin1.GetString($sealed), [StringComparison]::Ordinal))
  foreach ($name in @('trial.sqlite','trial.sqlite-wal','trial.sqlite-shm')) {
    $path = Join-Path $sandbox $name
    if ($name -eq 'trial.sqlite-shm' -and -not [IO.File]::Exists($path)) { continue }
    $observed = [Text.Encoding]::Latin1.GetString((Read-OwnedJournalFile $path 256KB))
    Require (-not $observed.Contains($marker, [StringComparison]::Ordinal) -and
      -not $observed.Contains($pendingMarker, [StringComparison]::Ordinal))
  }
  $report.privateFilesAndSealedWalVerified = $true

  $report.phase = 'reopen'
  $reply = (Invoke-NativeFixture 'read' '' 0) | ConvertFrom-Json -ErrorAction Stop
  Require ($reply.envelope -ceq [Convert]::ToBase64String($sealed) -and $reply.sqlite -cmatch '^\d+\.\d+\.\d+$')
  $vault = Open-OwnedJournalVault $vaultRoot $installation
  [byte[]]$opened = Unprotect-OwnedJournalBytes $vault ([Convert]::FromBase64String($reply.envelope))
  Require ([Convert]::ToBase64String($opened) -ceq [Convert]::ToBase64String($plain))
  $report.committedRoundTripAndUncommittedAbsent = $true
  $report.sqlite = $reply.sqlite
  $report.completed = $true
  $report.phase = 'complete'
} catch {
  $report.completed = $false
} finally {
  Close-OwnedJournalVault $vault
  foreach ($bytes in @($plain,$pending,$opened)) { if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) } }
  if ($created) {
    try {
      $target = Assert-OwnedJournalPrivate $sandbox $true
      Require ([IO.Path]::GetDirectoryName($target) -ieq $parent -and
        [IO.Path]::GetFileName($target) -cmatch '^journal-native-[a-f0-9]{32}$')
      Remove-Item -LiteralPath $target -Recurse -Force
      $report.cleanupCompleted = -not (Test-Path -LiteralPath $target)
    } catch { $report.cleanupCompleted = $false }
  }
}
$report | ConvertTo-Json -Compress
if (-not ($report.completed -and $report.cleanupCompleted)) { exit 1 }
