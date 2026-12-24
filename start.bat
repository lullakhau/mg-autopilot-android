@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 20 or newer from https://nodejs.org, then run this again. & pause & exit /b 1)
if not exist node_modules call npm install --omit=dev
start "" http://localhost:7777
node server/index.js
pause
