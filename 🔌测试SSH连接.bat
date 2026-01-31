@echo off
chcp 65001 >nul
title 测试 SSH 连接状态

echo.
echo =========================================
echo   测试 SSH 连接状态
echo =========================================
echo.
echo 正在测试连接到服务器...
echo.

ssh -o ConnectTimeout=5 ubuntu@54.254.164.245 "echo '连接成功!' && date" 2>&1

echo.
if %errorlevel% equ 0 (
    echo =========================================
    echo   ✅ 连接正常！可以开始部署了！
    echo =========================================
    echo.
    echo 现在可以运行：
    echo   🚨紧急部署-单连接版.bat
    echo.
) else (
    echo =========================================
    echo   ❌ 连接失败！还需要等待
    echo =========================================
    echo.
    echo 可能的原因：
    echo   1. 连接限制还没重置（再等10-20分钟）
    echo   2. 网络问题
    echo   3. 服务器问题
    echo.
    echo 建议：
    echo   - 等待 30-40 分钟总共
    echo   - 每10分钟运行一次这个脚本检查
    echo   - 直到看到"连接成功"为止
    echo.
)

pause
