@echo off
title Undertow
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing, one time only...
  call npm install --no-fund --no-audit || (pause & exit /b 1)
)
if not exist dist\index.html (
  echo Building, one time only...
  call npm run build || (pause & exit /b 1)
)
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
node server/index.ts
pause
