@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto prerequisites
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto prerequisites
where ffmpeg >nul 2>&1
if errorlevel 1 echo FFmpeg is not on PATH. Configure it before uploading a video.
if not exist "node_modules\hls.js\dist\hls.min.js" (
  call npm.cmd ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm.cmd run setup
if errorlevel 1 goto failed
echo Keep this window open. Open the address below in your browser.
call npm.cmd start
if errorlevel 1 goto failed
exit /b 0
:prerequisites
echo Please install Node.js 24 or later and FFmpeg, then launch again.
:failed
pause
exit /b 1
