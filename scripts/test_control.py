"""成本控制层的离线单测：缓存、并发合并、配额、记账。

不联网、不花钱：把上游调用替换成 stub，缓存与日志都写到临时目录。
"""

import asyncio
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

os.environ["AI_MODE"] = "live"
os.environ["GEMINI_API_KEY"] = "AIzaSySTUB_FOR_TESTS"
os.environ["DAILY_REQUEST_LIMIT"] = "3"
os.environ["PER_MINUTE_LIMIT"] = "50"

import llm  # noqa: E402
import mock  # noqa: E402
from schema import TASK_MODELS  # noqa: E402

TMP = Path(tempfile.mkdtemp(prefix="copilot-test-"))
llm.CACHE_DIR = TMP / "cache"
llm.CACHE_DIR.mkdir(parents=True, exist_ok=True)
llm.USAGE_LOG = TMP / "usage.jsonl"

CALLS = {"count": 0, "delay": 0.15}


async def stub_call(task, system, user):
    CALLS["count"] += 1
    await asyncio.sleep(CALLS["delay"])
    return TASK_MODELS[task].model_validate(mock.MOCKS[task](project={}, persona={}, text="x", reply="x", goal="x", transcript="x", income=1, hours=1)).model_dump(), {
        "in_tokens": 100,
        "out_tokens": 50,
        "latency_ms": 10,
        "attempts": 1,
    }


llm._call_gemini = stub_call
llm.settings.model = "stub-model"

PAYLOAD = {"project": {"name": "T"}, "persona": {}, "text": "hello", "max_chars": 100}


async def main() -> int:
    failures = []

    def check(ok, name, extra=""):
        print(("PASS " if ok else "FAIL ") + name + (" :: " + str(extra) if extra else ""))
        if not ok:
            failures.append(name)

    # 1) 首次调用走上游并写缓存
    data1, meta1 = await llm.run_task("evaluate", PAYLOAD)
    check(meta1["source"] == "live", "首次调用穿透上游", meta1["source"])
    check(CALLS["count"] == 1, "上游只被调用 1 次", CALLS["count"])

    # 2) 相同输入命中缓存
    data2, meta2 = await llm.run_task("evaluate", PAYLOAD)
    check(meta2["source"] == "cache", "相同输入命中缓存", meta2["source"])
    check(CALLS["count"] == 1, "命中缓存不再打上游", CALLS["count"])
    check(data2 == data1, "缓存内容与首次一致")

    # 3) 并发合并：同一输入同时发起两次，只打一次上游
    CALLS["count"] = 0
    other = dict(PAYLOAD, text="concurrent-input-unique")
    await asyncio.gather(llm.run_task("evaluate", other), llm.run_task("evaluate", other))
    check(CALLS["count"] == 1, "并发同输入只打一次上游", CALLS["count"])

    # 4) 记账
    usage = llm.usage_today()
    check(usage["calls"] == 2, "成功调用计 2 次", usage["calls"])
    check(usage["cached"] == 1, "缓存命中计 1 次", usage["cached"])
    check(usage["dailyLimit"] == 3, "每日上限读自配置", usage["dailyLimit"])

    # 5) 配额：已用 2 次，上限 3，再发两次应触发
    await llm.run_task("evaluate", dict(PAYLOAD, text="third-distinct-input"))
    try:
        await llm.run_task("evaluate", dict(PAYLOAD, text="fourth-distinct-input"))
        check(False, "超过每日上限应抛 QuotaExceeded")
    except llm.QuotaExceeded as exc:
        check(exc.scope == "daily", "超过每日上限抛 QuotaExceeded", exc.message[:24])

    # 6) 日志行数（1 次穿透 + 1 次命中 + 1 次并发穿透 + 1 次第三次穿透）
    rows = [line for line in llm.USAGE_LOG.read_text(encoding="utf-8").splitlines() if line.strip()]
    check(len(rows) == 4, "用量日志写入 4 行", len(rows))

    print("-" * 46)
    print("RESULT fails=" + str(len(failures)) + "  tmp=" + str(TMP))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))