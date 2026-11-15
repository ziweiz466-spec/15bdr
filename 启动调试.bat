@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 15块组乐队 - 调试启动器

echo ==========================================
echo   15块组乐队 - 调试启动器
echo   开发服务器：http://127.0.0.1:5173
echo   关闭本窗口或按 Ctrl+C 即可停止
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 没有找到 Node.js，请先安装 Node.js 20 或更高版本。
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [错误] 没有找到 npm。
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo 首次运行，正在安装依赖，这一步可能需要几分钟...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，请查看上面的报错。
    pause
    exit /b 1
  )
)

echo 正在启动开发服务器，稍后会自动打开调试入口...
if not defined DEBUG_NO_OPEN start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{$r=Invoke-WebRequest 'http://127.0.0.1:5173/debug.html' -UseBasicParsing -TimeoutSec 1; if($r.StatusCode -eq 200){Start-Process 'http://127.0.0.1:5173/debug.html'; break}}catch{}; Start-Sleep -Milliseconds 500}"

call npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
echo.
echo 开发服务器已停止。
pause
