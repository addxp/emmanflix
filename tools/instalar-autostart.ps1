# Instala (ou reinstala) o atalho de inicialização do EmmanFlix na pasta Inicializar do usuário.
# Não precisa de administrador: o EmmanFlix (servidor + túnel) sobe sozinho a cada logon no Windows.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File tools\instalar-autostart.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$vbs = Join-Path $root 'tools\launch-supervisor.vbs'
if (-not (Test-Path $vbs)) { throw "Não encontrei $vbs" }

$startup = [Environment]::GetFolderPath('Startup')
$launcher = Join-Path $startup 'EmmanFlixSupervisor.vbs'
$content = @"
' Inicia o supervisor do EmmanFlix em segundo plano (gerado por instalar-autostart.ps1).
CreateObject("WScript.Shell").Run "wscript.exe ""$vbs""", 0, False
"@
Set-Content -Path $launcher -Value $content -Encoding ASCII
Write-Output "Atalho de inicialização criado: $launcher"

# Sobe agora, se ainda não estiver rodando.
$pidFile = Join-Path $root 'data\supervisor.pid'
$alive = $false
if (Test-Path $pidFile) {
    $oldPid = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($oldPid -and (Get-Process -Id $oldPid -ErrorAction SilentlyContinue)) { $alive = $true }
}
if (-not $alive) {
    Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + $vbs + '"') -WindowStyle Hidden
    Write-Output 'Supervisor iniciado agora.'
} else {
    Write-Output "Supervisor já está rodando (pid $oldPid)."
}
