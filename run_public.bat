@echo off
title Smart Textile - public AI link
cd /d "%~dp0"
rem Runs the full AI app on this laptop and shares it through a free Cloudflare tunnel.
rem Visitors open the printed https link and click "Try it instantly as a guest".

set "CF=cloudflared"
where cloudflared >nul 2>nul || set "CF=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
if not exist "%CF%" if "%CF%" neq "cloudflared" (
  echo cloudflared is missing. Install it once with:  winget install Cloudflare.cloudflared
  pause & exit /b 1
)
if not exist "textile_generator_backend\.venv\Scripts\python.exe" (
  echo First run run_project.bat once to install everything.
  pause & exit /b 1
)

echo [1/3] Building the website...
call npm --prefix textile_generator_frontend run build >nul 2>&1 || (echo Build failed & pause & exit /b 1)

echo [2/3] Starting the AI server...
start "Smart Textile AI server" /min cmd /k "cd /d textile_generator_backend && set DEMO_LOGIN=true&& set TRUSTED_PROXIES=1&& set PORT=8000&& .venv\Scripts\python app.py"

echo [3/3] Opening the public tunnel...
set "LOG=%TEMP%\smart_textile_tunnel.log"
if exist "%LOG%" del "%LOG%"
start "Smart Textile tunnel" /min "%CF%" tunnel --no-autoupdate --url http://127.0.0.1:8000 --logfile "%LOG%"

powershell -NoProfile -Command ^
  "$u=$null; for($i=0;$i -lt 60 -and -not $u;$i++){Start-Sleep 1; if(Test-Path $env:LOG){$m=Select-String -Path $env:LOG -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1; if($m){$u=$m.Matches[0].Value}}};" ^
  "if($u){Set-Clipboard $u; Write-Host ''; Write-Host '  PUBLIC LINK (copied to clipboard):' -ForegroundColor Green; Write-Host ('  '+$u) -ForegroundColor Yellow; Write-Host ''; Write-Host '  Share it. Visitors click Try it instantly as a guest.'; Write-Host '  First design takes about 1 minute while the model loads, then about 20 s each.'; Start-Process $u} else {Write-Host 'Tunnel did not start. Check your internet connection.' -ForegroundColor Red}"

echo.
echo Keep this laptop on and awake. Close the two minimised windows to stop sharing.
pause
