param(
  [Parameter(Mandatory)][string]$Bundle,
  [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ManifestSha256,
  [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Revision,
  [string]$FixtureRoot,
  [string]$FixtureWitnessRoot,
  [string]$NodePath,
  [string]$NodeSha256,
  [string]$PowerShellSha256
)
$ErrorActionPreference = 'Stop'
# Only the trusted checkout launcher is run before the staged files are checked and locked.
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
$priorFiles = @('dev11-native-erasure.sql','host.mjs','lib/owned-private-journal-vault.ps1','run-owned-native-journal-archive.ps1')
$protectedFiles = @('dev11-native-erasure.sql','host.mjs','journal-wer.node','lib/owned-native-journal-wer.ps1','lib/owned-private-journal-vault.ps1','run-owned-native-journal-archive.ps1')
$copyCheckedFiles = @('dev11-native-erasure.sql','host.mjs','journal-wer.node','lib/owned-native-journal-copy-scope.ps1','lib/owned-native-journal-wer.ps1','lib/owned-private-journal-vault.ps1','run-owned-native-journal-archive.ps1')
$handles = [Collections.Generic.List[IO.FileStream]]::new()
$child = $null
$job = $null
function Lock-HostFile([string]$Path, [int]$Limit) {
  $safe = Assert-OwnedJournalPrivate $Path $false
  $stream = [IO.File]::Open($safe, 'Open', 'Read', 'Read')
  $handles.Add($stream)
  if ($stream.Length -lt 1 -or $stream.Length -gt $Limit) { throw 'Native package file size refused.' }
  return $stream
}
function HostDigest($Stream) {
  return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Stream)).ToLowerInvariant()
}
function Lock-HostExecutable([string]$Path, [string]$Name, [string]$ExpectedSha256) {
  $safe = Assert-OwnedJournalPath $Path
  if ([IO.Path]::GetFileName($safe) -ine $Name -or $ExpectedSha256 -cnotmatch '^[a-f0-9]{64}$') {
    throw 'Native host executable refused.'
  }
  $binary = [IO.File]::Open($safe, 'Open', 'Read', 'Read')
  $handles.Add($binary)
  if ((HostDigest $binary) -cne $ExpectedSha256) { throw 'Native host executable mismatch.' }
  return $safe
}
function Check-Inventory([string]$Path,[string[]]$Names) {
  $directory = Assert-OwnedJournalPrivate $Path $true
  $entries = @(Get-ChildItem -LiteralPath $directory -Force | Select-Object -First ($Names.Length + 1) -ExpandProperty Name)
  if (Compare-Object -CaseSensitive -ReferenceObject $Names -DifferenceObject $entries) { throw 'Unexpected native package item.' }
}

function Lock-HostSession([string]$Directory) {
  $entry = Join-Path $Directory 'session.lock'
  if ([IO.File]::Exists($entry)) { $null = Assert-OwnedJournalPrivate $entry $false }
  $handles.Add([IO.File]::Open($entry,'OpenOrCreate','ReadWrite','None'))
  $null = Assert-OwnedJournalPrivate $entry $false
}

function New-JournalHostProcessJob {
  # Reuse the trusted checkout's job definition without loading the installed helper.
  $path = Assert-OwnedJournalPath (Join-Path $PSScriptRoot 'lib/owned-windows-runtime.ps1')
  $tokens = $null; $errors = $null
  $ast = [Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$errors)
  if ($errors.Count) { throw 'Journal job helper source did not parse.' }
  $functions = @($ast.FindAll({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Initialize-OwnedProcessJob'},$true))
  if ($functions.Count -ne 1) { throw 'Unexpected journal job helper.' }
  $strings = @($functions[0].Body.FindAll({param($n)$n -is [Management.Automation.Language.StringConstantExpressionAst] -and $n.StringConstantType -eq 'SingleQuotedHereString'},$true))
  if ($strings.Count -ne 1) { throw 'Unexpected journal job helper source.' }
  Add-Type -TypeDefinition $strings[0].Value
  return [WineSnapOwned.ProcessJob]::new()
}

try {
  $out = Assert-OwnedJournalPath (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist')
  $package = Assert-OwnedJournalPrivate $Bundle $true
  if ([IO.Path]::GetDirectoryName($package) -ine $out) { throw 'Native package must be staged, not installed.' }
  $manifest = Lock-HostFile (Join-Path $package 'manifest.json') 8KB
  if ((HostDigest $manifest) -cne $ManifestSha256) { throw 'Native package manifest mismatch.' }
  $manifest.Position = 0
  $bytes = [byte[]]::new([int]$manifest.Length)
  $manifest.ReadExactly($bytes, 0, $bytes.Length)
  $spec = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes)) -AsHashtable -Depth 4
  if ($spec.Count -ne 3 -or $spec.revision -cne $Revision) { throw 'Native package manifest refused.' }
  $items = @('manifest.json','dev11-native-erasure.sql','host.mjs','lib','run-owned-native-journal-archive.ps1')
  $libs = @('owned-private-journal-vault.ps1')
  $files = if ($spec.version -in @(5,6) -or ($spec.version -in @(3,4) -and -not $FixtureRoot)) {
    $items += 'journal-wer.node'
    $libs += @('owned-native-journal-copy-scope.ps1','owned-native-journal-wer.ps1')
    $copyCheckedFiles
  } elseif ($spec.version -eq 2 -and -not $FixtureRoot) {
    $items += 'journal-wer.node'
    $libs += 'owned-native-journal-wer.ps1'
    $protectedFiles
  } elseif ($spec.version -eq 1 -and -not $FixtureRoot) {
    # Keep read-only verification of the already pinned dormant checkpoint.
    $priorFiles
  } else { throw 'Native package manifest refused.' }
  if ($spec.files.Count -ne $files.Length) { throw 'Native package inventory mismatch.' }
  Check-Inventory $package $items
  Check-Inventory (Join-Path $package 'lib') $libs
  for ($i=0; $i -lt $files.Length; $i++) {
    $item = $spec.files[$i]
    if ($item.Count -ne 2 -or $item.path -cne $files[$i] -or $item.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Native package inventory mismatch.' }
    $file = Lock-HostFile (Join-Path $package $item.path) 2MB
    if ((HostDigest $file) -cne $item.sha256) { throw 'Native package file changed.' }
  }
  if ($FixtureWitnessRoot -and (-not $FixtureRoot -or $spec.version -ne 6)) { exit 1 }
  if (-not $FixtureRoot) {
    @{verified=$true; revision=$Revision; files=$files.Length; installed=$false} | ConvertTo-Json -Compress
    exit 0
  }

  if (-not [Console]::IsInputRedirected -or -not [Console]::IsOutputRedirected -or
    $env:DOTNET_EnableDiagnostics -cne '0' -or $env:POWERSHELL_TELEMETRY_OPTOUT -cne '1') { exit 1 }
  $root = Assert-OwnedJournalPrivate $FixtureRoot $true
  if ([IO.Path]::GetDirectoryName($root) -ine $out -or [IO.Path]::GetFileName($root) -cnotmatch '^dev11-native-host-fixture-[a-f0-9]{32}$') { exit 1 }
  $witness = $null
  if ($spec.version -eq 6) {
    if (-not $FixtureWitnessRoot) { exit 1 }
    $witness = Assert-OwnedJournalPrivate $FixtureWitnessRoot $true
    $expectedWitness = Join-Path $out ([IO.Path]::GetFileName($root) -creplace '-fixture-', '-witness-')
    if ($witness -ine $expectedWitness) { exit 1 }
  }
  $node = Lock-HostExecutable $NodePath 'node.exe' $NodeSha256
  $powershell = Lock-HostExecutable ([Environment]::ProcessPath) 'pwsh.exe' $PowerShellSha256
  . (Join-Path $package 'lib/owned-native-journal-wer.ps1')
  . (Join-Path $package 'lib/owned-native-journal-copy-scope.ps1')
  Enter-NativeJournalWerScope -ChildImages 'node.exe'
  foreach ($relative in @('.', 'store', 'key', 'key/archives', 'vault', 'vault/archives', 'exports')) {
    $null = Assert-OwnedNativeJournalCopyDirectory (Join-Path $root $relative)
  }
  if ($witness) {
    foreach ($relative in @('.', 'control', 'key')) {
      $null = Assert-OwnedNativeJournalCopyDirectory (Join-Path $witness $relative)
    }
    Lock-HostSession $witness
  }
  Lock-HostSession $root
  $start = [Diagnostics.ProcessStartInfo]::new($node)
  $start.UseShellExecute = $false; $start.CreateNoWindow = $true
  $start.WorkingDirectory = $package
  $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
  $start.Environment.Clear()
  foreach ($name in @('APPDATA','LOCALAPPDATA','OneDrive','OneDriveConsumer','OneDriveCommercial','SystemRoot','TEMP','TMP','USERPROFILE','WINDIR')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $start.Environment[$name] = $value }
  }
  $start.Environment['WINESNAP_NATIVE_HOST_FIXTURE_ROOT'] = $root
  if ($witness) { $start.Environment['WINESNAP_NATIVE_HOST_WITNESS_ROOT'] = $witness }
  $start.Environment['WINESNAP_NATIVE_HOST_POWERSHELL'] = $powershell
  $start.ArgumentList.Add((Join-Path $package 'host.mjs'))
  $job = New-JournalHostProcessJob
  $child = [Diagnostics.Process]::Start($start)
  $job.Assign($child.Handle)
  $null = $child.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
  $ready = $child.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(15)).GetAwaiter().GetResult()
  if ($ready -cne 'winesnap-native-wer-ready-v1' -or (Get-NativeJournalWerState $child) -cne 'no_heap') {
    $child.StandardInput.Close()
    throw 'The journal host did not verify its WER heap policy.'
  }
  # Only forward private input after containment and WER readback both succeed.
  $inputCopy = [Console]::OpenStandardInput().CopyToAsync($child.StandardInput.BaseStream)
  $outputCopy = $child.StandardOutput.BaseStream.CopyToAsync([Console]::OpenStandardOutput())
  $inputOpen = $true
  while (-not $child.WaitForExit(200)) {
    if ($inputOpen -and $inputCopy.IsCompleted) { $child.StandardInput.Close(); $inputOpen = $false }
    if ($outputCopy.IsFaulted) { exit 1 }
  }
  $outputCopy.WaitAsync([TimeSpan]::FromSeconds(5)).GetAwaiter().GetResult()
  exit $child.ExitCode
} catch { exit 1 }
finally {
  if ($job) { $job.Dispose() }
  try {
    if ($child -and -not $child.WaitForExit(200)) {
      $child.Kill($true)
      $null = $child.WaitForExit(5000)
    }
  } finally {
    if ($child) { $child.Dispose() }
    foreach ($handle in $handles) { $handle.Dispose() }
  }
}
