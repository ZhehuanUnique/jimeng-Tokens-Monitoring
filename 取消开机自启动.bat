@echo off
chcp 65001 >nul
title 取消开机自启动
color 0C
cd /d "%~dp0"

echo.
echo ========================================
echo     取消即梦积分监控服务器开机自启动
echo ========================================
echo.

:: 检查管理员权限
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 需要管理员权限！
    echo.
    echo 请右键点击此文件，选择"以管理员身份运行"
    pause
    exit /b 1
)

echo [1/2] 删除任务计划...
echo.

:: 删除任务计划
schtasks /Delete /TN "即梦积分监控服务器" /F >nul 2>&1

if %errorlevel% == 0 (
    echo [✓] 任务计划已删除
    echo.
    echo [2/2] 配置完成
    echo.
    echo ════════════════════════════════════════
    echo 开机自启动已取消！
    echo ════════════════════════════════════════
    echo.
    echo 服务器将不再自动启动。
    echo 如需手动启动，请运行"启动服务器-后台运行.bat"
    echo.
) else (
    echo [提示] 未找到任务计划，可能已经取消过了。
    echo.
)

pause


