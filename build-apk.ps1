param(
    [string]$SdkRoot = $env:ANDROID_HOME,
    [string]$JavaRoot = $env:JAVA_HOME
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

$sourceRoot = Join-Path $PSScriptRoot 'app/src/main'
$toolchain = Join-Path $PSScriptRoot '.toolchain'
$output = Join-Path $PSScriptRoot 'build'
$intermediate = Join-Path $output 'intermediate'
$classes = Join-Path $intermediate 'classes'
$dex = Join-Path $intermediate 'dex'
New-Item -ItemType Directory -Force $toolchain, $output, $intermediate, $classes, $dex | Out-Null

if (!$SdkRoot) { $SdkRoot = Join-Path $toolchain 'sdk' }
if (!$JavaRoot) {
    $localJdk = Get-ChildItem (Join-Path $toolchain 'java') -Directory -ErrorAction SilentlyContinue |
        Where-Object { Test-Path (Join-Path $_.FullName 'bin/javac.exe') } |
        Select-Object -First 1
    if ($localJdk) { $JavaRoot = $localJdk.FullName }
}
if (!$JavaRoot -or !(Test-Path (Join-Path $JavaRoot 'bin/javac.exe'))) {
    throw 'JDK 17 or newer is required. Pass -JavaRoot or set JAVA_HOME.'
}
$env:JAVA_HOME = $JavaRoot
$javaBin = Join-Path $JavaRoot 'bin'

$sdkTools = Join-Path $SdkRoot 'build-tools/35.0.0'
if (!(Test-Path (Join-Path $sdkTools 'aapt2.exe'))) {
    $sdkTools = Join-Path $SdkRoot 'build-tools/android-15'
}
$platform = Join-Path $SdkRoot 'platforms/android-35/android.jar'
if (!(Test-Path $platform)) { $platform = Join-Path $SdkRoot 'android-35/android.jar' }
if (!(Test-Path $platform) -or !(Test-Path (Join-Path $sdkTools 'aapt2.exe'))) {
    throw 'Android SDK Platform 35 and Build Tools 35.0.0 are required. Pass -SdkRoot or set ANDROID_HOME.'
}

$unsigned = Join-Path $intermediate 'unsigned.apk'
$aligned = Join-Path $intermediate 'aligned.apk'
$compiled = Join-Path $intermediate 'resources.zip'
$manifestPath = Join-Path $sourceRoot 'AndroidManifest.xml'
$manifest = [xml](Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8)
$version = $manifest.DocumentElement.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
$apk = Join-Path $output "Mojian-$version.apk"
$key = Join-Path $toolchain 'debug.keystore'

& (Join-Path $sdkTools 'aapt2.exe') compile --dir (Join-Path $sourceRoot 'res') -o $compiled
& (Join-Path $sdkTools 'aapt2.exe') link -I $platform --manifest $manifestPath -o $unsigned $compiled
$javaFiles = @(Get-ChildItem (Join-Path $sourceRoot 'java') -Recurse -Filter '*.java' | ForEach-Object FullName)
& (Join-Path $javaBin 'javac.exe') -encoding UTF-8 --release 8 -classpath $platform -d $classes @javaFiles
$classFiles = @(Get-ChildItem $classes -Recurse -Filter '*.class' | ForEach-Object FullName)
& (Join-Path $javaBin 'java.exe') -cp (Join-Path $sdkTools 'lib/d8.jar') com.android.tools.r8.D8 --min-api 29 --lib $platform --output $dex @classFiles
# The Windows aapt2 asset walker can write backslashes into nested ZIP entry names.
$jar = Join-Path $javaBin 'jar.exe'
& $jar --update --file $unsigned -C $sourceRoot assets -C $dex classes.dex
$entries = & $jar --list --file $unsigned
if ($entries -match '\\') { throw 'APK entries must use forward slashes.' }
& (Join-Path $sdkTools 'zipalign.exe') -f 4 $unsigned $aligned
if (!(Test-Path $key)) {
    & (Join-Path $javaBin 'keytool.exe') -genkeypair -keystore $key -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Mojian Local Build'
}
& (Join-Path $javaBin 'java.exe') -jar (Join-Path $sdkTools 'lib/apksigner.jar') sign --ks $key --ks-pass pass:android --out $apk $aligned
& (Join-Path $javaBin 'java.exe') -jar (Join-Path $sdkTools 'lib/apksigner.jar') verify --verbose $apk
& (Join-Path $sdkTools 'zipalign.exe') -c 4 $apk
Write-Output $apk
