# Compila o APK do EmmanFlix usando o JDK + Android SDK em .toolchain (sem Gradle/Android Studio).
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File build-apk.ps1 [-ServerUrl https://...]
# Com -ServerUrl, grava o endereço em default_server (strings.xml) antes de compilar.
# O motor de torrent nativo (libtorrent4j) é baixado do Maven Central por fetch-torrent-libs.ps1
# na primeira compilação (fica em .toolchain\libs, fora do git).
param([string]$ServerUrl = '', [string]$VersionName = '1.5.2', [int]$VersionCode = 11)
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

# ---- player nativo (ExoPlayer 2.17.1 + Guava) ----
$playerJars = @(
    (Join-Path $libsDir 'exoplayer-core-2.17.1.jar'),
    (Join-Path $libsDir 'exoplayer-common-2.17.1.jar'),
    (Join-Path $libsDir 'exoplayer-datasource-2.17.1.jar'),
    (Join-Path $libsDir 'exoplayer-decoder-2.17.1.jar'),
    (Join-Path $libsDir 'exoplayer-extractor-2.17.1.jar'),
    (Join-Path $libsDir 'exoplayer-database-2.17.1.jar'),
    (Join-Path $libsDir 'guava-31.0.1-android.jar'),
    (Join-Path $libsDir 'failureaccess-1.0.1.jar')
)
$missingPlayer = $playerJars | Where-Object { -not (Test-Path $_) }
if ($missingPlayer.Count -gt 0) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'fetch-player-libs.ps1') -Version '2.17.1'
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao baixar as bibliotecas do player nativo (ExoPlayer)' }
}
$playerCp = $playerJars -join ';'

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

& "$bt\aapt2.exe" link -o (Join-Path $build 'base.apk') -I $androidJar --manifest (Join-Path $src 'AndroidManifest.xml') -R (Join-Path $build 'res.zip') -A (Join-Path $src 'assets') --java (Join-Path $build 'gen') --min-sdk-version 24 --target-sdk-version 34 --version-code $VersionCode --version-name $VersionName --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link falhou' }

$javaFiles = @()
$javaFiles += Get-ChildItem (Join-Path $src 'java') -Recurse -Filter *.java | ForEach-Object { $_.FullName }
$javaFiles += (Join-Path $build 'gen\com\emmanflix\app\R.java')
& "$jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -classpath "$androidJar;$libCore;$playerCp" -d (Join-Path $build 'classes') @javaFiles
if ($LASTEXITCODE -ne 0) { throw 'javac falhou' }

$classFiles = Get-ChildItem (Join-Path $build 'classes') -Recurse -Filter *.class | ForEach-Object { $_.FullName }
# d8: classes do app + libtorrent4j (o JAR Android de cada ABI só traz o .so) + ExoPlayer/Guava
& "$bt\d8.bat" --lib $androidJar --min-api 24 --output (Join-Path $build 'dex') @classFiles $libCore @playerJars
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
$dexFiles = Get-ChildItem (Join-Path $build 'dex') -Filter 'classes*.dex' | Sort-Object Name
foreach ($dex in $dexFiles) {
    & "$jdk\bin\jar.exe" uf (Join-Path $build 'unaligned.apk') -C (Join-Path $build 'dex') $dex.Name
    if ($LASTEXITCODE -ne 0) { throw ("jar falhou ao inserir " + $dex.Name) }
}
Write-Output ("DEX: {0}" -f (($dexFiles | ForEach-Object { $_.Name }) -join ', '))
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

# ---- publicação da atualização dentro do app: public/app/EmmanFlix.apk + version.json ----
$repoRoot = Split-Path $root -Parent
$publicApp = Join-Path $repoRoot 'public\app'
New-Item -ItemType Directory -Force $publicApp | Out-Null
Copy-Item $apk (Join-Path $publicApp 'EmmanFlix.apk') -Force
$sha = (Get-FileHash $apk -Algorithm SHA256).Hash.ToLowerInvariant()
$size = (Get-Item $apk).Length
$versionInfo = [ordered]@{
    version = $VersionName
    versionCode = $VersionCode
    path = '/app/EmmanFlix.apk'
    sha256 = $sha
    size = $size
    publishedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    notes = 'Avisos de prioridade máxima no celular (serviço de avisos em segundo plano, com som/vibração/destaque na tela), novidades ao abrir após atualizar, player nativo (MKV/HEVC/legendas embutidas), downloads em segundo plano com notificação, PiP e áudio em segundo plano, fila "Preparar viagem" e atualização dentro do app.'
}
$json = $versionInfo | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText((Join-Path $publicApp 'version.json'), $json, (New-Object System.Text.UTF8Encoding $false))
Write-Output ("Publicado: {0} ({1} bytes, sha256 {2})" -f (Join-Path $publicApp 'EmmanFlix.apk'), $size, $sha)
