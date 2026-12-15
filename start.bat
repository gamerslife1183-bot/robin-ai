@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing Robin.ai (first run)...
  call npm ci --omit=dev --no-audit --no-fund
)
start "" http://localhost:4477
node server.js
pause
