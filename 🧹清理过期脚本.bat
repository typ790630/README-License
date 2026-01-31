@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo =========================================
echo   清理过期脚本
echo =========================================
echo.
echo 将删除以下过期脚本：
echo.
echo 【过期的部署脚本】
echo   - 所有旧的部署.bat/ps1文件
echo   - 所有旧的修复.bat/ps1文件
echo   - 所有旧的测试脚本
echo.
echo 【保留的文件】
echo   ✓ 🚨紧急部署-单连接版.bat （唯一有效的部署脚本）
echo   ✓ 🔍检查当前状态.bat
echo   ✓ 所有 .txt 和 .md 文档
echo   ✓ src/ 源代码目录
echo.
echo WARNING: 此操作不可撤销！
echo.

set /p confirm="确认清理? (Y/N): "
if /i not "%confirm%"=="Y" (
    echo 已取消
    pause
    exit /b
)

echo.
echo 开始清理...
echo.

REM 删除旧的 PowerShell 脚本
echo 删除旧的 PowerShell 脚本...
del /q "🎯部署完整版-单币种模式.ps1" 2>nul
del /q "一键清理并部署.ps1" 2>nul
del /q "🎯真正一键部署.ps1" 2>nul
del /q "DEPLOY-SOL.ps1" 2>nul
del /q "DEPLOY-LEVERAGE.ps1" 2>nul
del /q "⚡一键修复.ps1" 2>nul
del /q "🚀一键部署到服务器.ps1" 2>nul
del /q "连接服务器.ps1" 2>nul
del /q "快速部署-暴跌狙擊修復.ps1" 2>nul
del /q "check-why-no-orders.ps1" 2>nul
del /q "一键部署到AWS.ps1" 2>nul

REM 删除旧的 bat 脚本（保留有用的）
echo 删除旧的 BAT 脚本...
del /q "🚀完整版部署-无压缩版.bat" 2>nul
del /q "🚀双击运行-完整版部署.bat" 2>nul
del /q "✅验证完整版功能.bat" 2>nul
del /q "🎯部署完整版-单币种模式.bat" 2>nul
del /q "平仓16.4SOL.bat" 2>nul
del /q "🔒安全优化-完整版.bat" 2>nul
del /q "🚨紧急修复-核心版.bat" 2>nul
del /q "🎯完美部署-最终版.bat" 2>nul
del /q "🎯真正一键部署-修复版.bat" 2>nul
del /q "🔍查找服务器路径.bat" 2>nul
del /q "🎯真正一键部署.bat" 2>nul
del /q "运行集成测试.bat" 2>nul
del /q "TEST-SOL.bat" 2>nul
del /q "SIMPLE-DEPLOY.bat" 2>nul
del /q "QUICK-FIX.bat" 2>nul
del /q "CLEAN-DEPLOY.bat" 2>nul
del /q "FINAL-FIX.bat" 2>nul
del /q "DEPLOY-LEVERAGE.bat" 2>nul
del /q "🎯杠杆优化部署.bat" 2>nul
del /q "⚡终极修复.bat" 2>nul
del /q "⚡快速修复.bat" 2>nul
del /q "🔧修复网格订单大小.bat" 2>nul
del /q "✅自动测试-全部功能.bat" 2>nul
del /q "✅完整测试-全部功能.bat" 2>nul
del /q "🚀完整部署-多币种系统.bat" 2>nul
del /q "测试选币逻辑.bat" 2>nul
del /q "FIX.bat" 2>nul
del /q "启动修复.bat" 2>nul
del /q "⚡一键修复.bat" 2>nul
del /q "🚀紧急修复并部署.bat" 2>nul
del /q "🚨紧急修复-网格订单.bat" 2>nul
del /q "✅验证策略逻辑.bat" 2>nul
del /q "🔄同步服务器更新.bat" 2>nul
del /q "🧹清理旧文件.bat" 2>nul
del /q "查看服务器日志.bat" 2>nul
del /q "查看服务器状态.bat" 2>nul
del /q "✅最终部署-aegis目录.bat" 2>nul
del /q "⚡创建目录并部署.bat" 2>nul
del /q "🔍查找项目位置.bat" 2>nul
del /q "⚡紧急修复-强制部署.bat" 2>nul
del /q "🔍紧急诊断-PM2状态.bat" 2>nul
del /q "🚀简化部署-直接传输.bat" 2>nul
del /q "🚀一键部署到服务器.bat" 2>nul
del /q "🎯部署后验证检查.bat" 2>nul
del /q "连接服务器.bat" 2>nul
del /q "快速部署-暴跌狙擊修復.bat" 2>nul
del /q "check-server-status.bat" 2>nul
del /q "所有测试脚本.bat" 2>nul
del /q "3天完整测试.bat" 2>nul
del /q "check-logs.bat" 2>nul
del /q "长期测试.bat" 2>nul
del /q "部署到AWS.bat" 2>nul
del /q "CHECK_CONFIG.bat" 2>nul
del /q "实盘启动检查.bat" 2>nul
del /q "test.bat" 2>nul
del /q "start.bat" 2>nul

REM 删除旧的 JS 测试脚本
echo 删除旧的测试脚本...
del /q "test-*.js" 2>nul
del /q "auto-test-and-fix.js" 2>nul
del /q "平仓16.4SOL.js" 2>nul
del /q "清理所有挂单.js" 2>nul
del /q "检查当前状态.js" 2>nul
del /q "verify-full-system.js" 2>nul

REM 删除临时文件和压缩包
echo 删除临时文件...
del /q "*.tar.gz" 2>nul
del /q "*.zip" 2>nul
del /q "full-deploy.zip" 2>nul
del /q "aegis-*.tar.gz" 2>nul

echo.
echo =========================================
echo   清理完成！
echo =========================================
echo.
echo 已删除所有过期脚本
echo.
echo 【保留的有效文件】
echo   ✓ 🚨紧急部署-单连接版.bat
echo   ✓ 🔍检查当前状态.bat
echo   ✓ 🧹清理所有挂单.bat
echo   ✓ 🧪全面测试-立即运行.bat
echo   ✓ 开始测试.bat
echo   ✓ 本地启动.bat
echo   ✓ 每日检查.bat
echo   ✓ 所有文档 (.txt, .md)
echo   ✓ 源代码 (src/)
echo.
echo 【现在只需要用这个部署】
echo   → 🚨紧急部署-单连接版.bat
echo.
pause
