#requires -RunAsAdministrator
<#
.SYNOPSIS
    Instalador de NetbooksLa35 para Windows Server.

.DESCRIPTION
    Deja funcionando la aplicación Python + MySQL/MariaDB de NetbooksLa35:
    verifica privilegios, resuelve el código fuente, instala/verifica Python y
    MySQL, crea la base y su usuario, copia la app, genera el .env con una
    contraseña aleatoria, la deja corriendo al iniciar Windows, abre el puerto
    en el firewall, crea accesos directos y comprueba que responda.

    Es idempotente: se puede volver a ejecutar sin duplicar datos ni romper la base.

.PARAMETER SourceDir
    Carpeta con el código del proyecto (debe contener server.py).
    Por defecto usa la carpeta del propio script.

.PARAMETER ConDemo
    Carga también los datos de demostración (préstamos de ejemplo).
    Por defecto la instalación queda limpia, sin préstamos de ejemplo.

.PARAMETER Port
    Puerto HTTP de la aplicación (por defecto 8052).

.PARAMETER InstallDir
    Carpeta de instalación (por defecto, la carpeta de programas de Windows).

.PARAMETER MysqlRootPassword
    Contraseña del usuario root de MySQL. Si está vacía se prueba sin contraseña.

.PARAMETER PythonInstaller
    Ruta a un instalador oficial de Python (.exe) si no hay winget en el servidor.

.PARAMETER MysqlInstaller
    Ruta a un MSI de MariaDB/MySQL si no hay winget en el servidor.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\Instalar-NetbooksLa35.ps1

.EXAMPLE
    .\Instalar-NetbooksLa35.ps1 -SourceDir "D:\app" -Port 8052 -MysqlRootPassword "clave"
#>
[CmdletBinding()]
param(
    [string]$SourceDir = "",
    [switch]$ConDemo,
    [int]$Port = 8052,
    [string]$InstallDir = (Join-Path $env:ProgramFiles "NetbooksLa35"),
    [string]$MysqlRootPassword = "",
    [string]$PythonInstaller = "",
    [string]$MysqlInstaller = ""
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

if (-not [Environment]::Is64BitOperatingSystem) {
    throw "NetbooksLa35 necesita una versión de Windows de 64 bits; esta computadora tiene Windows de 32 bits."
}

# --------------------------------------------------------------------------
# Constantes y registro
# --------------------------------------------------------------------------
$AppName = "NetbooksLa35"
$DataDir = Join-Path $env:ProgramData $AppName
$LogDir = Join-Path $DataDir "logs"
$LogFile = Join-Path $LogDir ("instalacion-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
$TaskName = "NetbooksLa35"
$PasswordFile = Join-Path $DataDir "mysql-password.txt"
$LauncherFile = Join-Path $DataDir "iniciar-app.cmd"

New-Item -ItemType Directory -Path $LogDir -Force | Out-Null

function Write-Log {
    param([string]$Mensaje, [string]$Nivel = "INFO")
    $linea = "[{0}] {1,-5} {2}" -f (Get-Date -Format "HH:mm:ss"), $Nivel, $Mensaje
    Write-Host $linea
    Add-Content -Path $LogFile -Value $linea -Encoding UTF8
}

function New-Secreto {
    param([int]$Largo = 24)
    $caracteres = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] $Largo
    $rng.GetBytes($bytes)
    $texto = ""
    foreach ($b in $bytes) { $texto += $caracteres[$b % $caracteres.Length] }
    return $texto
}

# --------------------------------------------------------------------------
# 1. Privilegios
# --------------------------------------------------------------------------
$identidad = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identidad)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Este instalador debe ejecutarse como Administrador."
}
Write-Log "Instalación de $AppName iniciada por $($identidad.Name)."

# --------------------------------------------------------------------------
# 2. Código fuente
# --------------------------------------------------------------------------
function Resolve-SourceDir {
    param([string]$Indicada)
    $bases = @()
    if ($Indicada) { $bases += $Indicada }
    if ($PSScriptRoot) { $bases += $PSScriptRoot }
    if ($PWD) { $bases += $PWD.Path }
    foreach ($base in $bases) {
        if (-not $base) { continue }
        $carpeta = $base
        for ($nivel = 0; $nivel -lt 3 -and $carpeta; $nivel++) {
            if ((Test-Path (Join-Path $carpeta "server.py")) -and (Test-Path (Join-Path $carpeta "database\mysql\esquema_mysql.sql"))) {
                return (Resolve-Path $carpeta).Path
            }
            $carpeta = Split-Path $carpeta -Parent
        }
    }
    throw "No se encontró el código del proyecto. Pasá -SourceDir con la carpeta que contiene server.py y database\mysql\esquema_mysql.sql."
}

$Origen = Resolve-SourceDir $SourceDir
Write-Log "Código fuente: $Origen"

# --------------------------------------------------------------------------
# Accesos directos: se crean al principio para que existan aunque falle
# un paso posterior. Escritorio público (todas las cuentas), escritorio del
# usuario que instala y menú Inicio.
# --------------------------------------------------------------------------
function Crear-AccesosDirectos {
    param([int]$Puerto)
    $url = "http://localhost:$Puerto/"
    $destinos = @(
        [Environment]::GetFolderPath("CommonDesktopDirectory"),
        [Environment]::GetFolderPath("Desktop"),
        (Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs")
    ) | Where-Object { $_ } | Select-Object -Unique
    foreach ($carpeta in $destinos) {
        try {
            if (-not (Test-Path $carpeta)) { New-Item -ItemType Directory -Path $carpeta -Force | Out-Null }
            $archivo = Join-Path $carpeta "NetbooksLa35.url"
            Set-Content -Path $archivo -Value "[InternetShortcut]`r`nURL=$url`r`n" -Encoding ASCII
            Write-Log "Acceso directo creado: $archivo"
        } catch {
            Write-Log "No se pudo crear el acceso directo en ${carpeta}: $($_.Exception.Message)" "WARN"
        }
    }
}
Crear-AccesosDirectos -Puerto $Port

Write-Host ""
Write-Host "================== DÓNDE QUEDA LA APP ==================" -ForegroundColor Cyan
Write-Host " Carpeta de la app : $InstallDir"
Write-Host " Página            : http://localhost:$Port/"
Write-Host " Acceso directo    : $([Environment]::GetFolderPath('CommonDesktopDirectory'))\NetbooksLa35.url"
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host ""

# --------------------------------------------------------------------------
# 3. Python
# --------------------------------------------------------------------------
function Actualizar-Path {
    $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machine;$user"
}

function Get-Pythons {
    # Todas las instalaciones de Python visibles, sin el alias de la Microsoft Store.
    $lista = @()
    foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramW6432)) {
        if (-not $base) { continue }
        $lista += Get-ChildItem -Path (Join-Path $base "Python*\python.exe") -ErrorAction SilentlyContinue |
            ForEach-Object { $_.FullName }
    }
    $comando = Get-Command python.exe -ErrorAction SilentlyContinue
    if ($comando -and $comando.Source -notlike "*\WindowsApps\*") { $lista += $comando.Source }
    return ($lista | Select-Object -Unique)
}

function Buscar-Python {
    # Solo instalaciones para todos los usuarios: la tarea programada corre como
    # SYSTEM y no conviene depender de un Python dentro de una carpeta de usuario.
    $mejor = $null
    $mejorVersion = [version]"0.0"
    foreach ($candidato in (Get-Pythons | Where-Object { $_ -notlike "*\Users\*" })) {
        $version = Version-Python $candidato
        if ($version -gt $mejorVersion) { $mejor = $candidato; $mejorVersion = $version }
    }
    return $mejor
}

function Version-Python {
    param([string]$Exe)
    if (-not $Exe) { return [version]"0.0" }
    $texto = & $Exe -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
    if (-not $texto) { return [version]"0.0" }
    try { return [version](($texto | Select-Object -First 1).Trim()) } catch { return [version]"0.0" }
}

$Python = Buscar-Python
if ((Version-Python $Python) -lt [version]"3.10") {
    Write-Log "Falta Python 3.10+ para todos los usuarios. Instalando..." "WARN"
    if ($PythonInstaller -and (Test-Path $PythonInstaller)) {
        Start-Process -FilePath $PythonInstaller -ArgumentList "/quiet InstallAllUsers=1 PrependPath=1 Include_test=0" -Wait
    } elseif (Get-Command winget -ErrorAction SilentlyContinue) {
        & winget install --id Python.Python.3.12 -e --scope machine --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
    } else {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $descarga = Join-Path $env:TEMP "python-3.12.7-amd64.exe"
        Write-Log "Descargando Python 3.12.7 desde python.org..."
        Invoke-WebRequest -Uri "https://www.python.org/ftp/python/3.12.7/python-3.12.7-amd64.exe" -OutFile $descarga -UseBasicParsing
        Start-Process -FilePath $descarga -ArgumentList "/quiet InstallAllUsers=1 PrependPath=1 Include_test=0" -Wait
    }
    Actualizar-Path
    $Python = Buscar-Python
}
$VersionPython = Version-Python $Python
if ($VersionPython -lt [version]"3.10") { throw "No se pudo dejar una versión de Python 3.10 o superior disponible (se encontró: $Python)." }
Write-Log "Python: $Python (versión $VersionPython)"

# --------------------------------------------------------------------------
# 4. MySQL / MariaDB
# --------------------------------------------------------------------------
function Buscar-Xampp {
    # XAMPP es portable: puede estar en cualquier unidad o carpeta.
    $candidatos = @()
    if ($env:XAMPP_HOME) { $candidatos += $env:XAMPP_HOME }
    $candidatos += (Join-Path $env:SystemDrive "xampp")
    foreach ($unidad in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) {
        if ($unidad.Root -match '^[A-Za-z]:\\$') { $candidatos += (Join-Path $unidad.Root "xampp") }
    }
    foreach ($carpeta in ($candidatos | Where-Object { $_ } | Select-Object -Unique)) {
        if (Test-Path (Join-Path $carpeta "mysql\bin\mysqld.exe")) { return (Resolve-Path $carpeta).Path }
    }
    return $null
}

$Xampp = Buscar-Xampp
if ($Xampp) { Write-Log "XAMPP encontrado en $Xampp" }

function Encontrar-ClienteMysql {
    $comando = Get-Command mysql.exe -ErrorAction SilentlyContinue
    if ($comando) { return $comando.Source }
    $candidatos = @()
    if ($Xampp) { $candidatos += (Join-Path $Xampp "mysql\bin\mysql.exe") }
    $candidatos += (Join-Path $env:ProgramFiles "MariaDB*\bin\mysql.exe")
    $candidatos += (Join-Path $env:ProgramFiles "MySQL\MySQL Server*\bin\mysql.exe")
    foreach ($patron in $candidatos) {
        $encontrado = Get-ChildItem -Path $patron -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($encontrado) { return $encontrado.FullName }
    }
    return $null
}

function Puerto-Abierto {
    param([int]$Puerto)
    try {
        $cliente = New-Object System.Net.Sockets.TcpClient
        $resultado = $cliente.BeginConnect("127.0.0.1", $Puerto, $null, $null)
        $abierto = $resultado.AsyncWaitHandle.WaitOne(2000, $false)
        $cliente.Close()
        return $abierto
    } catch { return $false }
}

function Base-Mysql-Corriendo {
    if (Puerto-Abierto 3306) { return $true }
    if (Get-Process mysqld, mariadbd -ErrorAction SilentlyContinue) { return $true }
    $servicio = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "mysql|mariadb" -and $_.Status -eq "Running" }
    return [bool]$servicio
}

function Iniciar-ServicioXampp {
    param([string]$Nombre, [string]$Exe, [string[]]$Argumentos = @(), [int]$Puerto)
    if (-not (Test-Path $Exe)) { return $false }
    if (Puerto-Abierto $Puerto) { Write-Log "$Nombre ya está corriendo (puerto $Puerto)."; return $true }
    Write-Log "Iniciando $Nombre de XAMPP: $Exe"
    if ($Argumentos.Count -gt 0) {
        Start-Process -FilePath $Exe -ArgumentList $Argumentos -WindowStyle Hidden | Out-Null
    } else {
        Start-Process -FilePath $Exe -WindowStyle Hidden | Out-Null
    }
    for ($i = 0; $i -lt 15 -and -not (Puerto-Abierto $Puerto); $i++) { Start-Sleep -Seconds 1 }
    if (Puerto-Abierto $Puerto) { Write-Log "$Nombre quedó escuchando en el puerto $Puerto." }
    else { Write-Log "$Nombre no respondió en el puerto $Puerto." "WARN" }
    return (Puerto-Abierto $Puerto)
}

if ($Xampp) {
    $myIni = Join-Path $Xampp "mysql\bin\my.ini"
    $null = Iniciar-ServicioXampp -Nombre "MySQL" -Exe (Join-Path $Xampp "mysql\bin\mysqld.exe") -Argumentos @("--defaults-file=`"$myIni`"", "--standalone") -Puerto 3306
    $null = Iniciar-ServicioXampp -Nombre "Apache" -Exe (Join-Path $Xampp "apache\bin\httpd.exe") -Puerto 80
}

if (-not (Base-Mysql-Corriendo)) {
    # Si hay un servicio de MySQL/MariaDB instalado pero detenido, se intenta arrancar.
    foreach ($servicio in (Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "mysql|mariadb" })) {
        Write-Log "Iniciando el servicio $($servicio.Name)..."
        try { Start-Service -Name $servicio.Name } catch { Write-Log "No se pudo iniciar $($servicio.Name): $($_.Exception.Message)" "WARN" }
    }
    for ($i = 0; $i -lt 30 -and -not (Base-Mysql-Corriendo); $i++) { Start-Sleep -Seconds 2 }
}

if (-not (Base-Mysql-Corriendo)) {
    $servicioMysql = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "mysql|mariadb" }
    if ($servicioMysql) {
        throw "MySQL/MariaDB está instalado como servicio ($($servicioMysql.Name)) pero no arranca. Revisalo en services.msc y volvé a ejecutar el instalador."
    }
    if ($Xampp) {
        $mensajeXampp = "XAMPP está en $Xampp pero su MySQL no arrancó. Abrilo desde el panel de XAMPP, revisá que el puerto 3306 esté libre y volvé a intentar."
        $errorMysql = Join-Path $Xampp "mysql\data\mysql_error.log"
        if (Test-Path $errorMysql) {
            $ultimas = (Get-Content $errorMysql -Tail 40 |
                Where-Object { $_ -match '\[ERROR\]' } | Select-Object -Last 3) -join ' | '
            if ($ultimas) { $mensajeXampp += "`nÚltimo error de MySQL: $ultimas" }
        }
        throw $mensajeXampp
    }
    Write-Log "MySQL/MariaDB no está corriendo." "WARN"
    if ($MysqlInstaller -and (Test-Path $MysqlInstaller)) {
        Write-Log "Instalando MySQL/MariaDB desde $MysqlInstaller..."
        if ($MysqlInstaller -like "*.msi") {
            Start-Process msiexec.exe -ArgumentList "/i `"$MysqlInstaller`" /qn" -Wait
        } else {
            Start-Process -FilePath $MysqlInstaller -ArgumentList "/S" -Wait
        }
    } else {
        # MariaDB 10.11 LTS (versión estable y ampliamente usada), sin depender de winget.
        if (-not $MysqlRootPassword) {
            $MysqlRootPassword = New-Secreto 24
            [System.IO.File]::WriteAllText((Join-Path $DataDir "mysql-root.txt"), $MysqlRootPassword, [System.Text.Encoding]::ASCII)
            Write-Log "Se generó la contraseña de root de MariaDB en $DataDir\mysql-root.txt"
        }
        $msi = Join-Path $env:TEMP "mariadb-10.11.9-winx64.msi"
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Write-Log "Descargando MariaDB 10.11.9 (puede tardar unos minutos)..."
        Invoke-WebRequest -Uri "https://archive.mariadb.org/mariadb-10.11.9/winx64-packages/mariadb-10.11.9-winx64.msi" -OutFile $msi -UseBasicParsing
        Write-Log "Instalando MariaDB 10.11.9..."
        $proceso = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn PASSWORD=`"$MysqlRootPassword`" ALLOWREMOTEROOTACCESS=0 UTF8=1" -Wait -PassThru
        if ($proceso.ExitCode -notin 0, 3010) { throw "La instalación de MariaDB falló (código $($proceso.ExitCode))." }
    }
    # El MSI puede dejar el servicio detenido: se arranca y se espera.
    foreach ($servicio in (Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "mysql|mariadb" })) {
        if ($servicio.Status -ne "Running") {
            try { Start-Service -Name $servicio.Name } catch { Write-Log "No se pudo iniciar $($servicio.Name): $($_.Exception.Message)" "WARN" }
        }
    }
    for ($i = 0; $i -lt 60 -and -not (Base-Mysql-Corriendo); $i++) { Start-Sleep -Seconds 2 }
}
if (-not (Base-Mysql-Corriendo)) { throw "MySQL/MariaDB no quedó disponible en el puerto 3306." }
$Mysql = Encontrar-ClienteMysql
if (-not $Mysql) { throw "MySQL está corriendo pero no se encontró el cliente mysql.exe." }
Write-Log "Cliente MySQL: $Mysql"

# --------------------------------------------------------------------------
# 5. Base de datos y usuario de la app
# --------------------------------------------------------------------------
function Invoke-Mysql {
    param([string]$Sql, [string]$Usuario, [string]$Clave)
    $cnf = Join-Path $env:TEMP ("nb_mysql_" + [guid]::NewGuid().ToString("N") + ".cnf")
    $contenido = "[client]`r`nuser=$Usuario`r`npassword=$Clave`r`nhost=127.0.0.1`r`nport=3306`r`n"
    [System.IO.File]::WriteAllText($cnf, $contenido, [System.Text.Encoding]::ASCII)
    try {
        $salida = & $Mysql "--defaults-extra-file=$cnf" "--batch" "--skip-column-names" -e $Sql 2>&1
        if ($LASTEXITCODE -ne 0) { throw "MySQL: $salida" }
        return $salida
    } finally {
        Remove-Item $cnf -Force -ErrorAction SilentlyContinue
    }
}

$rootClaves = @()
if ($MysqlRootPassword) { $rootClaves += $MysqlRootPassword }
$rootClaves += ""
$rootOk = $null
foreach ($clave in $rootClaves) {
    try {
        Invoke-Mysql -Sql "SELECT 1;" -Usuario "root" -Clave $clave | Out-Null
        $rootOk = $clave
        break
    } catch { }
}
if ($null -eq $rootOk) {
    throw "No se pudo entrar a MySQL como root. Pasá -MysqlRootPassword con la contraseña correcta."
}

if (Test-Path $PasswordFile) {
    $ClaveApp = (Get-Content $PasswordFile -Raw).Trim()
} else {
    $ClaveApp = New-Secreto 24
    [System.IO.File]::WriteAllText($PasswordFile, $ClaveApp, [System.Text.Encoding]::ASCII)
}
if (-not $ClaveApp) { $ClaveApp = New-Secreto 24; [System.IO.File]::WriteAllText($PasswordFile, $ClaveApp, [System.Text.Encoding]::ASCII) }

Invoke-Mysql -Usuario "root" -Clave $rootOk -Sql @"
CREATE DATABASE IF NOT EXISTS ``netbooksla35`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'netbooks'@'localhost' IDENTIFIED BY '$ClaveApp';
ALTER USER 'netbooks'@'localhost' IDENTIFIED BY '$ClaveApp';
GRANT ALL PRIVILEGES ON ``netbooksla35``.* TO 'netbooks'@'localhost';
FLUSH PRIVILEGES;
"@ | Out-Null
Write-Log "Base netbooksla35 y usuario netbooks listos."

# --------------------------------------------------------------------------
# 6. Copiar la aplicación
# --------------------------------------------------------------------------
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Disable-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue | Out-Null
}
$procesos = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$InstallDir*server.py*" }
foreach ($p in $procesos) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
if (Puerto-Abierto $Port) {
    throw "El puerto $Port ya está en uso (¿otra copia de NetbooksLa35 abierta?). Cerrala y volvé a intentar, o instalá con -Port <otro puerto>."
}

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
robocopy $Origen $InstallDir /E /XD "__pycache__" ".git" ".vercel" ".local" /XF ".env" "*.pyc" /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "No se pudo copiar la aplicación a $InstallDir (robocopy $LASTEXITCODE)." }
New-Item -ItemType Directory -Path (Join-Path $InstallDir "storage\danios") -Force | Out-Null
Write-Log "Aplicación copiada a $InstallDir"

# --------------------------------------------------------------------------
# 7. Dependencias de Python
# --------------------------------------------------------------------------
$env:PYTHONNOUSERSITE = "1"
& $Python -m pip install --disable-pip-version-check --quiet pymysql
if ($LASTEXITCODE -ne 0) {
    Write-Log "pip falló; intentando repararlo con ensurepip..." "WARN"
    & $Python -m ensurepip --upgrade | Out-Null
    & $Python -m pip install --disable-pip-version-check --quiet pymysql
}
if ($LASTEXITCODE -ne 0) { throw "No se pudo instalar pymysql." }
& $Python -c "import pymysql" 2>$null
if ($LASTEXITCODE -ne 0) { throw "pymysql no carga después de instalarlo." }
Write-Log "Dependencia pymysql instalada."

# --------------------------------------------------------------------------
# 8. Archivo .env
# --------------------------------------------------------------------------
$envTexto = @"
# Configuración de MySQL/MariaDB generada por el instalador.
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=netbooks
MYSQL_PASSWORD=$ClaveApp
MYSQL_DATABASE=netbooksla35
"@
[System.IO.File]::WriteAllText((Join-Path $InstallDir ".env"), $envTexto + "`r`n", [System.Text.Encoding]::ASCII)
# El .env y la contraseña de MySQL solo deben leerlos SYSTEM y los administradores.
# Se usan SID (*S-1-5-18 = SYSTEM, *S-1-5-32-544 = Administradores) porque los
# nombres de grupo cambian según el idioma de Windows.
$errorPrevio = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    & icacls.exe (Join-Path $InstallDir ".env") /inheritance:r /grant:r "*S-1-5-18:(R)" "*S-1-5-32-544:(F)" 2>&1 | Out-Null
    & icacls.exe $PasswordFile /inheritance:r /grant:r "*S-1-5-18:(R)" "*S-1-5-32-544:(F)" 2>&1 | Out-Null
} catch {
    Write-Log "No se pudieron restringir los permisos del .env: $($_.Exception.Message)" "WARN"
} finally {
    $ErrorActionPreference = $errorPrevio
}
Write-Log "Archivo .env generado."

# --------------------------------------------------------------------------
# 9. Esquema, migraciones y datos iniciales
# --------------------------------------------------------------------------
Push-Location $InstallDir
try {
    $argumentos = @((Join-Path $InstallDir "database\crear_base.py"))
    if (-not $ConDemo) { $argumentos += "--sin-demo" }
    & $Python @argumentos
    if ($LASTEXITCODE -ne 0) { throw "Falló la creación de la base (crear_base.py)." }
} finally {
    Pop-Location
}
Write-Log "Esquema, migraciones y datos iniciales aplicados."

# --------------------------------------------------------------------------
# 10. Arranque automático (Tarea Programada)
# --------------------------------------------------------------------------
$cmdLauncher = @"
@echo off
set PYTHONNOUSERSITE=1
cd /d "$InstallDir"
set ESPERA=0
:esperar_mysql
powershell -NoProfile -Command "try { `$c = New-Object Net.Sockets.TcpClient; `$c.Connect('127.0.0.1', 3306); `$c.Close(); exit 0 } catch { exit 1 }"
if not errorlevel 1 goto mysql_listo
set /a ESPERA+=1
if %ESPERA% GEQ 60 goto mysql_listo
timeout /t 2 /nobreak >nul
goto esperar_mysql
:mysql_listo
"$Python" server.py --host 0.0.0.0 --port $Port >> "$LogDir\app.log" 2>&1
"@
[System.IO.File]::WriteAllText($LauncherFile, $cmdLauncher, [System.Text.Encoding]::ASCII)

$accion = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$LauncherFile`"" -WorkingDirectory $InstallDir
$disparador = New-ScheduledTaskTrigger -AtStartup
$principalTarea = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$configuracion = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $TaskName -Action $accion -Trigger $disparador -Principal $principalTarea -Settings $configuracion -Description "Servidor de la aplicación NetbooksLa35" -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Log "Tarea programada '$TaskName' creada (inicio automático al arrancar Windows) y ejecutada."

if ($Xampp) {
    $TaskNameXampp = "$TaskName-XAMPP"
    $LauncherXampp = Join-Path $DataDir "iniciar-xampp.ps1"
    $mysqldXampp = Join-Path $Xampp "mysql\bin\mysqld.exe"
    $myIniXampp = Join-Path $Xampp "mysql\bin\my.ini"
    $httpdXampp = Join-Path $Xampp "apache\bin\httpd.exe"
    $cmdXampp = "Start-Process -WindowStyle Hidden -FilePath '$mysqldXampp' -ArgumentList '--defaults-file=$myIniXampp','--standalone'`r`nif (Test-Path '$httpdXampp') { Start-Process -WindowStyle Hidden -FilePath '$httpdXampp' }`r`n"
    [System.IO.File]::WriteAllText($LauncherXampp, $cmdXampp, [System.Text.Encoding]::ASCII)
    $accionXampp = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$LauncherXampp`""
    Register-ScheduledTask -TaskName $TaskNameXampp -Action $accionXampp -Trigger (New-ScheduledTaskTrigger -AtStartup) -Principal $principalTarea -Settings $configuracion -Description "MySQL y Apache de XAMPP para NetbooksLa35" -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskNameXampp
    Write-Log "Tarea '$TaskNameXampp' creada (MySQL y Apache al iniciar Windows)."
}

# --------------------------------------------------------------------------
# 11. Firewall
# --------------------------------------------------------------------------
try {
    $regla = "NetbooksLa35 (TCP $Port)"
    if (-not (Get-NetFirewallRule -DisplayName $regla -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $regla -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Any | Out-Null
        Write-Log "Regla de firewall creada para el puerto $Port."
    } else {
        Write-Log "La regla de firewall ya existía."
    }
} catch {
    Write-Log "No se pudo crear la regla de firewall: $($_.Exception.Message)" "WARN"
}

# --------------------------------------------------------------------------
# 13. Comprobación final
# --------------------------------------------------------------------------
$ok = $false
for ($i = 1; $i -le 30; $i++) {
    Start-Sleep -Seconds 2
    try {
        $respuesta = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/estado" -UseBasicParsing -TimeoutSec 5
        if ($respuesta.StatusCode -eq 200 -and $respuesta.Content -match '"ok"\s*:\s*true') { $ok = $true; break }
    } catch { }
}
if (-not $ok) {
    Write-Log "La aplicación no respondió. Revisá $LogDir\app.log" "ERROR"
    throw "Health check fallido en http://127.0.0.1:$Port/api/estado. Revisá el log de la app."
}

$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1).IPAddress
Write-Log "Health check OK en http://127.0.0.1:$Port/api/estado"
Write-Host ""
Write-Host "================== INSTALACIÓN COMPLETA =================="
Write-Host " Instalación : $InstallDir"
Write-Host " Log         : $LogFile"
Write-Host " Página      : http://localhost:$Port/  (abrila en el navegador)"
Write-Host " Escritorio  : $([Environment]::GetFolderPath('Desktop'))\NetbooksLa35.url"
Write-Host " URL local   : http://localhost:$Port/"
if ($ip) { Write-Host " URL LAN     : http://${ip}:$Port/" }
Write-Host " Servicio    : Tarea programada '$TaskName' (inicio automático)"
Write-Host " Credenciales: usuario admin, la contraseña del administrador"
Write-Host " Datos/logs  : $DataDir"
Write-Host "=========================================================="
