# Lanzador a prueba de errores del instalador de NetbooksLa35.
# Se ubica siempre en su propia carpeta, pide permisos de administrador si
# hacen falta y le pasa al instalador la carpeta de la app (la carpeta padre),
# sin importar donde este guardado el proyecto.
[CmdletBinding()]
param(
    [int]$Port = 8052,
    [string]$InstallDir = (Join-Path $env:ProgramFiles "NetbooksLa35"),
    [string]$MysqlRootPassword = "",
    [string]$PythonInstaller = "",
    [string]$MysqlInstaller = "",
    [switch]$ConDemo
)

$ErrorActionPreference = 'Stop'
$instalador = Join-Path $PSScriptRoot 'Instalar-NetbooksLa35.ps1'
$raizApp = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent

if (-not (Test-Path $instalador)) {
    throw "No se encontró el instalador: $instalador"
}
if (-not (Test-Path (Join-Path $raizApp 'server.py'))) {
    throw "No se encontró la app en $raizApp. Copiá la carpeta 'Instalador Server' dentro de la carpeta de la app."
}

$identidad = [Security.Principal.WindowsIdentity]::GetCurrent()
$esAdmin = ([Security.Principal.WindowsPrincipal]$identidad).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $esAdmin) {
    # Candado: si la ventana elevada vuelve sin permisos (UAC desactivado, aviso
    # rechazado o cuenta estándar) se corta acá y no se abren más ventanas.
    if ($env:NETBOOKSLA35_ELEVACION -eq '1') {
        Write-Host 'Windows no otorgó los permisos de administrador: no apareció el aviso (UAC) o no se aceptó.' -ForegroundColor Red
        Write-Host 'Si tu cuenta no es administrador, en el aviso de Windows podés escribir el usuario y la contraseña de un administrador. También podés activar el control de cuentas de usuario (UAC).' -ForegroundColor Yellow
        exit 1
    }
    Write-Host 'Se necesitan permisos de administrador: aceptá el aviso de Windows (UAC)...' -ForegroundColor Yellow
    $argumentosElevados = @('-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    foreach ($par in $PSBoundParameters.GetEnumerator()) {
        if ($par.Value -is [System.Management.Automation.SwitchParameter]) {
            if ($par.Value.IsPresent) { $argumentosElevados += "-$($par.Key)" }
        } else {
            $argumentosElevados += "-$($par.Key)"
            $argumentosElevados += "`"$($par.Value)`""
        }
    }
    $env:NETBOOKSLA35_ELEVACION = '1'
    try {
        $proceso = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList $argumentosElevados
    } catch {
        Write-Host 'No se pudo abrir el instalador con permisos de administrador (¿rechazaste el aviso de UAC?).' -ForegroundColor Red
        exit 1
    }
    if ($proceso.ExitCode -eq 0) {
        Write-Host 'Instalación completada. Podés cerrar esta ventana.' -ForegroundColor Green
    } else {
        Write-Host "La instalación no terminó bien (código $($proceso.ExitCode)). Revisá los mensajes y el log en C:\ProgramData\NetbooksLa35\logs" -ForegroundColor Red
    }
    exit $proceso.ExitCode
}

$parametros = @{ SourceDir = $raizApp }
foreach ($par in $PSBoundParameters.GetEnumerator()) { $parametros[$par.Key] = $par.Value }

Write-Host "Instalando NetbooksLa35 desde: $raizApp" -ForegroundColor Cyan
& $instalador @parametros
