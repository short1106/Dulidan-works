@echo off
rem Startet Vertex wie beim allerersten Mal (Start-Animation und Moduswahl),
rem in einem eigenen Test-Ordner. Deine echten Einstellungen bleiben unberuehrt.
chcp 65001 >nul
cd /d "%~dp0"
set "VERTEX_USER_DATA=%TEMP%\Dulidan-Vertex-Test-%RANDOM%"
call "Vertex starten.bat"
