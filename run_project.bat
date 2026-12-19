@echo off
title Smart Textile - AI Pattern Studio
cd /d "%~dp0"

if not exist "textile_generator_backend\.venv\Scripts\python.exe" (
  echo [setup] Creating Python environment...
  py -3.11 -m venv textile_generator_backend\.venv || goto :error
  textile_generator_backend\.venv\Scripts\python -m pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu || goto :error
  textile_generator_backend\.venv\Scripts\python -m pip install -r textile_generator_backend\requirements.txt || goto :error
)
if not exist "textile_generator_frontend\node_modules" (
  echo [setup] Installing frontend packages...
  call npm --prefix textile_generator_frontend ci || goto :error
)

start "Smart Textile API" cmd /k "cd /d textile_generator_backend && .venv\Scripts\python app.py"
start "Smart Textile UI" cmd /k "cd /d textile_generator_frontend && npm run dev"
timeout /t 4 /nobreak >nul
start http://localhost:5173
exit /b 0

:error
echo Setup failed. See the messages above.
pause
