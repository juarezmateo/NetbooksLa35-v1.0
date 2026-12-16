@echo off
rem Instalador de NetbooksLa35: se puede ejecutar desde cualquier ubicacion.
rem Uso:  cd "Instalador Server"  ^&^&  instalar.cmd
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" %*
pause
