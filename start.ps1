# 一键启动后端（Windows PowerShell）
# 用法：右键「使用 PowerShell 运行」，或在项目目录执行 .\start.ps1
# 它只会用项目自带的 .venv，不受系统 python 影响。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$py = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $py)) {
  Write-Host '找不到项目虚拟环境 .venv，先装依赖：' -ForegroundColor Yellow
  Write-Host '  python -m venv .venv'
  Write-Host '  .\.venv\Scripts\python.exe -m pip install -r server\requirements.txt'
  exit 1
}

$busy = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
if ($busy) {
  Write-Host '端口 8000 已经在监听——后端应该已经在跑了。' -ForegroundColor Yellow
  Write-Host '直接打开：http://localhost:8000'
  Write-Host '要重启，先结束占用进程：'
  Write-Host '  Get-NetTCPConnection -LocalPort 8000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }'
  exit 0
}

Write-Host '启动中… 打开 http://localhost:8000 （Ctrl+C 停止）' -ForegroundColor Green
& $py 'server\app.py'