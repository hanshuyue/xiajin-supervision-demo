@echo off
cd /d "%~dp0"
if not exist node_modules\vite\bin\vite.js call npm.cmd ci
call npm.cmd start
if errorlevel 1 (
 pause
 exit /b 1
)
start "" "http://127.0.0.1:5189/#/cockpit"
