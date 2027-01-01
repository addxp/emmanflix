# Compila o APK do EmmanFlix usando o JDK + Android SDK em .toolchain (sem Gradle/Android Studio).
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 [-ServerUrl https://...]
# Com -ServerUrl, grava o endereço em default_server (strings.xml) antes de compilar.
# O motor de torrent nativo (libtorrent4j) é baixado do Maven Central por fetch-torrent-libs.ps1
# na primeira compilação (fica em .toolchain\libs, fora do git).
param([string]$ServerUrl = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$tc = Join-Path $root '.toolchain'
$jdk = (Get-ChildItem (Join-Path $tc 'jdk') -Directory | Select-Object -First 1).FullName
$sdk = Join-Path $tc 'sdk'
$bt = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'
$env:JAVA_HOME = $jdk
$env:ANDROID_HOME = $sdk
$env:Path = "$jdk\bin;$env:Path"

# ---- dependências nativas do motor de torrent (libtorrent4j) ----
$ltVersion = '2.1.0-39'
$libsDir = Join-Path $tc 'libs'
$libCore = Join-Path $libsDir "libtorrent4j-classes-$ltVersion.jar"
$libArm64 = Join-Path $libsDir "libtorrent4j-android-arm64-$ltVersion.jar"
$libArm = Join-Path $libsDir "libtorrent4j-android-arm-$ltVersion.jar"
if (-not ((Test-Path $libCore) -and (Test-Path $libArm64) -and (Test-Path $libArm))) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'fetch-torrent-libs.ps1') -Version $ltVersion
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao baixar as bibliotecas do libtorrent4j' }
}

$src = Join-Path $root 'app\src\main'
if ($ServerUrl) {
    $stringsPath = Join-Path $src 'res\values\strings.xml'
    $xml = Get-Content -Path $stringsPath -Raw -Encoding UTF8
    $safe = [System.Security.SecurityElement]::Escape($ServerUrl.Trim())
    $xml = [regex]::Replace($xml, '<string name="default_server">.*?</string>', '<string name="default_server">' + $safe + '</string>')
    [System.IO.File]::WriteAllText($stringsPath, $xml, (New-Object System.Text.UTF8Encoding $false))
    Write-Output ("default_server definido: {0}" -f $ServerUrl.Trim())
}
$build = Join-Path $root 'build'
if (Test-Path $build) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory -Force (Join-Path $build 'gen'), (Join-Path $build 'classes'), (Join-Path $build 'dex'), (Join-Path $build 'natives') | Out-Null

& "$bt\aapt2.exe" compile --dir (Join-Path $src 'res') -o (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile falhou' }

& "$bt\aapt2.exe" link -o (Join-Path $build 'base.apk') -I $androidJar --manifest (Join-Path $src 'AndroidManifest.xml') -R (Join-Path $build 'res.zip') -A (Join-Path $src 'assets') --java (Join-Path $build 'gen') --min-sdk-version 24 --target-sdk-version 34 --version-code 8 --version-name 1.4.0 --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link falhou' }

$javaFiles = @()
$javaFiles += Get-ChildItem (Join-Path $src 'java') -Recurse -Filter *.java | ForEach-Object { $_.FullName }
$javaFiles += (Join-Path $build 'gen\com\emmanflix\app\R.java')
& "$jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -classpath "$androidJar;$libCore" -d (Join-Path $build 'classes') @javaFiles
if ($LASTEXITCODE -ne 0) { throw 'javac falhou' }

$classFiles = Get-ChildItem (Join-Path $build 'classes') -Recurse -Filter *.class | ForEach-Object { $_.FullName }
# d8: classes do app + classes do libtorrent4j (o JAR Android de cada ABI só traz o .so)
& "$bt\d8.bat" --lib $androidJar --min-api 24 --output (Join-Path $build 'dex') @classFiles $libCore
if ($LASTEXITCODE -ne 0) { throw 'd8 falhou' }

# extrai os .so (arm64-v8a e armeabi-v7a) dos JARs de nativos
$nativesDir = Join-Path $build 'natives'
Push-Location $nativesDir
try {
    & "$jdk\bin\jar.exe" xf $libArm64
    if ($LASTEXITCODE -ne 0) { throw 'falha ao extrair libtorrent4j arm64' }
    & "$jdk\bin\jar.exe" xf $libArm
    if ($LASTEXITCODE -ne 0) { throw 'falha ao extrair libtorrent4j arm' }
} finally { Pop-Location }

Copy-Item (Join-Path $build 'base.apk') (Join-Path $build 'unaligned.apk')
& "$jdk\bin\jar.exe" uf (Join-Path $build 'unaligned.apk') -C (Join-Path $build 'dex') classes.dex
if ($LASTEXITCODE -ne 0) { throw 'jar falhou ao inserir classes.dex' }
& "$jdk\bin\jar.exe" uf (Join-Path $build 'unaligned.apk') -C $nativesDir lib
if ($LASTEXITCODE -ne 0) { throw 'jar falhou ao inserir as bibliotecas nativas' }

& "$bt\zipalign.exe" -f 4 (Join-Path $build 'unaligned.apk') (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'zipalign falhou' }

$ksDir = Join-Path $root 'keystore'
New-Item -ItemType Directory -Force $ksDir | Out-Null
$ks = Join-Path $ksDir 'emmanflix.keystore'
if (-not (Test-Path $ks)) {
    & "$jdk\bin\keytool.exe" -genkeypair -keystore $ks -storetype PKCS12 -storepass emmanflix -keypass emmanflix -alias emmanflix -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=EmmanFlix, OU=Pessoal, O=EmmanFlix, C=BR'
    if ($LASTEXITCODE -ne 0) { throw 'keytool falhou' }
}

$apk = Join-Path $root 'EmmanFlix.apk'
& "$bt\apksigner.bat" sign --ks $ks --ks-pass pass:emmanflix --key-pass pass:emmanflix --out $apk (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'apksigner falhou' }

& "$bt\apksigner.bat" verify --verbose $apk | Select-Object -First 8
& "$bt\aapt2.exe" dump badging $apk | Select-String -Pattern '^package:|launchable-activity|application-label:|sdkVersion|targetSdkVersion|uses-permission|native-code'
& "$jdk\bin\jar.exe" tf $apk | Select-String -Pattern '^lib/|^classes.*\.dex$'

$dest = Join-Path (Split-Path $root -Parent) 'EmmanFlix.apk'
Copy-Item $apk $dest -Force
Write-Output ("APK gerado: {0} ({1:N0} bytes)" -f $apk, (Get-Item $apk).Length)
Write-Output ("Copia: {0}" -f $dest)
$desktop = [Environment]::GetFolderPath('Desktop')
if ($desktop -and (Test-Path $desktop)) {
    $d = Join-Path $desktop 'EmmanFlix.apk'
    Copy-Item $apk $d -Force
    Write-Output ("Copia: {0}" -f $d)
}
