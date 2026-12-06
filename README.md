# 海外接单商务副驾 (Overseas Freelance Business Copilot)

面向在 Upwork / Fiverr 接单的海外自由职业者，做三件事：判断这单值不值得接、把报价和边界谈清楚、把沟通结果沉淀成下次能用的记忆。

两条交付线：

- **Web 版**（根目录 `index.html` + `js/` + `server/`）：真实调用 Gemini，本机 Python 后端代理，浏览器里没有任何 Key。
- **小红书小工具版**（`overseas-copilot-minitool/`，打包 `.zip`）：容器禁网，走离线数据；后续接平台自带 AI（见「下一步」）。

---

## 当前进度（2026-12-07）

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| 后端 API | ✅ | FastAPI 单进程同时托管页面与 `/api/*`，六个任务端点 |
| 真实模型 | ✅ 已跑通 | 默认 `gemini-3.5-flash-lite`；已有一次真机成功调用：3181 ms，377 进 / 232 出 tokens |
| `undefined` | ✅ 已消除 | 服务端契约 + 前端兜底两层防护，自动化断言「整页无 undefined」 |
| 前端 | ✅ 重写 | 自包含 CSS，零 CDN、零构建，375px 已验证 |
| Key 管理 | ✅ | 一键写入 + 热加载，不需要重启后端 |
| 成本控制 | ✅ | 缓存 / 配额 / 重试上限 / 并发合并 / 用量记账，测试默认不产生付费调用 |
| 小红书 zip | ✅ | 已接平台 AI + 离线规则引擎双通道，`Upload_ver\overseas-copilot-minitool-v2.zip` 待真机验证 |

**验证记录**

- `scripts/test_control.py`：11 项全 PASS（缓存穿透与命中、并发合并、配额、记账）。
- `scripts/smoke_ai.py`：六个任务契约全 PASS（mock 模式，不花钱）。
- `scripts/ui_check.mjs`：21 项全 PASS，分别覆盖 mock 与 live 桩两种状态。
- `scripts/minitool_check.mjs`：19 项全 PASS（平台 AI 走通 / 未加白回落 / 离线读原文 / 额度提示 / 空 choices / 记忆写回 / 整页无 undefined）。
- 真实调用：`status: ok`，`latency_ms: 3181`，模型 `gemini-3.5-flash-lite`。

---

## 本轮遇到的问题与现在的方案

| 问题 | 根因 | 现在的方案 |
| --- | --- | --- |
| 页面到处是 `undefined`，有的按钮点了直接卡住 | 前后端从来没有契约：后端返回 `costAndTime`，前端读 `costRisk`；`icebreaker` / `agendaControl` / `emergencyCards` 被读成 `icebreak` / `agendaScripts` / `shieldScripts`；`subtext` 是数组却被直接插值；`generateReplies(project, persona, decision)` 实参顺序错位，`profile` 变 undefined 导致写信整段挂死 | 后端用 pydantic 定义六个任务的出参，并用 `response_schema` 约束模型输出；前端所有字段走 `safeText` / `safeLines`，缺字段只显示占位符；自动化断言「整页无 undefined」把这条钉死 |
| 断网就白屏 | `index.html` 依赖 `cdn.tailwindcss.com`，本地 `libs/tailwind.min.js` 又是 0 字节空文件 | 换成自包含 `<style>` + 原生事件委托，零外部资源、零构建 |
| 多个按钮点了没反应 | 调用了不存在的 `exportData` / `handleDocUpload` / `createNewProject`；`openProfileModal()` 打开的 id 是 `profile-modal`，实际元素是 `modal-profile` | 渲染层整体重写，统一 `data-action` 事件委托，id 全部对齐 |
| `python server\app.py` 报 `ModuleNotFoundError: No module named 'fastapi'` | 在 `D:\` 用系统 Python 执行，依赖却装在项目自己的 `.venv` 里 | 新增 `start.cmd` / `start.ps1` 一键启动；文档写明必须用 `.\.venv\Scripts\python.exe` |
| 改了 `.env` 必须重启，且单测偶发拿不到 Key | 热加载首次读取时把「文件里没有的键」全部清掉，误删了外部进程/测试传入的环境变量 | 只清理「上一轮由配置文件注入」的键；`.env` 与 `.env.local` 任一变化都触发重载 |
| 截图里「阶段进度该亮的没亮」 | 缩放查看的视觉误判，加上 `captureBeyondViewport` 在无头浏览器里的渲染假象 | 改为断言计算样式（`rgb(15,23,42)` + 白字），截图改 clip 方式并先清 `localStorage` |
| 小红书里想「填 Key + 模型」直接调 Gemini | 容器禁 `fetch` / `XMLHttpRequest` / 外部资源，填了也发不出请求；平台文档也要求移除包内 API Key | 改走平台注入的 `window.xhs.AI`（零 Key、无 token 费用），未加白或超配额时静默回落离线规则引擎 |
| 真机上「AI 好像没读我输入的内容，只给默认回答」 | 平台 AI 未加白时整条链路落到离线引擎，而旧离线引擎只看 `text.length > 160` 分风险，潜台词、成本、建议全是写死的同一套话术，任何输入都同一个答案 | 新增 `analyzeInput()` 按原文抽金额 / 工期词 / 加需求词 / 含糊词 / 砍价词，重写评估、写信、演练、复盘四处的离线分支，输出回引原文片段；来源标签改为「来源：离线规则引擎 · 结果由你贴的原文规则生成」；Web 版经实测本来就区分输入（同一接口不同 text 返回不同结论），无需改动 |

---

## 快速开始

```powershell
cd D:\AItools_Workspace\overseas-copilot\01_UpworkEnglish
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r server\requirements.txt
.\.venv\Scripts\python.exe scripts\set_key.py     # 读剪贴板里的 Key，写入 server\.env.local 并立即验证
```

启动（三选一）：

```powershell
.\start.cmd                                        # 双击也行，端口被占用会给出提示
.\start.ps1
.\.venv\Scripts\python.exe server\app.py           # 必须在项目根目录
```

打开 <http://localhost:8000>。徽标含义：`AI 在线`（真实调用）/ `演示模式`（没读到 Key）/ `后端未连接`（后端没起）。

完整说明（代理、配额、自检脚本、故障排查）见 **[docs/RUN.md](docs/RUN.md)**。

---

## 小红书小工具（zip）

源码在 `overseas-copilot-minitool/`，产物放上层 `Upload_ver/`。

| 项 | 值 |
| --- | --- |
| appId | `6b156613ebbfa50015cd3c79` |
| 当前产物 | `Upload_ver\overseas-copilot-minitool-v2.zip`（29 KB，3 个文件，`index.html` 在根） |
| 文件 | `index.html`（自包含样式）/ `ai.js`（平台 AI 适配）/ `app.js`（业务 + 离线引擎） |
| AI 来源 | 优先 `window.xhs.AI` 的 `DeepSeek-V4.1-Flash-1017`；未注入 / 未加白 / 额度用完 / 内容被拦 / 超时 / 返回格式异常，全部自动回落离线规则引擎，并在结果下方标注来源与原因 |
| 离线规则引擎 | 无 AI 时不再吐固定话术：`analyzeInput()` 从你贴的原文里抽金额、工期紧迫词、加需求词、含糊词、砍价词、长期合作词，据此算风险等级、时薪与工时，输出里回引原文片段（`你贴的原文（N 字符）："…"`）。只按文本规则判断，不理解语义 |
| 数据存储 | 优先平台 `setStorage`/`getStorage`（客户端 9.46+），老版本回落内存 + `localStorage`；旧数据一次性迁移到平台存储 |

打包与自测：

```powershell
.\.venv\Scripts\python.exe .skill\minitool-zip-builder\scripts\audit_artifact.py overseas-copilot-minitool
Compress-Archive -Path overseas-copilot-minitool\* -DestinationPath ..\Upload_ver\overseas-copilot-minitool-v2.zip -Force
$env:CDP_PORT=9333; node scripts\minitool_check.mjs        # 19 项断言：平台 AI / 回落 / 离线读原文 / 无 undefined
```

上传前请自行完成三步验证（我这边只做到本地桩验证）：**创服平台模拟器跑一遍完整流程 → Android 真机扫码 → iOS 真机扫码**。真机上没看到「来源：平台 AI」时，说明该 appId 还没加白，此时走离线引擎属于预期行为，需在群里提交 uid 让平台加白。

---

## 配置：分两层，个人 Key 单独放

| 文件 | 放什么 | 是否提交 |
| --- | --- | --- |
| `server\.env` | 共享项：模型名、限额、代理 | 可以提交，模板见 `server\.env.example` |
| `server\.env.local` | 你自己的 Key、临时切 mock | **永不提交**（已进 `.gitignore`） |

`.env.local` 覆盖 `.env`，两份任一改动都会热加载，不用重启。

```powershell
.\.venv\Scripts\python.exe scripts\set_key.py --key AIzaSy...            # 默认写 .env.local
.\.venv\Scripts\python.exe scripts\set_key.py --key AIzaSy... --shared   # 写 .env
.\.venv\Scripts\python.exe scripts\set_key.py --model gemini-3.8-flash   # 换模型
.\.venv\Scripts\python.exe scripts\set_key.py --mode mock                # 退回离线演示
```

默认模型 `gemini-3.5-flash-lite`。`set_key.py` 会顺手核对你的 Key 能否看到该模型，看不到就列出可用模型。

---

## 目录结构

```
index.html              页面（自包含 CSS，无 CDN）
js/                     前端脚本 app / ai-mock / ai-service / battle-mode
server/                 本地后端
  app.py                  FastAPI 入口 + /api/* 六个端点，只对外开 index.html 与 /js
  schema.py               出参契约（pydantic）
  prompts.py              六个任务的提示词
  llm.py                  调用、缓存、配额、重试、记账
  mock.py                 离线演示数据（与契约同构）
  .env / .env.local       共享配置 / 本机私有配置
start.cmd / start.ps1   一键启动（只用 .venv，不受系统 python 影响）
scripts/                set_key / smoke_ai / test_control / probe_upstream / stub_live / ui_check.mjs / ui_shot.mjs
docs/RUN.md             运行与排障
overseas-copilot-minitool/   小红书小工具源码（打包源，Zip 产物放上层 Upload_ver/）
.skill/                 小工具封装规范与打包审计脚本
```

工作区约定：本目录是**唯一可改的副本**，`D:\AItools_Workspace\overseas-copilot` 下另有 `00_通用模板/`、`Upload_ver/`（发布包存放），那两个不要动。

### 本轮清理（2026-12-07）

父目录 `overseas-copilot\` 现在只剩 `00_通用模板`、`01_UpworkEnglish`、`Upload_ver` 三个目录；下面这些已删除（内容都在 git 历史里）：

| 删除项 | 原因 |
| --- | --- |
| `api\generate.js`（0 B） | 早期 Vercel 函数空壳，无任何引用 |
| `frontend\libs\tailwind.min.js`（0 B） | CDN 兜底残留，页面自包含样式后不再使用 |
| `frontend\css\custom.css` | 旧版样式，新版 `index.html` 无引用 |
| 根目录 `js\ai-service.js` | 游离的旧副本，与 `frontend\js\ai-service.js` 不同版本、无人引用 |
| `frontend-legacy\` | 旧 Tailwind 版备份，只为对照保留，现已无用 |
| `minitool-package\` | 与 `overseas-copilot-minitool\` 完全同源的第二份快照 |
| `worker\`（空目录） | 早期设想的后台进程，从未实现 |
| 父级 `README.md`、`.clineignore` | 与新目录下的同名文件重复 |

---

## 技术底线

1. 前端不引用外部 CDN，样式本地或内联。
2. 浏览器零 Key；Key 只在服务端配置文件里，永远不经过 HTTP 响应体。
3. 后端统一用 `google-genai`（`from google import genai`），兼容 `AQ.` / `AIzaSy` 两种 Key。
4. 改字段契约必须同步 `server/schema.py` → `server/mock.py` → `js/ai-mock.js` → 渲染层。
5. 新增付费调用路径必须同时具备：缓存键、配额检查、`logs/ai-usage.jsonl` 记账。
6. 小红书容器内禁止 `fetch` / `XHR` / CDN / 外部资源；打包后用 `.skill/minitool-zip-builder/scripts/audit_artifact.py` 审计。

---

## 下一步

- **小红书 appId 加白**：`window.xhs.AI` 已接好，但内测阶段需要给 `6b156613ebbfa50015cd3c79` 的 uid 加白，真机才会走平台模型；未加白自动回落离线引擎，不影响可用性。
- **单价配置**：`server/pricing.json` 里填 `input_per_1m` / `output_per_1m` 后，页面才会显示估算金额（现在只报 token 与次数，不猜价格）。
- **内容深度**：会前急救、甲方演练等模块的案例库扩充；注意小工具侧同一套 prompt 在 `ai.js` 里，改的时候两边一起改。

---

## 给 AI 编程助手的接手指令

1. 先读 `docs/RUN.md` 了解启动方式与三种运行模式。
2. 改模型输出结构时，先改 `server/schema.py`，再同步 `mock.py` 与 `ai-mock.js`，最后改渲染层。
3. 渲染任何后端字段都必须走 `App.safeText` / `App.safeLines`，禁止裸插值。
4. 动小红书 zip 前先读 `.skill/minitool-zip-builder/SKILL.md`：容器禁止 `fetch`/XHR、禁止 CDN，改完跑审计脚本。
5. 新增付费调用路径时，必须同时补上缓存键、配额检查与 `logs/ai-usage.jsonl` 记账。
6. 起后端不要用系统 `python`，用 `.venv` 里的解释器或 `start.cmd`。