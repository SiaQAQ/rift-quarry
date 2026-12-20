@echo off
setlocal
cd /d "%~dp0"
if exist ".local-tools\node_modules\.bin\npm.cmd" set "PATH=%CD%\.local-tools\node_modules\.bin;%PATH%"
where node >nul 2>nul || set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;%PATH%"
where node >nul 2>nul || goto :missing
where npm >nul 2>nul || goto :missing
if not exist "node_modules\.bin\vite.cmd" call npm ci
if errorlevel 1 goto :failed
call npm run dev -- --open /?sim=1
if errorlevel 1 goto :failed
exit /b
:missing
echo Please install Node.js 22.12+ with npm and restart this file.
:failed
pause
exit /b 1
