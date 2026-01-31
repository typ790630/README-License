@echo off
chcp 65001 >nul

REM 切换到脚本所在目录
cd /d "%~dp0"

cls

echo ========================================================
echo          全面系统测试 - 16个未测试模块
echo          开始时间: %date% %time%
echo ========================================================
echo.

echo 测试范围：
echo.
echo   高优先级（5个）：
echo      1. StrategyCoordinator - 策略协调器
echo      2. FundingRateStrategy - 资金费率策略
echo      3. MultiCoinManager - 多币种管理器
echo      4. SuperFuseSystem - 5级熔断系统
echo      5. WaterlineProtection - 水位线保护
echo.
echo   中优先级（6个）：
echo      6. EmergencyStop - 紧急停止
echo      7. AIMarketAnalyzer - AI市场分析
echo      8. AIAnomalyDetector - AI异常检测
echo      9. AIDailyReporter - AI日报生成
echo     10. HealthCheckSystem - 健康检查
echo     11. PositionMonitor - 持仓监控
echo.
echo   低优先级（5个）：
echo     12. ParameterEngine - 参数引擎
echo     13. PerformanceEvaluator - 性能评估
echo     14. BackupSystem - 备份系统
echo     15. MemoryCleaner - 内存清理
echo     16. TradeHistoryDB - 交易历史
echo.
echo --------------------------------------------------------
echo.
echo 注意事项：
echo   * 此测试仅检查模块加载和基础配置
echo   * 不会连接交易所或下单
echo   * 不会影响服务器运行
echo   * 预计耗时：10-30秒
echo.
echo --------------------------------------------------------
echo.
echo 当前目录: %CD%
echo.

pause

echo.
echo 开始测试...
echo.

node test-all-modules-comprehensive.js

if %errorlevel% equ 0 (
    echo.
    echo --------------------------------------------------------
    echo 测试完成！
    echo --------------------------------------------------------
) else (
    echo.
    echo --------------------------------------------------------
    echo 测试出错！错误代码: %errorlevel%
    echo --------------------------------------------------------
)

echo.
pause
