"""把 Gemini Key 写进 server/.env.local，并立刻用后端真实链路验一次。

用法：
  python scripts/set_key.py                      # 自动读系统剪贴板里的 Key
  python scripts/set_key.py --key AIza...        # 直接给 Key
  python scripts/set_key.py --key AIza... --model gemini-3.5-flash-lite
  python scripts/set_key.py --key AIza... --no-probe
  python scripts/set_key.py --mode mock          # 退回离线演示模式

默认写 server/.env.local（你自己的私有文件，永不提交）；
加 --shared 则写进 server/.env（项目共享配置，适合给别人用）。
Key 不会进前端、不会进 zip。
"""

import argparse
import json
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV_SHARED = ROOT / "server" / ".env"
ENV_LOCAL = ROOT / "server" / ".env.local"
DEFAULT_TARGET = ENV_LOCAL
API = "http://127.0.0.1:8000"
DEFAULT_MODEL = "gemini-3.5-flash-lite"

PROBE_PAYLOAD = {
    "project": {
        "name": "Key 连通性探针",
        "clientTags": ["预算敏感"],
        "bottomLine": "$650",
        "stageIndex": 1,
    },
    "persona": {"role": "全栈开发", "exp": "5 年经验", "tone": "专业顾问型"},
    "text": "Need a quick Python script to scrape 50 sites by tomorrow, fixed $30.",
}


def mask(key: str) -> str:
    if len(key) <= 12:
        return "*" * len(key)
    return f"{key[:6]}…{key[-4:]}（共 {len(key)} 位）"


def read_clipboard() -> str:
    try:
        out = subprocess.run(
            ["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"],
            capture_output=True,
            text=True,
            timeout=8,
        )
        return (out.stdout or "").strip()
    except Exception:
        return ""


def valid(key: str) -> bool:
    return len(key) >= 20 and (key.startswith("AIzaSy") or key.startswith("AQ."))


def upsert_env(path: Path, values: dict) -> None:
    lines = []
    if path.exists():
        lines = path.read_text(encoding="utf-8").splitlines()
    keys = set(values)
    kept = []
    for line in lines:
        name = line.split("=", 1)[0].strip()
        if name in keys:
            continue
        kept.append(line)
    while kept and not kept[-1].strip():
        kept.pop()
    for name, value in values.items():
        kept.append(f"{name}={value}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(kept) + "\n", encoding="utf-8")


def list_models(key: str):
    """尽力校验模型是否存在；任何异常都静默跳过，不影响主流程。"""

    url = f"https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key={key}"
    try:
        with urllib.request.urlopen(url, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    names = []
    for item in data.get("models") or []:
        name = str(item.get("name") or "").replace("models/", "")
        methods = item.get("supportedGenerationMethods") or []
        if name and "generateContent" in methods:
            names.append(name)
    return names


def probe(timeout: int = 90) -> int:
    body = json.dumps(PROBE_PAYLOAD).encode("utf-8")
    req = urllib.request.Request(
        f"{API}/api/evaluate",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return report_error(exc.code, exc.read().decode("utf-8", "replace"))
    except urllib.error.URLError as exc:
        print(f"\n[!] 连不上本地后端：{exc.reason}")
        print("    先另开一个终端启动：.venv\\Scripts\\python.exe server\\app.py")
        return 4

    meta = payload.get("meta") or {}
    data = payload.get("data") or {}
    source = meta.get("source")
    print("\n✅ 打通了。")
    print(f"   来源：{source}    模型：{meta.get('model')}")
    print(f"   耗时：{meta.get('latency_ms')} ms    tokens：{meta.get('in_tokens')} / {meta.get('out_tokens')}")
    print(f"   判定：{str(data.get('verdict'))[:60]}")
    if source == "cache":
        print("   （命中了本地缓存，说明之前已经成功调用过同一条输入）")
    return 0


def report_error(status: int, text: str) -> int:
    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        payload = {}
    message = str(payload.get("message") or text)[:300]
    upstream = payload.get("upstreamStatus")

    print(f"\n❌ 失败：HTTP {status}")
    if upstream == 400 or "API key not valid" in message or "API_KEY_INVALID" in message:
        print("   原因：Key 无效（Google 明确拒绝了这个 Key）。")
        print("   检查：有没有复制完整、有没有在 AI Studio 里删掉/吊销过、有没有多余空格。")
    elif upstream in (401, 403):
        print("   原因：Key 有效但没权限（项目未开通该模型，或被组织策略拦截）。")
        print("   检查：Google AI Studio 里该 Key 所属项目是否启用了 Generative Language API。")
    elif upstream == 429:
        print("   原因：上游限流或免费额度用尽。稍等一分钟再试。")
    elif status == 429:
        print("   原因：本地每日/每分钟限额挡住了。改 server/.env 里的 DAILY_REQUEST_LIMIT。")
    else:
        print("   提示：网络、代理或模型名可能有问题。可先跑 python scripts/probe_upstream.py 看细节。")
    print(f"   上游信息：{message}")
    return 5


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--key", default="")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--mode", default="live", choices=["live", "mock"])
    parser.add_argument("--shared", action="store_true", help="写进 server/.env（项目共享）而不是 .env.local")
    parser.add_argument("--no-probe", action="store_true")
    args = parser.parse_args()

    target = ENV_SHARED if args.shared else DEFAULT_TARGET

    if args.mode == "mock":
        upsert_env(target, {"AI_MODE": "mock"})
        print(f"已切回离线演示模式（AI_MODE=mock），写入 {target}。刷新页面即生效。")
        return 0

    key = (args.key or "").strip().strip('"').strip("'")
    if not key:
        key = read_clipboard().strip('"').strip("'")
        if key:
            print(f"从剪贴板读到：{mask(key)}")
    if not key:
        key = input("粘贴 Gemini API Key：").strip().strip('"').strip("'")

    if not valid(key):
        print(f"\n❌ 这个值不像 Gemini Key：{mask(key)}")
        print("   正常应以 AIzaSy 或 AQ. 开头，长度 20 位以上。")
        return 2

    models = list_models(key)
    if models is not None and args.model not in models:
        print(f"\n⚠️  这个 Key 看不到模型 {args.model}。")
        print("   可用（含 generateContent）的模型举例：")
        for name in models[:8]:
            print("     " + name)
        print("   可换一个：--model <上面任意一个>")

    upsert_env(target, {"AI_MODE": "live", "GEMINI_API_KEY": key, "GEMINI_MODEL": args.model})
    print(f"已写入 {target}")
    print(f"  GEMINI_API_KEY={mask(key)}")
    print(f"  GEMINI_MODEL={args.model}")
    print("  后端会自动热加载，不用重启；前端刷新页面徽标就会变。")

    if args.no_probe:
        return 0
    print("\n正在发一次真实请求验证（会产生 1 次极小的 token 消耗）…")
    return probe()


if __name__ == "__main__":
    sys.exit(main())