@echo off
title Smart Textile - public AI link
cd /d "%~dp0"
rem Runs the full AI app on this laptop and shares it at a permanent free ngrok address.
rem Visitors open the link and click "Try it instantly as a guest".

set "DOMAIN=removal-marrow-glove.ngrok-free.dev"
set "URL=https://%DOMAIN%"

set "NG="
for /f "delims=" %%p in ('where ngrok 2^>nul') do if not defined NG set "NG=%%p"
if not defined NG for /f "delims=" %%p in ('dir /s /b "%LOCALAPPDATA%\Microsoft\WinGet\Packages\ngrok.exe" 2^>nul') do if not defined NG set "NG=%%p"
if not defined NG (
  echo ngrok is missing. Install it once with:  winget install --id Ngrok.Ngrok -e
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

echo [3/3] Opening the public link...
start "Smart Textile tunnel" /min "%NG%" http --url=%DOMAIN% 8000
timeout /t 6 /nobreak >nul

echo %URL%| clip
echo.
echo   PUBLIC LINK (copied to clipboard):  %URL%
echo.
echo   Share it. Visitors click "Visit Site" on ngrok's notice, then "Try it instantly as a guest".
echo   The first design takes a few minutes while the model loads, then about 20-50 s each.
echo   Keep this laptop on and awake. Close the two minimised windows to stop sharing.
start "" "%URL%"
pause
