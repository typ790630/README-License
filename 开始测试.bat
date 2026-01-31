@echo off
chcp 65001 >nul
title 开始AEGIS测试

cls
echo ==========================================
echo   AEGIS v2.0 开始测试
echo ==========================================
echo.
echo 正在检查环境...
echo.

REM 检查Node.js
node --version >nul 2>&1
if errorlevel 1 (
    echo ❌ 未安装Node.js
    echo.
    echo 请先安装Node.js：https://nodejs.org
    pause
    exit /b 1
)

echo ✅ Node.js已安装
node --version

REM 检查依赖
echo.
echo 正在检查依赖...
if not exist node_modules (
    echo.
    echo ⚠️  依赖未安装，正在安装...
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo ❌ 依赖安装失败
        pause
        exit /b 1
    )
) else (
    echo ✅ 依赖已安装
)

echo.
echo ==========================================
echo   环境准备就绪！
echo ==========================================
echo.
echo 现在可以运行测试了！
echo.
echo 推荐步骤：
echo   1. 运行快速验证：node test-complete-system.js
echo   2. 查看测试菜单：所有测试脚本.bat
echo   3. 开始3天测试：3天完整测试.bat
echo.
echo 按任意键打开测试菜单...
pause >nul

call 所有测试脚本.bat
