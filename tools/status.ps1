# Mostra o status do EmmanFlix: URL pública, supervisor, servidor, túnel e saúde local/pública.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File tools\status.ps1
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$pidFile = Join-Path $root 'data\supervisor.pid'
$urlFile = Join-Path $root 'data\public-url.txt'

$supPid = if (Test-Path $pidFile) { (Get-Content $pidFile | Select-Object -First 1) } else { '' }
$supOk = $false
if ($supPid) { $supOk = [bool](Get-Process -Id $supPid -ErrorAction SilentlyContinue) }
"Supervisor: " + $(if ($supOk) { "rodando (pid $supPid)" } else { 'PARADO' })

$nodes = @(Get-Process node -ErrorAction SilentlyContinue)
"Processos node: " + (($nodes | ForEach-Object { $_.Id }) -join ', ')
$tunnels = @(Get-Process cloudflared -ErrorAction SilentlyContinue)
"cloudflared: " + $(if ($tunnels) { (($tunnels | ForEach-Object { $_.Id }) -join ', ') } else { 'PARADO' })

$url = if (Test-Path $urlFile) { (Get-Content $urlFile -Raw).Trim() } else { '' }
"URL pública: " + $(if ($url) { $url } else { 'indisponível' })

try {
    $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3000/api/health' -TimeoutSec 5
    "Servidor local: OK  " + $r.Content
} catch { "Servidor local: SEM RESPOSTA" }

if ($url) {
    try {
        $env:HTTP_PROXY = ''; $env:HTTPS_PROXY = ''; $env:http_proxy = ''; $env:https_proxy = ''
        $r = Invoke-WebRequest -UseBasicParsing ($url + '/api/health') -TimeoutSec 15
        "Servidor público: OK  " + $r.Content
    } catch { "Servidor público: SEM RESPOSTA (" + $_.Exception.Message.Split([Environment]::NewLine)[0] + ')' }
}
""
"Ultimas linhas do log:"
Get-Content (Join-Path $root 'data\supervisor.log') -Tail 6 -ErrorAction SilentlyContinue
