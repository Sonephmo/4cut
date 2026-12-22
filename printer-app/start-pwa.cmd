@echo off
cd /d "%~dp0"
if not exist node_modules (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
node pwa.mjs %*
:failed
pause
