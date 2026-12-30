@echo off
setlocal
chcp 65001 >nul
title DisyLab
cd /d "%~dp0"

where node.exe >nul 2>nul
if errorlevel 1 goto missing_node
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||major===22&&minor>=12?0:1)"
if errorlevel 1 goto missing_node

if exist "node_modules\vite\bin\vite.js" goto start
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing_node
echo First launch: installing DisyLab dependencies. Please keep this window open.
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto install_failed

:start
node.exe "scripts\start-local.mjs" %*
if errorlevel 1 goto start_failed
exit /b 0

:missing_node
echo Install Node.js 22.12 or later from https://nodejs.org/ and restart this launcher.
goto failed

:install_failed
echo Dependency installation failed. Check your network and the npm error above, then retry.
goto failed

:start_failed
echo See .local\run\startup-error.txt and .local\run\server.log for details.

:failed
pause
exit /b 1
