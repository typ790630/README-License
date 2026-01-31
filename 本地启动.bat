@echo off
chcp 65001 >nul
title AEGIS 本地启动

echo ==========================================
echo   AEGIS v2.0 本地启动脚本
echo ==========================================
echo.

echo [1/4] 检查Node.js...
node --version
if errorlevel 1 (
    echo ❌ 错误：未安装Node.js
    pause
    exit /b 1
)
echo ✅ Node.js已安装
echo.

echo [2/4] 检查依赖...
if not exist node_modules (
    echo 正在安装依赖...
    call npm install
    if errorlevel 1 (
        echo ❌ 依赖安装失败
        pause
        exit /b 1
    )
) else (
    echo ✅ 依赖已存在
)
echo.

echo [3/4] 检查配置...
if not exist .env (
    echo ❌ 错误：.env文件不存在
    echo 请先创建.env配置文件
    pause
    exit /b 1
)
echo ✅ 配置文件存在
echo.

echo [4/4] 启动系统...
echo ==========================================
echo   AEGIS系统正在启动...
echo   使用Ctrl+C停止
echo ==========================================
echo.

REM 启用垃圾回收（优化内存）
node --expose-gc src/backend/index.js

echo.
echo ==========================================
echo   系统已停止
echo ==========================================
pause
