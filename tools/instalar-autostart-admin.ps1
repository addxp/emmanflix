# Instalação completa (execute como Administrador):
#  - tarefa agendada que inicia o EmmanFlix no boot do Windows, antes do login (SYSTEM);
#  - regra de firewall liberando a porta 3000 na rede privada (acesso pela LAN);
#  - atalho na pasta Inicializar do usuário atual (caso a tarefa seja removida).
# Uso: clique com o botão direito no PowerShell > Executar como administrador:
#      powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\emmanuel\cinelivre\tools\instalar-autostart-admin.ps1
$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw 'Execute este script como Administrador.' }

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$vbs = Join-Path $root 'tools\launch-supervisor.vbs'
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
if (-not (Test-Path $vbs)) { throw "Não encontrei $vbs" }

# 1) Tarefa de boot como SYSTEM
$tr = '"' + $wscript + '" "' + $vbs + '"'
& schtasks.exe /Create /TN 'EmmanFlix' /TR $tr /SC ONSTART /RU 'SYSTEM' /RL HIGHEST /F | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar a tarefa agendada EmmanFlix.' }
Write-Output 'Tarefa agendada "EmmanFlix" criada (inicia no boot, como SYSTEM).'

# 2) Firewall (LAN)
$existing = Get-NetFirewallRule -DisplayName 'EmmanFlix (Node.js)' -ErrorAction SilentlyContinue
if (-not $existing) {
    New-NetFirewallRule -DisplayName 'EmmanFlix (Node.js)' -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private | Out-Null
    Write-Output 'Regra de firewall criada (TCP 3000, rede privada).'
} else {
    Write-Output 'Regra de firewall já existia.'
}

# 3) Inicia a tarefa agora (se o supervisor atual estiver rodando, ele sai sozinho pelo PID)
$pidFile = Join-Path $root 'data\supervisor.pid'
if (Test-Path $pidFile) {
    $oldPid = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($oldPid -and (Get-Process -Id $oldPid -ErrorAction SilentlyContinue)) {
        Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    }
}
& schtasks.exe /Run /TN 'EmmanFlix' | Out-Null
Write-Output 'Tarefa iniciada. O EmmanFlix agora sobe sozinho a cada boot do Windows.'
Write-Output 'Para remover depois: schtasks /Delete /TN EmmanFlix /F  (como administrador)'
