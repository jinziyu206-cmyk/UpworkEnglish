"""联调桩：不调用真实模型，但按 live 模式返回，用于验证前端「真实 AI」渲染分支。

用途：没有 Key 也能确认徽标、来源标签、用量行在 live 下显示正确（不会出现 undefined）。
用法：
  1) 先停掉 server/app.py
  2) .venv\\Scripts\\python.exe scripts\\stub_live.py         # 默认 8000
  3) EXPECT_SOURCE=live node scripts/ui_check.mjs
它只用于自测，正式使用请走 server/app.py。
"""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

from fastapi import FastAPI  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

import mock  # noqa: E402
from config import INDEX_FILE, JS_DIR  # noqa: E402

MODEL = "gemini-3.5-flash-lite"
TASKS = ("evaluate", "replies", "teleprompter", "simulate", "review", "final")

app = FastAPI(title="Overseas Copilot · live stub")


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "mode": "live",
        "reason": "live",
        "model": MODEL,
        "keyPresent": True,
        "limits": {
            "daily": 80,
            "perMinute": 10,
            "maxInputChars": 6000,
            "maxOutputTokens": 900,
            "timeoutMs": 45000,
        },
        "today": {
            "date": "2026-12-07",
            "calls": 3,
            "failed": 0,
            "cached": 1,
            "inTokens": 1240,
            "outTokens": 380,
            "cost": None,
            "dailyLimit": 80,
        },
    }


@app.post("/api/{task}")
async def run(task: str, body: dict):
    if task not in TASKS:
        return JSONResponse(status_code=404, content={"error": "not_found"})
    payload = dict(body or {})
    payload.setdefault("project", {})
    payload.setdefault("persona", {})
    payload["max_chars"] = 6000
    data = mock.MOCKS[task](**payload)
    return {
        "task": task,
        "data": data,
        "meta": {
            "source": "live",
            "model": MODEL,
            "in_tokens": 820,
            "out_tokens": 236,
            "latency_ms": 1840,
            "attempts": 1,
            "cost": None,
            "cacheKey": "stublive0001",
        },
        "today": health()["today"],
    }


if JS_DIR.is_dir():
    app.mount("/js", StaticFiles(directory=str(JS_DIR)), name="js")


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def index_page():
    return FileResponse(INDEX_FILE, media_type="text/html; charset=utf-8")


if __name__ == "__main__":
    import uvicorn

    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")