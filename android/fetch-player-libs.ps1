# Prepara as dependências do player nativo (ExoPlayer 2.17.1 + Guava) em .toolchain\libs:
# baixa os AARs do Google Maven, extrai o classes.jar de cada um e o JAR do Guava do
# Maven Central. O player nativo é usado nos vídeos baixados (MKV/HEVC/legendas
# embutidas) e como alternativa quando o WebView não decodifica o arquivo.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File fetch-player-libs.ps1 [-Version 2.17.1]
param([string]$Version = '2.17.1')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$tc = Join-Path $root '.toolchain'
$libs = Join-Path $tc 'libs'
New-Item -ItemType Directory -Force $libs | Out-Null
$tmp = Join-Path $tc 'player-tmp'
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force $tmp | Out-Null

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

$maven = 'https://dl.google.com/dl/android/maven2/com/google/android/exoplayer'
$artifacts = @('exoplayer-core', 'exoplayer-common', 'exoplayer-datasource', 'exoplayer-decoder', 'exoplayer-extractor', 'exoplayer-database')
foreach ($artifact in $artifacts) {
    $outJar = Join-Path $libs "$artifact-$Version.jar"
    if ((Test-Path $outJar) -and ((Get-Item $outJar).Length -gt 1000)) {
        Write-Output ("player ok: {0}" -f (Split-Path $outJar -Leaf))
        continue
    }
    $aar = Join-Path $tmp "$artifact.aar"
    $zip = Join-Path $tmp "$artifact.zip"
    $dir = Join-Path $tmp $artifact
    Download-File "$maven/$artifact/$Version/$artifact-$Version.aar" $aar
    Copy-Item $aar $zip -Force
    Expand-Archive -Path $zip -DestinationPath $dir -Force
    $classes = Join-Path $dir 'classes.jar'
    if (-not (Test-Path $classes)) { throw "classes.jar não encontrado em $artifact" }
    Copy-Item $classes $outJar -Force
    Write-Output ("player ok: {0} ({1:N0} bytes)" -f (Split-Path $outJar -Leaf), (Get-Item $outJar).Length)
}

# Guava é dependência de exoplayer-common (ImmutableList/ImmutableMap etc.)
$central = 'https://repo1.maven.org/maven2'
$jars = @(
    @{ path = 'com/google/guava/guava/31.0.1-android/guava-31.0.1-android.jar'; name = 'guava-31.0.1-android.jar' },
    @{ path = 'com/google/guava/failureaccess/1.0.1/failureaccess-1.0.1.jar'; name = 'failureaccess-1.0.1.jar' }
)
foreach ($j in $jars) {
    $out = Join-Path $libs $j.name
    if (-not ((Test-Path $out) -and ((Get-Item $out).Length -gt 1000))) {
        Download-File "$central/$($j.path)" $out
    }
    Write-Output ("player ok: {0} ({1:N0} bytes)" -f $j.name, (Get-Item $out).Length)
}

Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
