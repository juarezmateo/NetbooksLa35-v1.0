# Lanzador a prueba de errores del instalador de NetbooksLa35.
# Se ubica siempre en su propia carpeta, pide permisos de administrador si
# hacen falta y le pasa al instalador la carpeta de la app (la carpeta padre),
# sin importar donde este guardado el proyecto.
[CmdletBinding()]
param(
    [int]$Port = 8052,
    [string]$InstallDir = "C:\Program Files\NetbooksLa35",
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

$esAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $esAdmin) {
    Write-Host 'Se necesitan permisos de administrador: aceptá el aviso de Windows (UAC)...' -ForegroundColor Yellow
    $argumentosElevados = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    foreach ($par in $PSBoundParameters.GetEnumerator()) {
        if ($par.Value -is [System.Management.Automation.SwitchParameter]) {
            if ($par.Value.IsPresent) { $argumentosElevados += "-$($par.Key)" }
        } else {
            $argumentosElevados += "-$($par.Key)"
            $argumentosElevados += "`"$($par.Value)`""
        }
    }
    Start-Process powershell -Verb RunAs -Wait -ArgumentList $argumentosElevados
    exit
}

$parametros = @{ SourceDir = $raizApp }
foreach ($par in $PSBoundParameters.GetEnumerator()) { $parametros[$par.Key] = $par.Value }

Write-Host "Instalando NetbooksLa35 desde: $raizApp" -ForegroundColor Cyan
& $instalador @parametros
