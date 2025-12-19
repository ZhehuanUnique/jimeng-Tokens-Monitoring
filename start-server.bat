@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================
echo 正在启动即梦AI工具服务器...
echo ========================================
echo.
echo 检查端口 8080...
netstat -ano | findstr :8080 >nul
if %errorlevel% == 0 (
    echo 警告: 端口 8080 已被占用！
    echo 请关闭占用该端口的程序后再试。
    pause
    exit /b 1
)
echo 端口 8080 可用
echo.
echo 正在启动服务器...
echo.
node server.js
if %errorlevel% neq 0 (
    echo.
    echo ========================================
    echo 启动失败！请检查错误信息 above.
    echo ========================================
    pause
)

