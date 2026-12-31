# Lê a URL pública atual do túnel (data\public-url.txt), grava no app e recompila o APK.
# Use quando o túnel reiniciar e o endereço trycloudflare.com mudar.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File tools\atualizar-url.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$urlFile = Join-Path $root 'data\public-url.txt'
if (-not (Test-Path $urlFile)) { throw "Não encontrei $urlFile — o supervisor/túnel está rodando?" }
$url = (Get-Content $urlFile -Raw).Trim()
if ($url -notmatch '^https://[a-z0-9-]+\.trycloudflare\.com$') { throw "URL pública inválida em $urlFile : $url" }
Write-Output "URL pública atual: $url"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'android\build-apk.ps1') -ServerUrl $url
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o APK.' }
Write-Output ''
Write-Output 'APK atualizado. Envie o novo EmmanFlix.apk (Desktop\EmmanFlix.apk) para os amigos.'
Write-Output 'Quem já tem o app instalado pode instalá-lo por cima; ou, na tela de erro, digitar a nova URL.'
