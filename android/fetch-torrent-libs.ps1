# Prepara as dependências do motor de torrent nativo (libtorrent4j) em .toolchain\libs:
#   1. JARs com as bibliotecas nativas .so (arm64-v8a e armeabi-v7a) do Maven Central;
#   2. classes Java compiladas das fontes da mesma versão (tag vX.Y.Z do GitHub).
#      O JAR oficial de classes do Maven faz o d8 do build-tools 34 quebrar com
#      NullPointerException; recompilar das fontes gera o mesmo código e dexar funciona.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File fetch-torrent-libs.ps1 [-Version 2.1.0-39]
param([string]$Version = '2.1.0-39')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$tc = Join-Path $root '.toolchain'
$libs = Join-Path $tc 'libs'
New-Item -ItemType Directory -Force $libs | Out-Null
$jdk = (Get-ChildItem (Join-Path $tc 'jdk') -Directory | Select-Object -First 1).FullName
$javac = Join-Path $jdk 'bin\javac.exe'
$jarTool = Join-Path $jdk 'bin\jar.exe'
if (-not (Test-Path $javac)) { throw 'JDK não encontrado em .toolchain\jdk' }

function Download-File([string]$url, [string]$dest) {
    if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 1000)) { return }
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    for ($try = 1; $try -le 3; $try++) {
        if ($curl) {
            & $curl.Source -sSL --retry 2 --max-time 240 -o $dest $url
            if ($LASTEXITCODE -eq 0 -and (Test-Path $dest) -and ((Get-Item $dest).Length -gt 1000)) { return }
        } else {
            try {
                Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing -TimeoutSec 240
                if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 1000)) { return }
            } catch { }
        }
        Start-Sleep -Seconds 2
    }
    if (Test-Path $dest) { Remove-Item $dest -Force -ErrorAction SilentlyContinue }
    throw "Falha ao baixar $url"
}

# 1) bibliotecas nativas por ABI (os JARs contêm só lib/<abi>/libtorrent4j.so)
foreach ($artifact in 'libtorrent4j-android-arm64', 'libtorrent4j-android-arm') {
    $name = "$artifact-$Version.jar"
    Download-File "https://repo1.maven.org/maven2/org/libtorrent4j/$artifact/$Version/$name" (Join-Path $libs $name)
    Write-Output ("nativo ok: {0}" -f $name)
}

# 2) classes Java recompiladas das fontes da tag correspondente
$classesJar = Join-Path $libs "libtorrent4j-classes-$Version.jar"
if (-not (Test-Path $classesJar)) {
    $zip = Join-Path $libs "libtorrent4j-src-$Version.zip"
    Download-File "https://github.com/aldenml/libtorrent4j/archive/refs/tags/v$Version.zip" $zip
    $extract = Join-Path $libs "extract-$Version"
    if (Test-Path $extract) { Remove-Item -Recurse -Force $extract }
    Expand-Archive -Path $zip -DestinationPath $extract -Force
    $inner = Get-ChildItem $extract -Directory | Select-Object -First 1
    $javaDir = Join-Path $inner.FullName 'src\main\java'
    if (-not (Test-Path $javaDir)) { throw 'Fontes do libtorrent4j não encontradas no zip' }
    $classesDir = Join-Path $libs "classes-$Version"
    if (Test-Path $classesDir) { Remove-Item -Recurse -Force $classesDir }
    New-Item -ItemType Directory -Force $classesDir | Out-Null
    $srcList = Join-Path $libs "sources-$Version.txt"
    Get-ChildItem $javaDir -Recurse -Filter *.java | ForEach-Object { $_.FullName } | Set-Content -Path $srcList -Encoding ASCII
    & $javac -encoding UTF-8 -source 8 -target 8 -nowarn -d $classesDir "@$srcList"
    if ($LASTEXITCODE -ne 0) { throw 'javac falhou ao compilar o libtorrent4j' }
    & $jarTool cf $classesJar -C $classesDir .
    if ($LASTEXITCODE -ne 0) { throw 'jar falhou ao empacotar o libtorrent4j' }
    Remove-Item -Recurse -Force $extract, $classesDir -ErrorAction SilentlyContinue
    Remove-Item -Force $zip -ErrorAction SilentlyContinue
    Write-Output ("classes ok: {0}" -f (Split-Path $classesJar -Leaf))
} else {
    Write-Output ("classes ok: {0}" -f (Split-Path $classesJar -Leaf))
}
