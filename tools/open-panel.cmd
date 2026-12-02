@echo off
chcp 936 >nul
title TikTok 广告监控面板

set "ROOT=%~dp0.."
set "PANEL=%ROOT%\tools\panel-preview.mjs"
set "SHOP=%ROOT%\tools\shop-server.mjs"
set "NODE_EXE=C:\Users\Administrator\AppData\Roaming\npm\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

netstat -ano | findstr /C:"127.0.0.1:7890" | findstr /C:"LISTENING" >nul
if errorlevel 1 echo [提示] 代理 7890 没在运行，面板能开但拉不到数据

call :ensure 8795 "%PANEL%" 广告控制台
call :ensure 8787 "%SHOP%" 店铺控制台

echo.
echo   广告控制台 : http://127.0.0.1:8795/
echo   店铺控制台 : http://127.0.0.1:8787/
start "" "http://127.0.0.1:8795/"
timeout /t 2 >nul
exit /b 0

:ensure
set "PORT=%~1"
set "SCRIPT=%~2"
set "LABEL=%~3"
set "LOG=%TEMP%\tt-%PORT%.log"
netstat -ano | findstr /C:":%PORT%" | findstr /C:"LISTENING" >nul
if not errorlevel 1 (
  echo [已运行] %LABEL% ^(端口 %PORT%^)
  exit /b 0
)
if not exist "%SCRIPT%" (
  echo [错误] 找不到 %SCRIPT%
  exit /b 1
)
echo [启动中] %LABEL% ...
start "" /b "%NODE_EXE%" "%SCRIPT%" --port %PORT% --no-scan > "%LOG%" 2>&1
timeout /t 7 >nul
netstat -ano | findstr /C:":%PORT%" | findstr /C:"LISTENING" >nul
if not errorlevel 1 (
  echo [成功] %LABEL%
) else (
  echo [失败] %LABEL%，日志: %LOG%
)
exit /b 0