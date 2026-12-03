@echo off
title Fifteen Yuan Band - Launcher
cd /d "%~dp0"

echo Starting Vite dev server...
echo.

start /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:5173"
call npm run dev

echo.
echo Server stopped.
pause
