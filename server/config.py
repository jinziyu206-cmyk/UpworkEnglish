"""运行配置：只从服务端环境变量读取，Key 不下发到浏览器。

两层配置，后者覆盖前者：
- server/.env        项目共享配置（模型、限额，可提交示例）
- server/.env.local  本机私有配置（你的 Key、临时切 mock），永不提交
"""

import json
import os
from pathlib import Path

from dotenv import load_dotenv

SERVER_DIR = Path(__file__).resolve().parent
ROOT_DIR = SERVER_DIR.parent
APP_DIR = ROOT_DIR  # 页面就是项目根：index.html + js/（不再有 frontend/ 一层）
INDEX_FILE = APP_DIR / "index.html"
JS_DIR = APP_DIR / "js"
CACHE_DIR = ROOT_DIR / ".cache" / "ai"
LOG_DIR = ROOT_DIR / "logs"
USAGE_LOG = LOG_DIR / "ai-usage.jsonl"
ENV_PATH = SERVER_DIR / ".env"
LOCAL_ENV_PATH = SERVER_DIR / ".env.local"
ENV_FILES = (ENV_PATH, LOCAL_ENV_PATH)

DEFAULT_MODEL = "gemini-3.5-flash-lite"

MANAGED_KEYS = (
    "AI_MODE",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "GEMINI_MODEL",
    "DAILY_REQUEST_LIMIT",
    "PER_MINUTE_LIMIT",
    "MAX_INPUT_CHARS",
    "MAX_OUTPUT_TOKENS",
    "REQUEST_TIMEOUT_MS",
    "MAX_RETRIES",
    "CACHE_TTL_HOURS",
)

for _path in ENV_FILES:
    load_dotenv(_path, override=True)


def _int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


class Settings:
    """一次读取，进程内复用；.env 被改写时可在请求内热加载。"""

    def __init__(self) -> None:
        self._env_stamp = None
        self._env_keys = None
        self.reload()

    # ---- .env 热加载 ----

    @staticmethod
    def _stamp():
        """两份配置文件的修改时间，任一变化即触发热加载。"""

        stamps = []
        for path in ENV_FILES:
            try:
                st = path.stat()
                stamps.append((st.st_mtime_ns, st.st_size))
            except OSError:
                stamps.append(None)
        return tuple(stamps)

    def reload(self) -> None:
        """重新读取 server/.env 与 server/.env.local。写 Key 后不必重启后端。"""

        names = set()
        for path in ENV_FILES:
            try:
                raw = path.read_text(encoding="utf-8")
            except OSError:
                continue
            for line in raw.splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                names.add(line.split("=", 1)[0].strip())

        # 上一次由配置文件注入、这次两份文件里都删掉的键，必须清掉，不能沿用旧值。
        # 只清「上一轮来自文件」的键，避免误删外部进程/测试传进来的环境变量。
        if self._env_keys is not None:
            for name in self._env_keys - names:
                if name in MANAGED_KEYS:
                    os.environ.pop(name, None)

        for path in ENV_FILES:
            load_dotenv(path, override=True)
        self._env_keys = names

        self.ai_mode = (os.getenv("AI_MODE") or "live").strip().lower()
        self.api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
        self.model = (os.getenv("GEMINI_MODEL") or DEFAULT_MODEL).strip()

        self.daily_limit = _int("DAILY_REQUEST_LIMIT", 80)
        self.per_minute_limit = _int("PER_MINUTE_LIMIT", 10)
        self.max_input_chars = _int("MAX_INPUT_CHARS", 6000)
        self.max_output_tokens = _int("MAX_OUTPUT_TOKENS", 900)
        self.timeout_ms = _int("REQUEST_TIMEOUT_MS", 45000)
        self.max_retries = _int("MAX_RETRIES", 2)
        self.cache_ttl_hours = _float("CACHE_TTL_HOURS", 168.0)
        self._env_stamp = self._stamp()

    def maybe_reload(self) -> bool:
        if self._stamp() != self._env_stamp:
            self.reload()
            return True
        return False

    @property
    def key_present(self) -> bool:
        key = self.api_key
        return len(key) >= 20 and (key.startswith("AIzaSy") or key.startswith("AQ."))

    @property
    def live(self) -> bool:
        return self.ai_mode != "mock" and self.key_present

    @property
    def mode_reason(self) -> str:
        """"live" 之外的原因，供前端提示。"""

        if self.live:
            return "live"
        if self.ai_mode == "mock":
            return "force_mock"
        if not self.api_key:
            return "no_key"
        return "bad_key"


settings = Settings()


def load_pricing() -> dict:
    """单价配置。留空表示不估算金额，只报 token 数，避免臆造价格。"""

    path = SERVER_DIR / "pricing.json"
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def estimate_cost(model: str, in_tokens: int, out_tokens: int):
    pricing = load_pricing().get(model) or {}
    inp = pricing.get("input_per_1m")
    out = pricing.get("output_per_1m")
    if inp is None or out is None:
        return None
    return round(in_tokens / 1_000_000 * float(inp) + out_tokens / 1_000_000 * float(out), 6)


CACHE_DIR.mkdir(parents=True, exist_ok=True)
LOG_DIR.mkdir(parents=True, exist_ok=True)