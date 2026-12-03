# A fallback for generated fixtures when the worker could not seal a normal exit.
$script:WebViewBootMarginMs = 120000L

function Test-WebViewFixtureEntryExists([string]$Path) {
  try {
    $null = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    return $true
  } catch [System.Management.Automation.ItemNotFoundException] { return $false }
}

function Test-WebViewBootSnapshot($Evidence) {
  if ($Evidence -isnot [System.Collections.IDictionary] -or $Evidence.Count -ne 5) { return $false }
  foreach ($field in @('BootAt','EventAt','EventRecord','ObservedAt','Uptime')) {
    if ($Evidence[$field] -isnot [int] -and $Evidence[$field] -isnot [long]) { return $false }
  }
  foreach ($field in @('BootAt','EventAt','ObservedAt')) {
    if ($Evidence[$field] -lt 946684800000L -or $Evidence[$field] -gt 253402300799999L) { return $false }
  }
  $margin = $script:WebViewBootMarginMs
  return ($Evidence.Uptime -ge 0 -and $Evidence.Uptime -lt 31557600000000L -and $Evidence.EventRecord -gt 0 -and
    $Evidence.ObservedAt -ge $Evidence.BootAt -and $Evidence.ObservedAt -ge $Evidence.EventAt -and
    [Math]::Abs($Evidence.EventAt - $Evidence.BootAt) -le $margin -and
    [Math]::Abs($Evidence.ObservedAt - $Evidence.BootAt - $Evidence.Uptime) -le $margin)
}

function Get-WebViewBootEvidence {
  $event = $null
  try {
    Initialize-WebViewDirectoryApi
    $before = [long][WineSnapWebViewDirectory]::GetTickCount64()
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -Property LastBootUpTime -OperationTimeoutSec 5
    $event = Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-Kernel-General'; Id=12} -MaxEvents 1 -ErrorAction Stop
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $after = [long][WineSnapWebViewDirectory]::GetTickCount64()
    if ($os.LastBootUpTime -isnot [DateTime] -or $event.TimeCreated -isnot [DateTime] -or
      $event.ProviderName -cne 'Microsoft-Windows-Kernel-General' -or $event.Id -ne 12 -or
      $after -lt $before -or $after - $before -gt 5000) { return }
    $evidence = @{
      BootAt=([DateTimeOffset]::new($os.LastBootUpTime.ToUniversalTime())).ToUnixTimeMilliseconds()
      EventAt=([DateTimeOffset]::new($event.TimeCreated.ToUniversalTime())).ToUnixTimeMilliseconds()
      EventRecord=[long]$event.RecordId; ObservedAt=$now; Uptime=$after
    }
    if (Test-WebViewBootSnapshot $evidence) { return $evidence }
  } catch { return }
  finally { if ($event) { $event.Dispose() } }
}

function Test-WebViewLaterBoot($Before, $After) {
  if (-not (Test-WebViewBootSnapshot $Before) -or -not (Test-WebViewBootSnapshot $After)) { return $false }
  $margin = $script:WebViewBootMarginMs
  return ($After.Uptime + $margin -lt $Before.Uptime -and $After.EventRecord -gt $Before.EventRecord -and
    $After.BootAt -gt $Before.ObservedAt + $margin -and $After.EventAt -gt $Before.ObservedAt + $margin)
}

function Get-WebViewLaunchEntropy([string]$Root, $Lease) {
  return ,$script:JournalUtf8.GetBytes('WineSnap:DEV11:WebView:launch:v1:' + $Root.ToUpperInvariant() + '|' + $Lease.Identity)
}

function Write-WebViewLaunchRecord([string]$Id, $Lease) {
  $root = Get-WebViewFixturePath $Id
  $boot = Get-WebViewBootEvidence
  $text = @{Version=1; Boot=$boot} | ConvertTo-Json -Depth 3 -Compress
  $data = [Security.Cryptography.ProtectedData]::Protect(
    $script:JournalUtf8.GetBytes($text), (Get-WebViewLaunchEntropy $root $Lease), 'CurrentUser')
  Write-OwnedJournalCipher (Join-Path $root 'launched.dpapi') $data
}

function Read-WebViewLaunchRecord([string]$Id, $Lease) {
  $root = Get-WebViewFixturePath $Id
  $bytes = Read-OwnedJournalFile (Join-Path $root 'launched.dpapi') 4096
  $plain = [Security.Cryptography.ProtectedData]::Unprotect($bytes, (Get-WebViewLaunchEntropy $root $Lease), 'CurrentUser')
  $record = ConvertFrom-Json -AsHashtable -Depth 3 -InputObject ($script:JournalUtf8.GetString($plain))
  if ($record -isnot [System.Collections.IDictionary] -or $record.Count -ne 2 -or $record.Version -cne 1 -or
    -not $record.Contains('Boot')) { throw 'Unrecognized launch record.' }
  if ($null -eq $record.Boot) { return }
  if (-not (Test-WebViewBootSnapshot $record.Boot)) { throw 'Inconsistent boot evidence in launch record.' }
  return $record.Boot
}
