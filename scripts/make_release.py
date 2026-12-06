import os
import zipfile
import shutil

print("Starting release build script...")

AI_SERVICE_CODE = '''// 全局 AI 服务模块 - MVP 1.0 纯前端离线体验版
const SCENARIO_1 = {
  key: 's1',
  title: '案例1：低时薪画长期合作大饼',
  jd: 'Looking for a rockstar full-stack developer to build an MVP from scratch. Budget is $3-$5/hr for this initial phase, but we have huge funding coming and promise long-term partnership with higher rates later!',
  verdict: '建议拒绝低价白嫖单（或按正常市场价重新报价）',
  riskLevel: '高风险 · 典型白嫖画饼陷阱',
  subtext: '用“未来融资/长期合作（long-term partnership）”画大饼，实则压低首单报价；要求“from scratch（从零搭建MVP）”却只给 $3-$5/hr，属于典型的白嫖试探。',
  costRisk: '高风险（需求无边界，极易陷入无限期廉价返工，时薪远低于最低精力成本）。',
  advice: '切勿接受低价首单换长期承诺。直接按正常市场价报价，或明确限定首单仅交付极简核心页面。',
  replies: {
    accept: {
      chatVersion: "Hi! While I appreciate the vision of a long-term partnership, $3-$5/hr is significantly below market standards. If we can align on standard hourly rates, I'd love to help.",
      emailVersion: "Subject: Proposal Feedback\\n\\n$3-$5/hr is far below standard rates for MVP development."
    },
    reject: {
      chatVersion: "Thank you for reaching out! Unfortunately, I cannot take on MVP development from scratch at $3-$5/hr.",
      emailVersion: "Subject: Regarding your MVP project\\n\\nI must respectfully decline as it does not meet my minimum rate threshold."
    },
    depends: {
      chatVersion: "I am interested, but let us scope down the initial MVP to 1-2 core pages for a fixed milestone fee ($400) to test collaboration before long-term commitment.",
      emailVersion: "Subject: Alternative Milestone Proposal\\n\\nI propose scoping down Phase 1 to a specific core deliverable at a fixed price milestone ($400)."
    }
  }
};
'''


AI_SERVICE_CODE += '''
const SCENARIO_2 = {
  key: 's2',
  title: '案例2：看似简单脚本实则隐藏数据清洗',
  jd: 'Need a quick Python script to scrape 50 websites and export clean, deduplicated structured data to our CRM by tomorrow. Easy task for an expert, fixed price $30.',
  verdict: '建议拒绝一口价并拆分站点评估反爬',
  riskLevel: '极高风险 · 隐藏海量脏数据工作量',
  subtext: '嘴上说“quick/easy task”，但抓取 50 个不同结构的网站并做“clean, deduplicated”至少占 70% 的脏活工作量，且明天就要交付。',
  costRisk: '极高风险（50个网站反爬机制各异，通宵也未必能调通，$30美元固定总价严重倒挂）。',
  advice: '拒绝 $30 一口价，拆分工作量按站点数量计费，或要求对方先提供目标网站清单评估反爬难度。',
  replies: {
    accept: {
      chatVersion: "Hi! Scraping 50 unique websites and cleaning data by tomorrow requires custom parsers. $30 does not cover the technical work involved.",
      emailVersion: "Subject: Technical scope assessment\\n\\nParsing 50 distinct website structures with anti-bot handling is a multi-day engineering task."
    },
    reject: {
      chatVersion: "Thanks for the offer! Scraping 50 different sites with data deduplication under a 24-hour turnaround for $30 is not feasible.",
      emailVersion: "Subject: Project Inquiry Response\\n\\nDue to high complexity and tight deadline, I cannot accept this task under $30."
    },
    depends: {
      chatVersion: "I can help! Please send over the list of 50 target websites first so I can inspect anti-scraping controls. We can then price it per site cluster.",
      emailVersion: "Subject: Conditional Proposal & Anti-Scraping Evaluation\\n\\nPlease provide the URL list and sample output format for evaluation."
    }
  }
};
'''



AI_SERVICE_CODE += '''
const SCENARIO_3 = {
  key: 's3',
  title: '案例3：不加预算强行要求明天加功能',
  jd: 'Hi, great progress so far! By the way, can we also add an admin dashboard with CSV export and user role permissions? We need it ready by tomorrow demo without extra budget.',
  verdict: '果断触发 Scope Creep 拦截，要求加预算或延期',
  riskLevel: '中高风险 · 恶意范围蔓延 (Scope Creep)',
  subtext: '典型的范围蔓延（Scope Creep）。用“great progress”戴高帽，把原本属于二期的后台管理系统硬塞进一期免费交付。',
  costRisk: '中高风险（权限系统和导出功能涉及前后端联调，强行赶工极易引发线上 Bug）。',
  advice: '果断使用 Depends 策略，肯定对方需求合理，但明确告知该模块不在原定范围内，需增加预算或排入二期。',
  replies: {
    accept: {
      chatVersion: "Glad you like the progress! Adding an Admin Dashboard with role permissions and CSV export is a substantial new feature. I can include it for an additional $250.",
      emailVersion: "Subject: Scope Extension Request\\n\\nThe Admin Dashboard and RBAC permissions represent a new module outside our agreed initial scope."
    },
    reject: {
      chatVersion: "Thanks! To keep tomorrow demo stable, I strongly recommend sticking to our current agreed scope.",
      emailVersion: "Subject: Demo Preparation\\n\\nTo ensure tomorrow demo runs flawlessly, I suggest locking current features now."
    },
    depends: {
      chatVersion: "Great progress! I can build a mock admin view for tomorrow demo, but full CSV export & role permissions will be Phase 2 (+ $200).",
      emailVersion: "Subject: Phase 2 Plan for Admin Dashboard\\n\\nI agree that role permissions are crucial. We can launch them as Phase 2 after tomorrow demo."
    }
  }
};
'''


AI_SERVICE_CODE += '''
const CUSTOM_SCENARIO = {
  key: 'custom',
  title: '自定义 JD 初步风控自查清单',
  jd: '',
  verdict: '建议先锁定交付边界与样本测试',
  riskLevel: '中等风险 · 自定义风控排查',
  subtext: '已自动识别您粘贴的自定义需求文本。请重点检查对方是否存在隐性工作量、大饼承诺或无偿修改条款。',
  costRisk: '中等风险（建议在正式开发前确认技术文档与验收标准，避免工期蔓延）。',
  advice: '使用“Depends + 样本测试”策略，明确单次交付物边界与修改上限。',
  replies: {
    accept: {
      chatVersion: "Hi! Thank you for sharing the requirements. I have reviewed the details and am ready to start on Phase 1 based on our agreed timeline.",
      emailVersion: "Subject: Project Confirmation\\n\\nI have reviewed the specifications and am ready to initiate Phase 1 development."
    },
    reject: {
      chatVersion: "Thanks for reaching out! After careful review, this project does not align with my current stack and availability.",
      emailVersion: "Subject: Project Inquiry Follow-up\\n\\nDue to schedule limits, I will have to pass on this opportunity."
    },
    depends: {
      chatVersion: "Hi! The scope looks interesting. Before we dive into coding, let us confirm sample test files and milestone definition.",
      emailVersion: "Subject: Milestone Alignment Proposal\\n\\nI propose we split this into distinct milestones with clear acceptance criteria."
    }
  }
};

const AIService = {
  scenarios: { s1: SCENARIO_1, s2: SCENARIO_2, s3: SCENARIO_3 },
  currentScenario: SCENARIO_1,

  async evaluateBusiness(project, inputText, scenarioKey) {
    await this._delay(300);
    if (scenarioKey && this.scenarios[scenarioKey]) {
      this.currentScenario = this.scenarios[scenarioKey];
    } else if (inputText && inputText.trim()) {
      CUSTOM_SCENARIO.jd = inputText;
      CUSTOM_SCENARIO.subtext = '已分析您输入的自定义 JD 消息。请重点排查隐性工作量与无边界返工风险。';
      this.currentScenario = CUSTOM_SCENARIO;
    } else {
      this.currentScenario = SCENARIO_1;
    }

    return {
      verdict: this.currentScenario.verdict,
      riskLevel: this.currentScenario.riskLevel,
      subtext: this.currentScenario.subtext,
      costRisk: this.currentScenario.costRisk,
      advice: this.currentScenario.advice,
      recommendedChoice: 'depends'
    };
  },

  async generateReplies(project, persona, decision) {
    await this._delay(300);
    const replies = (this.currentScenario.replies && this.currentScenario.replies[decision]) || CUSTOM_SCENARIO.replies[decision];
    return {
      chatVersion: replies.chatVersion,
      emailVersion: replies.emailVersion,
      strategyTip: '💡 话术心机：不卑不亢、专业得体，用规则和数据捍卫自己的时薪与底线。'
    };
  },

BATTLE_MODE_CODE = '''/**
 * 模式二：【Upwork 接单防坑互动模拟器（v1.0 案例体验版）】
 */
const BattleMode = {
  activeScenarioKey: 's1',
  lastEvaluationData: null,

  init() {
    this.render();
    setTimeout(() => {
      this.selectScenario('s1');
    }, 100);
  },

  render() {
    const container = document.getElementById('battle-view');
    if (!container) return;
    container.innerHTML = this.renderWorkspace();
    if (window.lucide) lucide.createIcons();
  },

  renderWorkspace() {
    return `
      <div class="max-w-4xl mx-auto space-y-4">
        <div class="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm text-center sm:text-left">
          <div class="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <h2 class="text-base sm:text-lg font-bold text-slate-900 flex items-center justify-center sm:justify-start gap-2">
                <i data-lucide="shield-alert" class="w-5 h-5 text-amber-600"></i>
                Upwork 接单防坑互动模拟器
              </h2>
              <p class="text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded-md border border-amber-200/80 mt-1.5 inline-block font-medium">
                v1.0 精选案例体验版（内置高频接单避坑剧本，支持自定义文本的 AI 实时版即将上线）
              </p>
            </div>
            <span class="text-xs bg-slate-900 text-amber-400 px-3 py-1 rounded-full font-semibold shrink-0">
              ⚡ 纯前端离线体验
            </span>
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 shadow-sm space-y-4">
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
              <i data-lucide="sparkles" class="w-4 h-4 text-amber-500"></i> 快捷选择 Upwork 高频避坑实战剧本：
            </label>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button id="btn-scenario-s1" onclick="BattleMode.selectScenario('s1')" class="scenario-btn p-2.5 rounded-lg border text-left text-xs transition font-medium bg-slate-900 text-white border-slate-900 font-bold shadow-sm">
                📌 案例1：低时薪画长期大饼
              </button>
              <button id="btn-scenario-s2" onclick="BattleMode.selectScenario('s2')" class="scenario-btn p-2.5 rounded-lg border text-left text-xs transition font-medium bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200">
                📌 案例2：隐藏脏数据清洗
              </button>
              <button id="btn-scenario-s3" onclick="BattleMode.selectScenario('s3')" class="scenario-btn p-2.5 rounded-lg border text-left text-xs transition font-medium bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200">
                📌 案例3：强行要求免费加功能
              </button>
            </div>
          </div>

          <div>
            <div class="flex justify-between items-center mb-1.5">
              <label class="text-xs font-bold text-slate-800">全英文 JD / 客户消息评估输入框</label>
              <span class="text-[11px] text-slate-400">支持直接修改或输入自定义文本</span>
            </div>
            <textarea id="eval-input" rows="4" placeholder="在此粘贴全英文 JD 或客户加需求消息..." class="w-full text-xs sm:text-sm border border-slate-300 rounded-xl p-3 focus:outline-none focus:border-slate-900 focus:ring-1 focus:ring-slate-900 leading-relaxed font-mono bg-slate-50/50"></textarea>
          </div>

          <div class="flex gap-2">
            <button onclick="BattleMode.runEvaluate()" class="w-full bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 shadow-sm transition">
              <i data-lucide="shield-check" class="w-4 h-4 text-amber-400"></i> 启动商业参谋风险评估
            </button>
          </div>

          <div id="eval-result-area" class="pt-2"></div>
        </div>
      </div>

BATTLE_MODE_CODE += '''
  selectScenario(key) {
    this.activeScenarioKey = key;
    const scenario = AIService.scenarios[key];
    const inputEl = document.getElementById('eval-input');
    if (inputEl && scenario) {
      inputEl.value = scenario.jd;
    }

    ['s1', 's2', 's3'].forEach(k => {
      const btn = document.getElementById(`btn-scenario-${k}`);
      if (btn) {
        if (k === key) {
          btn.className = 'scenario-btn p-2.5 rounded-lg border text-left text-xs transition font-bold bg-slate-900 text-white border-slate-900 shadow-sm';
        } else {
          btn.className = 'scenario-btn p-2.5 rounded-lg border text-left text-xs transition font-medium bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200';
        }
      }
    });

    this.runEvaluate(key);
  },

  async runEvaluate(scenarioKeyOverride) {
    const inputEl = document.getElementById('eval-input');
    const input = inputEl ? inputEl.value.trim() : '';
    const key = scenarioKeyOverride || this.activeScenarioKey;
    const area = document.getElementById('eval-result-area');
    if (!area) return;

    area.innerHTML = `<div class="text-xs text-slate-500 animate-pulse py-4 text-center">🔍 正在深度解析潜台词与商业风险...</div>`;

    const res = await AIService.evaluateBusiness(null, input, key);
    this.lastEvaluationData = res;

    const subtext = res.subtext || '未发现异常潜台词';
    const costRisk = res.costRisk || '中等风险（建议明确技术边界）';
    const advice = res.advice || '建议按标准交付流程推进';
    const verdict = res.verdict || '建议有条件接单';
    const riskLevel = res.riskLevel || '风控提醒';

    area.innerHTML = `
      <div class="border border-amber-200/80 bg-amber-50/40 rounded-xl p-4 sm:p-5 space-y-3.5 transition">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/60 pb-3">
          <div class="flex items-center gap-2">
            <span class="text-base sm:text-lg">📊</span>
            <span class="font-bold text-slate-900 text-xs sm:text-sm">商业参谋评估报告</span>
          </div>
          <span class="text-xs bg-rose-100 text-rose-800 border border-rose-200 px-2.5 py-1 rounded-full font-bold">
            ${riskLevel}
          </span>
        </div>

        <div class="text-xs sm:text-sm text-slate-800 space-y-2.5 leading-relaxed">
          <div class="p-2.5 bg-white rounded-lg border border-slate-200/80">
            <strong class="text-slate-900 font-bold block mb-0.5">📌 结论预判：</strong>
            <span class="text-amber-900 font-semibold">${verdict}</span>
          </div>
          <div class="p-2.5 bg-white rounded-lg border border-slate-200/80">
            <strong class="text-slate-900 font-bold block mb-0.5">💡 潜台词与坑点：</strong>
            <span class="text-slate-700">${subtext}</span>
          </div>
          <div class="p-2.5 bg-white rounded-lg border border-slate-200/80">
            <strong class="text-slate-900 font-bold block mb-0.5">🌙 熬夜与成本风险：</strong>
            <span class="text-rose-700 font-medium">${costRisk}</span>
          </div>
          <div class="p-2.5 bg-white rounded-lg border border-slate-200/80">
            <strong class="text-slate-900 font-bold block mb-0.5">🎯 参谋建议：</strong>
            <span class="text-slate-800 font-medium">${advice}</span>
          </div>
        </div>

        <div class="pt-3 border-t border-amber-200/60">
          <div class="text-xs font-bold text-slate-900 mb-2.5 flex items-center gap-1.5">
            <i data-lucide="message-square-code" class="w-4 h-4 text-amber-600"></i>
            请选择你的决策，一键生成双渠道英文回复：
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button onclick="BattleMode.runGenerateReplies('accept')" class="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg shadow-sm transition text-center">
              [接受]
            </button>
            <button onclick="BattleMode.runGenerateReplies('reject')" class="text-xs bg-rose-600 hover:bg-rose-700 text-white font-bold py-2 px-3 rounded-lg shadow-sm transition text-center">
              [婉拒]
            </button>
            <button onclick="BattleMode.runGenerateReplies('depends')" class="text-xs bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 px-3 rounded-lg shadow-sm transition text-center">
              [Depends + 补充加钱/延期条件]
            </button>
          </div>
          <div id="replies-output-area" class="mt-3"></div>
        </div>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
  },
'''

    `;
  },
'''


  _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
};
'''

for path in ['js/ai-service.js', 'overseas-copilot-minitool/js/ai-service.js']:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(AI_SERVICE_CODE)
print("AI service code written!")
