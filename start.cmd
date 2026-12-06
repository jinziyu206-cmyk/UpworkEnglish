@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo 找不到项目虚拟环境 .venv，先装依赖：
  echo   python -m venv .venv
  echo   .venv\Scripts\python.exe -m pip install -r server\requirements.txt
  pause
  exit /b 1
)
echo 启动中... 打开 http://localhost:8000  （关掉这个窗口即停止）
".venv\Scripts\python.exe" "server\app.py"
pause