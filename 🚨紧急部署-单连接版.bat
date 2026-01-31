@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo =========================================
echo   Emergency Deploy - Single Connection
echo =========================================
echo.
echo This will:
echo   [+] Use tar on LOCAL machine
echo   [+] Upload ONE file only
echo   [+] Use ONE SSH connection
echo   [+] Deploy all 30 modules
echo.
echo WARNING: This is a REAL deployment
echo.
echo IMPORTANT: Wait 10-15 minutes if you just tried
echo            to let server connection limit reset
echo.

set /p confirm="Ready to deploy? (Y/N): "
if /i not "%confirm%"=="Y" (
    echo Cancelled.
    pause
    exit /b
)

echo.
echo =========================================
echo [Step 1/4] Creating package...
echo =========================================
echo.

REM 使用 PowerShell 创建 zip（不报错版本）
echo Creating package with PowerShell...
powershell -Command "& {Compress-Archive -Path 'src\backend\index.js','src\backend\core','src\config\index.js','src\utils\logger.js','src\utils\timezone.js' -DestinationPath 'full-deploy.zip' -Force -ErrorAction Stop}" 2>nul

if not exist full-deploy.zip (
    echo ERROR: Failed to create package
    echo.
    echo Try these commands manually:
    echo   1. Open PowerShell
    echo   2. cd to this directory
    echo   3. Run: Compress-Archive -Path src -DestinationPath full-deploy.zip -Force
    pause
    exit /b 1
)

echo OK: Package created (full-deploy.zip)

echo.
echo =========================================
echo [Step 2/4] Uploading package...
echo =========================================
echo.

scp full-deploy.zip ubuntu@54.254.164.245:/home/ubuntu/

if errorlevel 1 (
    echo ERROR: Upload failed
    echo.
    echo This usually means:
    echo   1. Connection limit not reset yet
    echo   2. Wait 10-15 minutes and try again
    echo   3. Or check network connection
    pause
    exit /b 1
)

echo OK: Package uploaded

echo.
echo =========================================
echo [Step 3/4] Deploying on server...
echo =========================================
echo.

REM 使用单个 SSH 连接完成所有操作
ssh ubuntu@54.254.164.245 "cd /home/ubuntu && echo '=== Stopping system ===' && pm2 stop aegis-quant && echo '=== Creating backup ===' && cp -r aegis aegis.backup.$(date +%%Y%%m%%d-%%H%%M%%S) && echo '=== Extracting package ===' && unzip -o full-deploy.zip -d aegis/ && echo '=== Checking multi-coin config ===' && grep 'multiCoin.enabled' aegis/src/config/index.js | head -1 && echo '=== Restarting system ===' && pm2 restart aegis-quant && echo '=== Deployment complete ===' && sleep 5 && pm2 logs aegis-quant --lines 30 --nostream"

if errorlevel 1 (
    echo WARNING: Some operations may have failed
    echo Check the output above for details
) else (
    echo OK: Deployment complete
)

echo.
echo Cleaning up local package...
del full-deploy.zip

echo.
echo =========================================
echo      Deployment Complete!
echo =========================================
echo.
echo Next steps:
echo   1. Run: 检查当前状态.bat
echo   2. Verify system is running
echo   3. Start 3-7 day observation
echo.
pause
