"""Gemini 调用与成本控制层。

职责：提示词组装 → 缓存 → 配额 → 上游调用（超时 / 重试）→ 校验 → 记账。
Key 只在这里使用，不经过任何 HTTP 响应体。
"""

import asyncio
import hashlib
import json
import time
from collections import deque
from datetime import date, datetime
from typing import Any, Dict, Optional, Tuple

from google import genai
from google.genai import types

import mock
import prompts
from config import CACHE_DIR, USAGE_LOG, estimate_cost, settings
from schema import TASK_MODELS


class QuotaExceeded(Exception):
    def __init__(self, message: str, scope: str = "daily") -> None:
        super().__init__(message)
        self.message = message
        self.scope = scope


class UpstreamError(Exception):
    def __init__(self, message: str, status: int = 502, retryable: bool = False) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.retryable = retryable


_client: Optional[genai.Client] = None
_client_key: str = ""
_inflight: Dict[str, asyncio.Task] = {}
_minute_window = deque()
_daily = {"date": "", "count": 0}
_lock = asyncio.Lock()


# ---------------- 客户端 ----------------

def get_client() -> genai.Client:
    global _client, _client_key
    if _client is None or _client_key != settings.api_key:
        kwargs: Dict[str, Any] = {"api_key": settings.api_key}
        try:
            kwargs["http_options"] = types.HttpOptions(timeout=settings.timeout_ms)
        except Exception:  # 不同小版本签名差异时退化为默认超时
            pass
        _client = genai.Client(**kwargs)
        _client_key = settings.api_key
    return _client


# ---------------- 用量记账 ----------------

def _scan_today() -> int:
    today = date.today().isoformat()
    if not USAGE_LOG.exists():
        return 0
    count = 0
    with USAGE_LOG.open("r", encoding="utf-8") as fh:
        for line in fh:
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            if row.get("date") == today and not row.get("cached"):
                count += 1
    return count


def _refresh_daily() -> None:
    today = date.today().isoformat()
    if _daily["date"] != today:
        _daily["date"] = today
        _daily["count"] = _scan_today()


def usage_today() -> Dict[str, Any]:
    _refresh_daily()
    rows = []
    if USAGE_LOG.exists():
        with USAGE_LOG.open("r", encoding="utf-8") as fh:
            for line in fh:
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if row.get("date") == _daily["date"]:
                    rows.append(row)
    live = [r for r in rows if not r.get("cached")]
    ok = [r for r in live if r.get("status") == "ok"]
    failed = [r for r in live if r.get("status") != "ok"]
    cost = sum(float(r.get("cost") or 0) for r in ok)
    return {
        "date": _daily["date"],
        "calls": len(ok),
        "failed": len(failed),
        "cached": len(rows) - len(live),
        "inTokens": sum(int(r.get("in_tokens") or 0) for r in ok),
        "outTokens": sum(int(r.get("out_tokens") or 0) for r in ok),
        "cost": round(cost, 6) if cost else None,
        "dailyLimit": settings.daily_limit,
    }


def _log(row: Dict[str, Any]) -> None:
    row.setdefault("date", date.today().isoformat())
    row.setdefault("ts", datetime.now().isoformat(timespec="seconds"))
    with USAGE_LOG.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def _check_quota() -> None:
    _refresh_daily()
    if _daily["count"] >= settings.daily_limit:
        raise QuotaExceeded(f"今日 AI 调用已达上限（{settings.daily_limit} 次），请明天再试或调整 DAILY_REQUEST_LIMIT。", "daily")

    now = time.monotonic()
    while _minute_window and now - _minute_window[0] > 60:
        _minute_window.popleft()
    if len(_minute_window) >= settings.per_minute_limit:
        raise QuotaExceeded(f"请求过于频繁（每分钟上限 {settings.per_minute_limit} 次），请稍后再试。", "minute")


# ---------------- 缓存 ----------------

def _cache_key(task: str, payload: Dict[str, Any]) -> str:
    raw = json.dumps(
        {"task": task, "model": settings.model, "promptVersion": 1, "payload": payload},
        ensure_ascii=False,
        sort_keys=True,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _cache_read(key: str) -> Optional[Dict[str, Any]]:
    path = CACHE_DIR / f"{key}.json"
    if not path.exists():
        return None
    try:
        blob = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    age_hours = (time.time() - float(blob.get("ts") or 0)) / 3600
    if age_hours > settings.cache_ttl_hours:
        return None
    return blob.get("data")


def _cache_write(key: str, data: Dict[str, Any]) -> None:
    path = CACHE_DIR / f"{key}.json"
    try:
        path.write_text(json.dumps({"ts": time.time(), "data": data}, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass


# ---------------- 上游调用 ----------------

def _status_of(exc: Exception) -> int:
    for attr in ("code", "status_code", "status"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
        if isinstance(value, str) and value.isdigit():
            return int(value)
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return 504
    return 502


async def _call_gemini(task: str, system: str, user: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    model_cls = TASK_MODELS[task]
    config = types.GenerateContentConfig(
        system_instruction=system,
        response_mime_type="application/json",
        response_schema=model_cls,
        temperature=0.65,
        max_output_tokens=settings.max_output_tokens,
    )

    last_error: Optional[Exception] = None
    for attempt in range(settings.max_retries + 1):
        started = time.monotonic()
        try:
            resp = await get_client().aio.models.generate_content(
                model=settings.model, contents=user, config=config
            )
            parsed = getattr(resp, "parsed", None)
            if parsed is None:
                text = (getattr(resp, "text", "") or "").strip()
                if not text:
                    raise UpstreamError("模型没有返回内容", 502, True)
                parsed = model_cls.model_validate_json(text)
            if not isinstance(parsed, model_cls):
                parsed = model_cls.model_validate(parsed)

            usage = getattr(resp, "usage_metadata", None)
            in_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
            out_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)
            meta = {
                "in_tokens": in_tokens,
                "out_tokens": out_tokens,
                "latency_ms": int((time.monotonic() - started) * 1000),
                "attempts": attempt + 1,
            }
            return parsed.model_dump(), meta
        except Exception as exc:  # noqa: BLE001 - 统一归一化上游异常
            last_error = exc
            status = _status_of(exc)
            retryable = status in (429, 500, 502, 503, 504) or isinstance(exc, (asyncio.TimeoutError, TimeoutError))
            if attempt >= settings.max_retries or not retryable:
                raise UpstreamError(str(exc)[:300] or "上游调用失败", status, retryable) from exc
            await asyncio.sleep(1.0 if attempt == 0 else 3.0)

    raise UpstreamError(str(last_error)[:300] if last_error else "上游调用失败", 502, False)


async def run_task(task: str, payload: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """返回 (data, meta)。meta.source ∈ live / cache / mock。"""

    if task not in TASK_MODELS:
        raise ValueError(f"未知任务：{task}")

    mock_fn = mock.MOCKS[task]
    if not settings.live:
        data = mock_fn(**payload)
        return data, {"source": "mock", "model": "mock", "in_tokens": 0, "out_tokens": 0, "latency_ms": 0}

    key = _cache_key(task, payload)
    cached = _cache_read(key)
    if cached:
        _log({"task": task, "model": settings.model, "cached": True, "status": "ok",
              "in_tokens": 0, "out_tokens": 0, "latency_ms": 0, "cost": None})
        return cached, {
            "source": "cache",
            "model": settings.model,
            "in_tokens": 0,
            "out_tokens": 0,
            "latency_ms": 0,
            "cacheKey": key[:12],
        }

    # 并发合并：同一输入同时只打一次上游
    existing = _inflight.get(key)
    if existing is not None:
        return await existing

    async def _execute() -> Tuple[Dict[str, Any], Dict[str, Any]]:
        _check_quota()
        builder = prompts.BUILDERS[task]
        system, user = builder(**payload)
        data, meta = await _call_gemini(task, system, user)
        _cache_write(key, data)

        async with _lock:
            _minute_window.append(time.monotonic())
            _refresh_daily()
            _daily["count"] += 1

        cost = estimate_cost(settings.model, meta["in_tokens"], meta["out_tokens"])
        _log(
            {
                "task": task,
                "model": settings.model,
                "cached": False,
                "status": "ok",
                "in_tokens": meta["in_tokens"],
                "out_tokens": meta["out_tokens"],
                "latency_ms": meta["latency_ms"],
                "attempts": meta["attempts"],
                "cost": cost,
                "input_chars": len(user),
                "input_hash": hashlib.sha256(user.encode("utf-8")).hexdigest()[:12],
            }
        )
        meta.update({"source": "live", "model": settings.model, "cost": cost, "cacheKey": key[:12]})
        return data, meta

    task_obj = asyncio.create_task(_execute())
    _inflight[key] = task_obj
    try:
        return await task_obj
    except QuotaExceeded:
        raise
    except UpstreamError as exc:
        _log(
            {
                "task": task,
                "model": settings.model,
                "cached": False,
                "status": f"error:{exc.status}",
                "in_tokens": 0,
                "out_tokens": 0,
                "latency_ms": 0,
                "cost": None,
            }
        )
        raise
    finally:
        _inflight.pop(key, None)