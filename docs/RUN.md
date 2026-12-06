# 本地运行说明（Web 版 + Gemini 后端）

前端页面本身不联网、不含任何 Key；所有模型调用都由本机的 Python 后端转发。

## 1. 准备环境

```powershell
cd D:\AItools_Workspace\overseas-copilot
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r server\requirements.txt
```

## 2. 配置 Key

一条命令搞定（推荐）：先把 Key 复制到剪贴板，然后

```powershell
.\.venv\Scripts\python.exe scripts\set_key.py
```

它会做四件事：写进 `server\.env.local` → 校验前缀（`AIzaSy` / `AQ.`）→ 顺带核对你的 Key 能否看到该模型 → 立刻发一次真实请求并给出结论。

**配置分两层，后者覆盖前者：**

| 文件 | 放什么 | 是否提交 |
| --- | --- | --- |
| `server\.env` | 项目共享配置（模型名、限额、代理） | 可以提交，模板见 `.env.example` |
| `server\.env.local` | 你自己的 Key、临时切 mock 这类私有项 | **永不提交**（已在 `.gitignore`） |

所以「我自己用」写 `.env.local`，「给别人/上线」写 `.env`：

```powershell
.\.venv\Scripts\python.exe scripts\set_key.py --key AIzaSy...            # 默认写 .env.local
.\.venv\Scripts\python.exe scripts\set_key.py --key AIzaSy... --shared   # 写 .env（共享）
.\.venv\Scripts\python.exe scripts\set_key.py --model gemini-3.8-flash   # 换模型
.\.venv\Scripts\python.exe scripts\set_key.py --mode mock                # 退回离线演示模式
```

手动改也行，`.env.local` 里最少一行：

```ini
GEMINI_API_KEY=你的Key            # AQ. 或 AIzaSy 开头
GEMINI_MODEL=gemini-3.5-flash-lite
```

- **写完不用重启后端**：两份文件任一变化都会热加载，刷新页面徽标就变。
- 成功时输出形如：`✅ 打通了。来源：live 模型：gemini-3.5-flash-lite 耗时：1840 ms`。
- 失败会直接说原因：Key 无效 / 无权限 / 模型名不存在 / 上游限流 / 本地限额 / 后端没启动。
- 模型默认 `gemini-3.5-flash-lite`（Google 当前对新项目推荐 3.5 Flash-Lite 与 3.8 Flash，2.5 系列已限制新项目接入）。

## 3. 启动

```powershell
.\.venv\Scripts\python.exe server\app.py
```

打开 <http://localhost:8000>。一个进程同时提供页面和 `/api/*`，不需要再开别的服务。

页面右上角徽标就是当前状态：

| 徽标 | 含义 |
| --- | --- |
| AI 在线（绿） | 真实 Gemini 调用，鼠标悬停可看模型名 |
| 演示模式（黄） | 后端起来了但没有可用 Key，返回内置演示数据 |
| 后端未连接（灰） | 后端没启动，页面仍可点，全部走离线演示数据 |

## 4. 国内网络

后端需要能访问 `generativelanguage.googleapis.com`。直连不通时在 `server/.env` 里加：

```ini
HTTPS_PROXY=http://127.0.0.1:7890
HTTP_PROXY=http://127.0.0.1:7890
```

端口按你自己的代理软件改。改完重启后端生效。httpx 会读这两个变量，不需要额外配置。

## 5. 成本控制

所有上限都能在 `server/.env`（共享）或 `server/.env.local`（本机）里调：

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `DAILY_REQUEST_LIMIT` | 80 | 每天最多真实调用次数，超了返回 429 并降级演示数据 |
| `PER_MINUTE_LIMIT` | 10 | 每分钟请求上限 |
| `MAX_INPUT_CHARS` | 6000 | 单次输入字符上限，超出截断 |
| `MAX_OUTPUT_TOKENS` | 900 | 单次输出 token 上限 |
| `REQUEST_TIMEOUT_MS` | 45000 | 单次上游超时 |
| `MAX_RETRIES` | 2 | 仅对 429/5xx 生效的退避重试次数 |
| `CACHE_TTL_HOURS` | 168 | 结果缓存有效期 |

- 缓存：`.cache/ai/<hash>.json`，相同输入 + 相同模型 + 相同人设直接命中，不产生费用。
- 记账：`logs/ai-usage.jsonl`，每行一条，含任务、模型、是否命中缓存、token 数、耗时、状态。
- 金额：`server/pricing.json` 里填单价（美元/百万 token）后，页面底部才会显示估算金额；留空只显示 token 与次数，不猜价格。

## 6. 自检脚本

```powershell
# 六个任务的契约断言，默认 mock，不花钱
.\.venv\Scripts\python.exe scripts\smoke_ai.py

# 真实调用一次，会产生费用
.\.venv\Scripts\python.exe scripts\smoke_ai.py --live

# 缓存 / 并发合并 / 配额 / 记账，全离线
.\.venv\Scripts\python.exe scripts\test_control.py

# 一次真实请求的最小探针（--fake-key 验证失败路径，不花钱）
.\.venv\Scripts\python.exe scripts\probe_upstream.py --fake-key

# 写 Key + 真实验证，一条命令（会产生 1 次极小消耗）
.\.venv\Scripts\python.exe scripts\set_key.py --key AIzaSy...

# 没有 Key 也想验证「真实 AI」的页面样式：起联调桩（先停 server/app.py）
.\.venv\Scripts\python.exe scripts\stub_live.py
```

前端回归（需要 Chrome）：

```powershell
# 1) 另开一个带调试端口的 Chrome
& "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" `
  --headless=new --remote-debugging-port=9333 `
  --user-data-dir="$env:TEMP\chr-cdp" about:blank

# 2) 跑六条主流程并校验整页无 undefined（mock 模式）
$env:CDP_PORT=9333; node scripts\ui_check.mjs "http://127.0.0.1:8000/index.html"

# 3) 验证 live 分支（徽标应为「AI 在线」、来源标签为「Gemini 实时」）
#    配合上面 stub_live.py 使用
$env:EXPECT_SOURCE="live"; node scripts\ui_check.mjs "http://127.0.0.1:8000/index.html"

# 4) 截图核对排版（宽 390 / 375）
node scripts\ui_shot.mjs "http://127.0.0.1:8000/index.html" "logs\ui-shot.png" 390
```

## 7. 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 模式、模型、Key 是否存在、今日用量 |
| GET | `/api/usage` | 今日调用 / 失败 / 缓存 / token / 金额 |
| POST | `/api/evaluate` | 商业参谋评估 |
| POST | `/api/replies` | 双渠道写信 |
| POST | `/api/teleprompter` | 会前提词器 |
| POST | `/api/simulate` | 甲方高压演练 |
| POST | `/api/review` | 沟通复盘与记忆更新 |
| POST | `/api/final` | 结项复盘 |

统一返回：`{ task, data, meta, today }`。`meta.source` 为 `live` / `cache` / `mock`，前端据此显示来源标签。

## 8. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| 徽标一直「演示模式」 | 两份配置里都没有可用 Key（必须是 `AQ.` 或 `AIzaSy` 开头）。跑 `scripts\set_key.py` 会直接告诉你哪里不对 |
| 徽标「后端未连接」，但页面能用 | 后端没启动，或你用的是 `python -m http.server 8080`。前端会把请求指向 `127.0.0.1:8000`，起后端即可 |
| 提示「Gemini 说这个 API Key 无效」 | Key 复制不全、已吊销、或带了空格。重新复制后 `scripts\set_key.py` 一次即可 |
| 提示「Gemini 拒绝了请求（无权限）」 | Key 有效但项目没权限：去 AI Studio 确认该 Key 所属项目已启用 Generative Language API |
| 提示「Gemini 返回限流（429）」 | 免费额度/每分钟配额用尽，等一会儿；本地限额也会返回 429，但会提示「本地调用已达上限」 |
| 一直转圈然后切演示数据 | 上游超时（默认 45s）。检查代理，或临时调大 `REQUEST_TIMEOUT_MS` |
| 端口 8000 被占用 | 改 `server/app.py` 末尾的 `port`，前端会跟着探 `8000`，端口改了要同步改 `frontend/js/ai-service.js` 的 `detectBase()` |
| 想彻底不花钱 | `scripts\set_key.py --mode mock`，或配置里设 `AI_MODE=mock`、`DAILY_REQUEST_LIMIT=0` |

## 9. 目录说明

```
server/        本地后端（FastAPI + google-genai + 成本控制）
  .env             项目共享配置（可提交）
  .env.local       本机私有配置（你的 Key，git 忽略）
frontend/      Web 版页面（自包含 CSS，无 CDN）
frontend-legacy/  旧 Tailwind 版备份，未接入 AI，仅作对照
scripts/       冒烟测试、控制层单测、上层探针、前端回归
logs/          用量日志（自动生成）
.cache/ai/     结果缓存（自动生成）
```