@echo off
cd /d "%~dp0"
powershell -NoProfile -File scripts\wifi.ps1 -Build
pause
