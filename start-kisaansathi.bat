@echo off
rem Double-click to run Kisaan Sathi: installs dependencies on first run,
rem starts the app (website + /api server) and opens it in your browser.
title Kisaan Sathi
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node

if exist node_modules goto :env
echo Installing dependencies - first run only, this can take a few minutes...
call npm install
if errorlevel 1 goto :install_failed

:env
if not exist .env.local copy .env.example .env.local >nul

echo.
echo Starting Kisaan Sathi... your browser will open automatically.
echo Keep this window open while using the app. Close it to stop Kisaan Sathi.
echo.
call npx vite --open
pause
exit /b 0

:no_node
echo Node.js is not installed.
echo Download and install it from https://nodejs.org - version 22.18 or newer - then run this file again.
pause
exit /b 1

:install_failed
echo Installing dependencies failed. Check your internet connection and try again.
pause
exit /b 1
