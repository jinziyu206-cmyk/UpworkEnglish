"""诊断脚本：验证 live 模式下的错误路径与超时行为。

用法：
  python scripts/probe_upstream.py            # 用 server/.env 里的真实 Key 发一次最小请求
  python scripts/probe_upstream.py --fake-key # 用假 Key 走一遍失败路径（不产生费用）

只发一次 evaluate 请求，用于确认 Key / 代理 / 错误映射是否正常。
"""

import asyncio
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server"))

FAKE = "--fake-key" in sys.argv
if FAKE:
    os.environ["AI_MODE"] = "live"
    os.environ["GEMINI_API_KEY"] = "AIzaSyFAKE_KEY_FOR_ERROR_PATH_TEST"
    os.environ["REQUEST_TIMEOUT_MS"] = "8000"
    os.environ["MAX_RETRIES"] = "0"
    os.environ["DAILY_REQUEST_LIMIT"] = "1"

import llm  # noqa: E402

PAYLOAD = {
    "project": {"name": "探针项目", "bottomLine": "$650", "clientTags": ["预算敏感"], "stageIndex": 1},
    "persona": {"role": "全栈开发", "exp": "5 年经验", "tone": "专业顾问型"},
    "text": "Need a quick script by tomorrow, fixed $30.",
    "max_chars": 6000,
}


async def main() -> int:
    print(f"mode={llm.settings.ai_mode} live={llm.settings.live} model={llm.settings.model}")
    print(f"key={'set' if llm.settings.api_key else 'empty'} fake={FAKE}")
    try:
        data, meta = await llm.run_task("evaluate", PAYLOAD)
        print("OK source=", meta.get("source"), "keys=", list(data.keys()))
        print("verdict:", str(data.get("verdict"))[:60])
        return 0
    except llm.QuotaExceeded as exc:
        print(f"QUOTA {exc.scope}: {exc.message}")
        return 3
    except llm.UpstreamError as exc:
        print(f"UPSTREAM status={exc.status} retryable={exc.retryable}")
        print("message:", exc.message[:200])
        return 4


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))