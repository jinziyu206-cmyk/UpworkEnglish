"""契约冒烟测试。

默认 AI_MODE=mock，不产生任何付费调用。
真实调用需显式加 --live（会产生费用，请确认额度）。
"""

import json
import os
import sys
from pathlib import Path

os.environ.setdefault("AI_MODE", "mock")

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

from schema import TASK_MODELS  # noqa: E402
import llm  # noqa: E402

PROJECT = {
    "name": "澳洲电商网站爬虫与AI自动分类工具",
    "clientTags": ["预算敏感", "急单要求高"],
    "bottomLine": "报价底线 $650；绝不免费做后台可视化界面",
    "historyNotes": "已确认目标站点无强反爬，客户希望周五前看到初版 Demo。",
    "stageIndex": 1,
}
PERSONA = {"role": "全栈开发 / Python 自动化工程师", "exp": "5 年交付经验", "tone": "专业顾问型"}

CASES = [
    ("evaluate", {"project": PROJECT, "persona": PERSONA, "text": "Need a quick script to scrape 50 sites by tomorrow, fixed $30.", "max_chars": 6000}),
    ("replies", {"project": PROJECT, "persona": PERSONA, "decision": "depends", "condition": "先测 3 份样本", "text": "", "max_chars": 6000}),
    ("teleprompter", {"project": PROJECT, "persona": PERSONA, "goal": "确认数据字段并延后联调 2 天", "max_chars": 6000}),
    ("simulate", {"project": PROJECT, "persona": PERSONA, "reply": "I understand budget matters, but messy files cost more time.", "max_chars": 6000}),
    ("review", {"project": PROJECT, "persona": PERSONA, "transcript": "Client: can you also add CSV export? Me: that is Phase 2.", "max_chars": 6000}),
    ("final", {"project": PROJECT, "persona": PERSONA, "income": 650, "hours": 12, "max_chars": 6000}),
]


def assert_no_undefined(value, path="data"):
    if isinstance(value, str):
        assert "undefined" not in value.lower(), f"{path} 出现 undefined：{value[:60]}"
    elif isinstance(value, dict):
        for k, v in value.items():
            assert v is not None, f"{path}.{k} 为 None"
            assert_no_undefined(v, f"{path}.{k}")
    elif isinstance(value, list):
        for i, v in enumerate(value):
            assert_no_undefined(v, f"{path}[{i}]")


async def main() -> int:
    live = "--live" in sys.argv
    if live:
        os.environ["AI_MODE"] = "live"
        llm.settings.ai_mode = "live"
        print("!! 真实调用模式，会产生费用")
    else:
        print("mock 模式：不产生付费调用")

    failed = 0
    for task, payload in CASES:
        try:
            data, meta = await llm.run_task(task, payload)
            model = TASK_MODELS[task].model_validate(data)
            assert_no_undefined(model.model_dump())
            print(f"PASS {task:12s} source={meta['source']:5s} keys={len(data)}")
        except Exception as exc:  # noqa: BLE001
            failed += 1
            print(f"FAIL {task:12s} {type(exc).__name__}: {exc}")

    print("-" * 50)
    print(json.dumps(llm.usage_today(), ensure_ascii=False))
    return 1 if failed else 0


if __name__ == "__main__":
    import asyncio

    raise SystemExit(asyncio.run(main()))