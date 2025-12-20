@echo off
chcp 65001 >nul
title Jimeng AI Tool - Server (Auto Restart)
color 0A
cd /d "%~dp0"

echo.
echo ========================================
echo     Jimeng AI Tool Server
echo     自动重启模式
echo ========================================
echo.

:: 检查 Node.js
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未找到 Node.js！
    echo 请先安装 Node.js: https://nodejs.org
    pause
    exit /b 1
)

:: 检查端口占用
echo [1/3] 检查端口 8080...
netstat -ano | findstr :8080 >nul
if %errorlevel% == 0 (
    echo [警告] 端口 8080 已被占用！
    echo.
    echo 正在查找占用端口的进程...
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8080') do (
        tasklist /FI "PID eq %%a" /FO TABLE
    )
    echo.
    echo 请关闭占用端口的程序后再试。
    pause
    exit /b 1
)
echo [✓] 端口 8080 可用

:: 检查依赖
echo [2/3] 检查依赖包...
if not exist "node_modules" (
    echo [提示] 依赖未安装，正在安装...
    call npm install
    if %errorlevel% neq 0 (
        echo [错误] 依赖安装失败！
        pause
        exit /b 1
    )
)
echo [✓] 依赖检查完成

:: 启动服务器（带自动重启）
echo [3/3] 启动服务器（自动重启模式）...
echo.
echo ════════════════════════════════════════
echo 提示: 按 Ctrl+C 可停止服务器
echo ════════════════════════════════════════
echo.

:restart
echo [%date% %time%] 正在启动服务器...
node server.js

:: 如果服务器退出，等待5秒后重启
if %errorlevel% neq 0 (
    echo.
    echo [%date% %time%] 服务器异常退出，5秒后自动重启...
    timeout /t 5 /nobreak >nul
    goto restart
) else (
    echo.
    echo [%date% %time%] 服务器正常退出
    pause
)


