@echo off
chcp 65001 >nul
cd /d "%~dp0"

:: 检查 Node.js
where node >nul 2>&1
if %errorlevel% neq 0 (
    msg * 错误：未找到 Node.js！请先安装 Node.js
    exit /b 1
)

:: 检查并安装依赖
if not exist "node_modules" (
    call npm install >nul 2>&1
)

:: 检查并关闭占用端口的进程
netstat -ano | findstr :8080 >nul
if %errorlevel% == 0 (
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8080') do (
        taskkill /F /PID %%a >nul 2>&1
    )
    timeout /t 2 /nobreak >nul
)

:: 后台启动服务器
start /B node server.js

:: 等待一下确保启动
timeout /t 3 /nobreak >nul

:: 检查是否启动成功
netstat -ano | findstr :8080 >nul
if %errorlevel% == 0 (
    msg * 服务器已启动！访问地址: http://localhost:8080
) else (
    msg * 服务器启动失败，请检查错误信息
)


