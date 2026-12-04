param([switch]$JournalProbe, [switch]$Demo)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows Android SDK is required for this local preview.' }
if ($JournalProbe -and $Demo) { throw 'Select only one Android preview variant.' }
. (Join-Path $PSScriptRoot 'lib/owned-private-journal-vault.ps1')
$root = Assert-OwnedJournalPath (Split-Path -Parent $PSScriptRoot)
$sdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android/Sdk')) |
  Where-Object { $_ -and [IO.Directory]::Exists($_) } | Select-Object -First 1
$java = @($env:JAVA_HOME, (Join-Path $env:ProgramFiles 'Android/Android Studio/jbr')) |
  Where-Object { $_ -and [IO.File]::Exists((Join-Path $_ 'bin/javac.exe')) } | Select-Object -First 1
if (-not $sdk -or -not $java) { throw 'An existing Android SDK and Java runtime are required.' }
$sdk = Assert-OwnedJournalPath $sdk
$java = Assert-OwnedJournalPath $java
$tools = Join-Path $sdk 'build-tools/35.0.0'
$android = Join-Path $sdk 'platforms/android-35/android.jar'
$source = Join-Path $PSScriptRoot 'android-emulator-preview'
if (-not [IO.File]::Exists($android) -or -not [IO.File]::Exists((Join-Path $tools 'aapt2.exe'))) { throw 'Existing API 35 build tools required.' }
$variant = if ($Demo) { 'android-demo' } elseif ($JournalProbe) { 'android-dev11-probe' } else { 'android-emulator-preview' }
$out = Assert-OwnedJournalPath (Join-Path $root ('dist/' + $variant + '-' + [guid]::NewGuid().ToString('N')))
$classes = Join-Path $out 'classes'
$dex = Join-Path $out 'dex'
$null = [IO.Directory]::CreateDirectory($classes)
$null = [IO.Directory]::CreateDirectory($dex)
$env:JAVA_HOME = $java
function Check-Build { if ($LASTEXITCODE -ne 0) { throw 'Android preview build step failed.' } }

$classJar = Join-Path $out 'classes.jar'
$base = Join-Path $out 'base.apk'
$aligned = Join-Path $out 'aligned.apk'
$apk = Join-Path $out $(if ($Demo) { 'WineSnap-Demo.apk' } elseif ($JournalProbe) { 'WineSnap-DEV11-Probe.apk' } else { 'WineSnap-Test.apk' })
$manifest = Join-Path $source $(if ($Demo) { 'DemoManifest.xml' } elseif ($JournalProbe) { 'ProbeManifest.xml' } else { 'AndroidManifest.xml' })
$package = if ($Demo) { 'se.boleoai.winesnap.emulatordemo' } elseif ($JournalProbe) { 'se.boleoai.winesnap.dev11probe' } else { 'se.boleoai.winesnap.emulator' }
$signing = Join-Path $out 'synthetic-signing.p12'
& (Join-Path $java 'bin/javac.exe') --release 8 -classpath $android -d $classes (Join-Path $source 'PreviewActivity.java')
Check-Build
& (Join-Path $java 'bin/jar.exe') --create --file $classJar -C $classes .
Check-Build
& (Join-Path $tools 'd8.bat') --lib $android --min-api 26 --output $dex $classJar
Check-Build
& (Join-Path $tools 'aapt2.exe') link -I $android --manifest $manifest --min-sdk-version 26 --target-sdk-version 34 --version-code 1 --version-name 'local-test' -o $base
Check-Build
& (Join-Path $java 'bin/jar.exe') --update --file $base -C $dex classes.dex
Check-Build
& (Join-Path $tools 'zipalign.exe') -f -p 4 $base $aligned
Check-Build
& (Join-Path $java 'bin/keytool.exe') -genkeypair -storetype PKCS12 -keystore $signing -storepass android -keypass android -alias winesnap-preview -keyalg RSA -keysize 2048 -validity 30 -dname 'CN=WineSnap Emulator Preview' | Out-Null
Check-Build
& (Join-Path $tools 'apksigner.bat') sign --ks $signing --ks-key-alias winesnap-preview --ks-pass pass:android --out $apk $aligned
Check-Build
& (Join-Path $tools 'apksigner.bat') verify $apk
Check-Build
[pscustomobject]@{ Apk=$apk; Package=$package; IsolatedPreview=$true } | ConvertTo-Json -Compress
