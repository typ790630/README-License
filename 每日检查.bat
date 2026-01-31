@echo off
chcp 65001 >nul
title AEGIS 每日检查

echo ==========================================
echo   AEGIS v2.0 每日健康检查
echo ==========================================
echo.

echo 正在执行7项检查...
echo   [1] 日志错误检查
echo   [2] 数据文件完整性
echo   [3] 备份文件检查
echo   [4] 内存使用检查
echo   [5] 运行时间检查
echo   [6] 系统文件完整性
echo   [7] 配置检查
echo.

node test-daily-check.js

echo.
echo ==========================================
echo   检查完成
echo ==========================================
echo.

if errorlevel 1 (
    echo ❌ 发现问题，请查看上方详情
    echo.
    echo 建议操作：
    echo   1. 查看错误日志：type logs\error.log
    echo   2. 查看检查报告：type daily-reports\latest.json
    echo   3. 如需要，重启系统
) else (
    echo ✅ 系统运行正常！
)

echo.
pause
