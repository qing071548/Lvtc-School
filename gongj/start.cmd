@echo off
setlocal
title Yunshang Liuzhi - Campus Tour
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 goto no_node

echo.
echo Starting Yunshang Liuzhi preview server...
echo Keep this window open while browsing. Press Ctrl+C to stop the server.
echo If no browser opens, copy the local address printed below into your browser.
echo.

node gongj\serve.mjs 4173 --open
if errorlevel 1 goto failed

echo.
echo Done. You can close this window now.
echo.
pause
exit /b 0

:no_node
echo.
echo [ERROR] Node.js was not found in PATH.
echo Install Node.js 18 or newer, then run this file again.
echo.
pause
exit /b 1

:failed
echo.
echo [ERROR] The preview server could not start. See the message above.
echo You can also run this command from the project root:
echo    node gongj\serve.mjs 4173
echo.
pause
exit /b 1
