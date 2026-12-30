@echo off
cd /d "%~dp0.."
call node scripts/setup.mjs || goto failed
call npm ci || goto failed
echo Edit backend\.env with MySQL credentials before running npm run migrate.
echo See docs\SETUP.md for Windows and WAMP instructions.
pause
exit /b 0
:failed
echo Setup failed. Check your Node.js installation and npm output.
pause
exit /b 1
