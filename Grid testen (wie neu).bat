@echo off
rem Startet Grid wie beim allerersten Mal (Start-Animation und Moduswahl),
rem in einem eigenen Test-Ordner. Deine echten Einstellungen bleiben unberuehrt.
chcp 65001 >nul
cd /d "%~dp0"
set "GRID_USER_DATA=%TEMP%\Dulidan-Grid-Test-%RANDOM%"
call "Grid starten.bat"
