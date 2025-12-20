@echo off
chcp 65001 >nul
title 设置开机自启动
color 0B
cd /d "%~dp0"

echo.
echo ========================================
echo     设置即梦积分监控服务器开机自启动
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

echo [1/3] 检查文件...
if not exist "启动服务器-后台运行.vbs" (
    echo [错误] 找不到启动脚本文件！
    pause
    exit /b 1
)
echo [✓] 文件检查完成

echo.
echo [2/3] 创建任务计划...
echo.

:: 获取当前脚本的完整路径
set "SCRIPT_DIR=%~dp0"
set "VBS_PATH=%SCRIPT_DIR%启动服务器-后台运行.vbs"

:: 创建任务计划（使用 schtasks）
schtasks /Create /TN "即梦积分监控服务器" /TR "\"%VBS_PATH%\"" /SC ONLOGON /RL HIGHEST /F >nul 2>&1

if %errorlevel% == 0 (
    echo [✓] 任务计划创建成功！
    echo.
    echo [3/3] 配置完成
    echo.
    echo ════════════════════════════════════════
    echo 开机自启动已设置成功！
    echo ════════════════════════════════════════
    echo.
    echo 服务器将在下次登录时自动启动。
    echo 访问地址: http://localhost:8080
    echo 管理界面: http://localhost:8080/admin.html
    echo.
    echo 要取消自启动，请运行"取消开机自启动.bat"
    echo.
) else (
    echo [错误] 任务计划创建失败！
    echo 错误代码: %errorlevel%
    echo.
    echo 请检查：
    echo 1. 是否以管理员身份运行
    echo 2. 任务计划服务是否正常运行
    echo.
)

pause


