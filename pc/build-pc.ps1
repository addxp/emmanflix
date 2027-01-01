# Compila o EmmanFlix.exe (aplicativo para PC) com o csc.exe do .NET Framework 4.x.
# Gera o icone (se ainda nao existir), compila em C# 5 (winexe), confere o resultado
# e copia o .exe para a raiz do projeto e para a Area de Trabalho.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File pc\build-pc.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$proj = Split-Path -Parent $root

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = 'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'csc.exe (.NET Framework 4.x) nao encontrado' }

$ico = Join-Path $root 'EmmanFlix.ico'
if (-not (Test-Path $ico)) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'make-icon.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'falha ao gerar o icone' }
}
if (-not (Test-Path $ico)) { throw 'icone EmmanFlix.ico nao encontrado' }

$out = Join-Path $proj 'EmmanFlix.exe'
if (Test-Path $out) { Remove-Item -Force $out }
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 /utf8output `
    "/out:$out" "/win32icon:$ico" `
    /r:System.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Management.dll `
    (Join-Path $root 'EmmanFlix.cs')
if ($LASTEXITCODE -ne 0) { throw 'csc falhou' }
if (-not (Test-Path $out)) { throw 'EmmanFlix.exe nao foi gerado' }

$dest = Join-Path $proj 'EmmanFlix.exe'
$desktop = [Environment]::GetFolderPath('Desktop')
if ($desktop -and (Test-Path $desktop)) {
    Copy-Item $out (Join-Path $desktop 'EmmanFlix.exe') -Force
    Write-Output ("Copia: {0}" -f (Join-Path $desktop 'EmmanFlix.exe'))
}

$hash = (Get-FileHash $out -Algorithm SHA256).Hash
Write-Output ("Executavel gerado: {0} ({1:N0} bytes)" -f $out, (Get-Item $out).Length)
Write-Output ("SHA-256: {0}" -f $hash)
$vi = (Get-Item $out).VersionInfo
Write-Output ("Versao: {0}  Produto: {1}" -f $vi.FileVersion, $vi.ProductName)
