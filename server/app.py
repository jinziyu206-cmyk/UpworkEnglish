"""海外接单商务副驾 · 本地 AI 后端。

一个进程同时提供：
- 静态页面（项目根的 index.html + /js，不再有 frontend/ 一层）
- /api/* 六个 AI 任务端点（Key 只在这里使用）

只用两条白名单路径对外，不挂整目录：server/.env.local 这类文件必须拿不到。
"""

from typing import Any, Dict, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import llm
from config import INDEX_FILE, JS_DIR, settings

app = FastAPI(title="Overseas Copilot API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://localhost:8080",
        "http://127.0.0.1:8080",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class ProjectIn(BaseModel):
    name: Optional[str] = None
    clientTags: Optional[Any] = None
    bottomLine: Optional[str] = None
    historyNotes: Optional[str] = None
    stageIndex: Optional[int] = None


class PersonaIn(BaseModel):
    role: Optional[str] = None
    exp: Optional[str] = None
    tone: Optional[str] = None


class EvaluateIn(BaseModel):
    project: Optional[Dict[str, Any]] = None
    persona: Optional[Dict[str, Any]] = None
    text: str = ""


class RepliesIn(BaseModel):
    project: Optional[Dict[str, Any]] = None
    persona: Optional[Dict[str, Any]] = None
    decision: str = "depends"
    condition: str = ""
    text: str = ""


class TeleprompterIn(BaseModel):
    project: Optional[Dict[str, Any]] = None
    persona: Optional[Dict[str, Any]] = None
    goal: str = ""


class SimulateIn(BaseModel):
    project: Optional[Dict[str, Any]] = None
    persona: Optional[Dict[str, Any]] = None
    reply: str = ""


class ReviewIn(BaseModel):
    project: Optional[Dict[str, Any]] = None
    persona: Optional[Dict[str, Any]] = None
    transcript: str = ""


class FinalIn(BaseModel):
    project: Optional[Dict[str, Any]] = None
    persona: Optional[Dict[str, Any]] = None
    income: float = Field(default=0)
    hours: float = Field(default=1)


def _payload(**kwargs) -> Dict[str, Any]:
    settings.maybe_reload()  # 允许写完 Key 后直接刷新页面，无需重启
    payload = dict(kwargs)
    payload.setdefault("project", {})
    payload.setdefault("persona", {})
    payload["max_chars"] = settings.max_input_chars
    return payload


async def _run(task: str, payload: Dict[str, Any]):
    try:
        data, meta = await llm.run_task(task, payload)
    except llm.QuotaExceeded as exc:
        return JSONResponse(
            status_code=429,
            content={"error": "quota", "scope": exc.scope, "message": exc.message, "fallback": True},
        )
    except llm.UpstreamError as exc:
        raw = exc.message
        if "API key not valid" in raw or "API_KEY_INVALID" in raw:
            message = "Gemini 说这个 API Key 无效：请确认复制完整、没有被吊销、也没有多余空格。"
        elif exc.status in (400, 401, 403):
            message = "Gemini 拒绝了请求（无权限或参数不合法）：" + raw[:160]
        elif exc.status == 404:
            message = f"模型 {settings.model} 不可用（上游 404）：检查 GEMINI_MODEL 拼写或该 Key 是否有权使用。"
        elif exc.status == 429:
            message = "Gemini 返回限流（429），稍等一会儿再试。"
        elif exc.status in (500, 502, 503, 504):
            message = f"Gemini 暂时不可用（上游 {exc.status}）。"
        else:
            message = raw[:160]
        return JSONResponse(
            status_code=502,
            content={
                "error": "upstream",
                "upstreamStatus": exc.status,
                "message": message,
                "detail": raw[:400],
                "fallback": True,
            },
        )
    except ValueError as exc:
        return JSONResponse(status_code=400, content={"error": "bad_request", "message": str(exc), "fallback": True})
    return {"task": task, "data": data, "meta": meta, "today": llm.usage_today()}


@app.get("/api/health")
def health():
    settings.maybe_reload()
    return {
        "ok": True,
        "mode": "live" if settings.live else "mock",
        "reason": settings.mode_reason,
        "model": settings.model if settings.live else "mock",
        "keyPresent": settings.key_present,
        "limits": {
            "daily": settings.daily_limit,
            "perMinute": settings.per_minute_limit,
            "maxInputChars": settings.max_input_chars,
            "maxOutputTokens": settings.max_output_tokens,
            "timeoutMs": settings.timeout_ms,
        },
        "today": llm.usage_today(),
    }


@app.get("/api/usage")
def usage():
    settings.maybe_reload()
    return llm.usage_today()


@app.post("/api/evaluate")
async def evaluate(body: EvaluateIn):
    if not body.text.strip():
        return JSONResponse(status_code=400, content={"error": "bad_request", "message": "请先粘贴客户消息或需求内容", "fallback": False})
    return await _run("evaluate", _payload(project=body.project, persona=body.persona, text=body.text))


@app.post("/api/replies")
async def replies(body: RepliesIn):
    return await _run(
        "replies",
        _payload(
            project=body.project,
            persona=body.persona,
            decision=body.decision,
            condition=body.condition,
            text=body.text,
        ),
    )


@app.post("/api/teleprompter")
async def teleprompter(body: TeleprompterIn):
    if not body.goal.strip():
        return JSONResponse(status_code=400, content={"error": "bad_request", "message": "请输入本次会议目标", "fallback": False})
    return await _run("teleprompter", _payload(project=body.project, persona=body.persona, goal=body.goal))


@app.post("/api/simulate")
async def simulate(body: SimulateIn):
    if not body.reply.strip():
        return JSONResponse(status_code=400, content={"error": "bad_request", "message": "请先输入你的应对英文", "fallback": False})
    return await _run("simulate", _payload(project=body.project, persona=body.persona, reply=body.reply))


@app.post("/api/review")
async def review(body: ReviewIn):
    if not body.transcript.strip():
        return JSONResponse(status_code=400, content={"error": "bad_request", "message": "请先贴入聊天记录", "fallback": False})
    return await _run("review", _payload(project=body.project, persona=body.persona, transcript=body.transcript))


@app.post("/api/final")
async def final(body: FinalIn):
    return await _run(
        "final",
        _payload(project=body.project, persona=body.persona, income=body.income, hours=body.hours),
    )


# 页面：只开 index.html 与 /js，项目根的其他目录（server/.venv/.cache/logs）不对外
if JS_DIR.is_dir():
    app.mount("/js", StaticFiles(directory=str(JS_DIR)), name="js")


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def index_page():
    if not INDEX_FILE.exists():
        return JSONResponse(status_code=500, content={"error": "missing_index", "message": f"找不到 {INDEX_FILE}"})
    return FileResponse(INDEX_FILE, media_type="text/html; charset=utf-8")


if __name__ == "__main__":
    import uvicorn

    print("=" * 62)
    print(" 海外接单商务副驾 · 本地 AI 后端")
    print(f" 模式: {'live（真实 Gemini）' if settings.live else 'mock（离线演示数据）'}")
    print(f" 模型: {settings.model if settings.live else 'mock'}")
    print(f" 打开: http://localhost:8000")
    print("=" * 62)
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="info")