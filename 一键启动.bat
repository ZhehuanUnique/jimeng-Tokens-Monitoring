@echo off
chcp 65001 >nul
title 即梦积分监控服务器
color 0A
cd /d "%~dp0"

echo.
echo ========================================
echo     即梦积分监控服务器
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

:: 检查并安装依赖
if not exist "node_modules" (
    echo [提示] 正在安装依赖包，请稍候...
    call npm install
    if %errorlevel% neq 0 (
        echo [错误] 依赖安装失败！
        pause
        exit /b 1
    )
    echo [完成] 依赖安装完成
    echo.
)

:: 检查端口
netstat -ano | findstr :8080 >nul
if %errorlevel% == 0 (
    echo [提示] 端口 8080 已被占用，正在尝试关闭...
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8080') do (
        taskkill /F /PID %%a >nul 2>&1
    )
    timeout /t 2 /nobreak >nul
)

:: 启动服务器
echo [启动] 正在启动服务器...
echo.
echo 访问地址: http://localhost:8080
echo 管理界面: http://localhost:8080/admin.html
echo.
echo 按 Ctrl+C 可停止服务器
echo.
echo ========================================
echo.

node server.js

pause


