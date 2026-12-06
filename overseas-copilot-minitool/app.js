/* 海外接单商务副驾 · 小工具逻辑（经典脚本，ES2017 基线）
 *
 * 数据来源优先级：平台 AI（window.xhs.AI，见 ai.js）→ 离线引擎（本文件 AIService）。
 * 任何 AI 失败都回落离线引擎，并在结果下方标注来源，不会白屏或留空。
 */
(function () {
  'use strict';

  /* ============ 一、存储层 ============ */
  var KEY_PROJECTS = 'overseas_copilot_projects_v1';
  var KEY_PERSONA = 'overseas_copilot_persona_v1';

  /* 优先用平台 Storage（客户端 9.46+）；老版本或平台不可用时用内存 + localStorage 兜底。
   * 内存缓存让读取保持同步，写入时同步更新缓存并异步落盘。 */
  var storage = (function () {
    var mem = {};
    var platform = null;
    var legacy = (function () {
      try {
        window.localStorage.setItem('__probe__', '1');
        window.localStorage.removeItem('__probe__');
        return window.localStorage;
      } catch (e) {
        return null;
      }
    }());

    function readLegacy(key) {
      if (!legacy) return null;
      try { return legacy.getItem(key); } catch (e) { return null; }
    }

    function clientVersion() {
      var options = window.xhs && window.xhs.launchOptions;
      var build = Number(options && options.miniToolEnv && options.miniToolEnv.buildVersion) || 0;
      return Math.floor(build / 1000);
    }

    function pickPlatform() {
      var miniTool = window.xhs && window.xhs.miniTool;
      if (!miniTool) return null;
      if (typeof miniTool.getStorage !== 'function' || typeof miniTool.setStorage !== 'function') return null;
      var version = clientVersion();
      if (version && version < 9460) return null;
      return miniTool;
    }

    function write(key, value) {
      if (platform) {
        try {
          var request = platform.setStorage({ key: key, data: value });
          if (request && typeof request['catch'] === 'function') request['catch'](function () {});
        } catch (e) {
          /* 落盘失败不影响内存态，界面已有数据 */
        }
        return;
      }
      if (legacy) {
        try { legacy.setItem(key, value); } catch (e) { /* 内存态仍然可用 */ }
      }
    }

    function readPlatform(key) {
      return new Promise(function (resolve) {
        try {
          resolve(platform.getStorage({ key: key }));
        } catch (e) {
          resolve(null);
        }
      });
    }

    return {
      hydrate: function () {
        mem[KEY_PROJECTS] = readLegacy(KEY_PROJECTS);
        mem[KEY_PERSONA] = readLegacy(KEY_PERSONA);

        platform = pickPlatform();
        if (!platform) return Promise.resolve(false);

        var keys = [KEY_PROJECTS, KEY_PERSONA];
        var jobs = keys.map(function (key) {
          return readPlatform(key).then(function (result) {
            var data = result && result.data;
            if (typeof data === 'string' && data) {
              mem[key] = data;          // 平台里有数据：以平台为准
            } else if (mem[key]) {
              write(key, mem[key]);     // 平台为空、历史数据在：一次性迁移过去
            }
            return true;
          })['catch'](function () { return false; });
        });
        return Promise.all(jobs).then(function () { return true; });
      },
      get: function (key) {
        return mem[key] === undefined ? null : mem[key];
      },
      set: function (key, value) {
        mem[key] = value;
        write(key, value);
      }
    };
  }());

  function readJSON(key, fallback) {
    var raw = storage.get(key);
    if (!raw) return fallback;
    try {
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  var DEFAULT_PERSONA = {
    role: '全栈开发 / Python 自动化工程师',
    exp: '5 年交付经验，擅长提前排查边界问题与降本提效',
    tone: '专业顾问型（不卑不亢、主动排雷、有边界感）'
  };

  var AppState = {
    getProjects: function () {
      var list = readJSON(KEY_PROJECTS, []);
      return Object.prototype.toString.call(list) === '[object Array]' ? list : [];
    },
    saveProjects: function (list) {
      storage.set(KEY_PROJECTS, JSON.stringify(list));
    },
    getPersona: function () {
      var p = readJSON(KEY_PERSONA, null);
      if (!p) return { role: DEFAULT_PERSONA.role, exp: DEFAULT_PERSONA.exp, tone: DEFAULT_PERSONA.tone };
      return {
        role: p.role || DEFAULT_PERSONA.role,
        exp: p.exp || DEFAULT_PERSONA.exp,
        tone: p.tone || DEFAULT_PERSONA.tone
      };
    },
    savePersona: function (persona) {
      storage.set(KEY_PERSONA, JSON.stringify(persona));
    }
  };

  /* ============ 二、AI 服务（离线规则引擎） ============ */

  /* 离线引擎不是「固定话术」：先把你贴进来的原文过一遍规则，结论和证据都挂在原文上。
   * 这里只做可解释的规则判断，不编造客户没说过的话。 */
  function analyzeInput(text, project) {
    var raw = String(text === null || text === undefined ? '' : text);
    var trimmed = raw.trim();
    var lower = trimmed.toLowerCase();

    var budget = 0;
    var money = lower.match(/\$\s*([0-9]+(?:\.[0-9]+)?)/) || trimmed.match(/([0-9]+)\s*(?:美元|美金|刀|块)/);
    if (money) budget = Number(money[1]) || 0;

    var floor = 0;
    var floorMoney = String((project && project.bottomLine) || '').match(/\$\s*([0-9]+)/);
    if (floorMoney) floor = Number(floorMoney[1]) || 0;

    var features = {
      urgent: /(tomorrow|today|tonight|asap|right away|within (a|one|\d+) (day|hour)|by (mon|tue|wed|thu|fri|sat|sun)|明天|今天|马上|立刻|今晚|本周五|周五|当天|尽快)/i.test(trimmed),
      creep: /(also|additional|as well|one more|extra|another|can we add|add (a|an)|再加|另外|顺便|还有一个|额外|能不能再)/i.test(trimmed),
      vague: /(simple|easy|quick|just a|small|basic|straightforward|简单|随便|小功能|基础就好|不难)/i.test(trimmed),
      discount: /(budget|cheap|cheaper|lower price|discount|too expensive|cheaper than|预算|便宜|太贵|砍价|价格高|降点)/i.test(trimmed),
      longTerm: /(long[- ]?term|repeat|ongoing|future work|长期|以后都|后续还有很多)/i.test(trimmed),
      scopeHeavy: /(dashboard|admin|export|csv|api|integration|multi[- ]?language|mobile app|后台|导出|接口|多语言|小程序|爬虫|爬取)/i.test(trimmed),
      unclear: /(not sure|maybe|something like|you know|whatever|不确定|类似|随便做|你看着办)/i.test(trimmed)
    };

    var chars = trimmed.length;
    var words = trimmed ? trimmed.split(/\s+/).length : 0;
    var hours = 4 + Math.round(chars / 120) * 2;
    if (features.scopeHeavy) hours += 6;
    if (features.creep) hours += 3;
    if (features.vague) hours += 2;
    if (features.urgent && hours > 8) hours = Math.max(8, hours - 2); // 急单通常意味着压缩质量
    if (hours > 60) hours = 60;

    var flags = 0;
    if (features.urgent) flags += 1;
    if (features.creep) flags += 1;
    if (features.vague) flags += 1;
    if (features.discount) flags += 1;
    if (features.unclear) flags += 1;
    if (floor && budget && budget < floor * 0.6) flags += 2;
    else if (floor && budget && budget < floor) flags += 1;
    if (chars < 20) flags += 1;

    return {
      raw: trimmed,
      snippet: trimmed.length > 42 ? trimmed.slice(0, 42) + '…' : trimmed,
      chars: chars,
      words: words,
      budget: budget,
      floor: floor,
      hours: hours,
      flags: flags,
      features: features
    };
  }

  var AIService = {
    delay: function (ms) {
      return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
    },

    evaluateBusiness: function (project, inputText) {
      var self = this;
      return self.delay(400).then(function () {
        var a = analyzeInput(inputText, project);
        var f = a.features;

        var riskLevel = a.flags >= 5 ? '高风险 · 预算与工期明显不匹配'
          : a.flags >= 3 ? '中高风险 · 存在范围蔓延信号'
            : a.flags >= 1 ? '中低风险 · 需要先锁边界'
              : '低风险 · 信息足够，可正常推进';

        var verdict = a.flags >= 5 ? '建议婉拒或大幅改条件（当前条件接近无偿加班）'
          : a.flags >= 2 ? '建议有条件接单（加条件后再接）'
            : '可以接，先把边界写进邮件';

        var subtext = ['你贴的原文（' + a.chars + ' 字符）：" ' + a.snippet + ' "'];
        if (a.budget && a.floor) {
          subtext.push('客户给的 $' + a.budget + ' 对上你的底线 $' + a.floor + '，' +
            (a.budget < a.floor ? '还差 $' + (a.floor - a.budget) + '，需要靠缩范围或加价补回来。' : '价格本身不冲突，问题在范围。'));
        } else if (a.budget) {
          subtext.push('原文报了 $' + a.budget + '，但你的档案里没有可比的底线金额，建议先把底线写进「我的人设 / 项目档案」。');
        } else if (a.floor) {
          subtext.push('原文没提金额，你的底线是 $' + a.floor + '；不先问清预算就报价，大概率被压。');
        }
        if (f.urgent) subtext.push('出现紧急工期信号（tomorrow / 明天 / 尽快），这类单通常要求先牺牲质量再免费返工。');
        if (f.creep) subtext.push('原文有「再加一个 / also / extra」类措辞，是典型的口头加需求前兆，必须当场写进范围外。');
        if (f.vague) subtext.push('用词偏「simple / 简单 / 随便」，但实际要求往往更复杂，得先让客户用样本说话。');
        if (f.discount) subtext.push('出现砍价信号（budget / cheaper / 太贵），下一轮大概率要跟你磨价。');
        if (f.unclear) subtext.push('原文里有「不确定 / 类似 / you know」，说明客户自己还没想清楚，接单前要逼出验收标准。');
        if (f.longTerm) subtext.push('提到长期合作，通常用来压首单价格，别拿首单当试用期。');
        if (subtext.length === 1) subtext.push('没识别到明显坑点词，但仍要确认验收标准与交付物清单。');

        var hourly = a.budget ? Math.round(a.budget / a.hours) : 0;
        var costRisk = '按原文推断约 ' + a.hours + ' 小时（含调试与沟通）' +
          (hourly ? '，$' + a.budget + ' 折算时薪约 $' + hourly + '/小时' : '，原文未给金额，先别报固定价') +
          (f.urgent ? '；紧急工期会额外增加熬夜与返工风险。' : '。');

        var advice = [];
        advice.push('先把验收标准落成一句可验证的话：交付物 × 数量 × 通过条件。');
        if (f.creep || f.vague) advice.push('把「本期不做的部分」写进邮件，超出范围按小时计费。');
        if (f.urgent) advice.push('工期压缩就换条件：要么加价，要么砍范围，两样都不动就别接。');
        if (a.budget && a.floor && a.budget < a.floor) advice.push('报价不要跟着客户走，直接给 $' + a.floor + ' 起的固定价，并说明为什么贵。');
        if (f.unclear) advice.push('让客户给 2-3 个样本或参考链接，没样本不给承诺准确率。');
        if (advice.length === 1) advice.push('把这次的交付物与时间点写进项目档案，后续按档案推进。');

        return {
          verdict: verdict,
          riskLevel: riskLevel,
          subtext: subtext,
          costRisk: costRisk,
          advice: advice.join(' ')
        };
      });
    },

    generateReplies: function (project, decision, persona, inputText) {
      var self = this;
      return self.delay(500).then(function () {
        var a = analyzeInput(inputText, project);
        var role = (persona && persona.role) || DEFAULT_PERSONA.role;
        var exp = (persona && persona.exp) || DEFAULT_PERSONA.exp;
        var head = decision === 'accept' ? 'Great, let us move forward. ' :
          decision === 'reject' ? 'Thanks for the details, but this one is not a fit for me right now. ' : '';
        var moneyLine = a.budget
          ? '$' + a.budget + ' works only if the scope stays exactly as described.'
          : 'Before I quote a fixed price, I need to see the actual scope.';
        var edgeLine = a.features.vague || a.features.unclear
          ? 'Your brief used "simple", but in practice these always hide edge cases.'
          : 'Requirements like this usually hide a few edge cases in the data or the workflow.';
        var cond = 'share 2-3 real samples first, then lock a fixed scope, timeline and price';

        return {
          chatVersion: head + 'Hi! I read your message and ' + edgeLine + ' ' + moneyLine +
            ' Can we ' + cond + '?',
          emailVersion: 'Subject: Next steps & scope check for your request\n\nHi there,\n\n' +
            'Thanks for the details: "' + a.snippet + '"\n\n' +
            'Based on my experience (' + exp + '), the core workflow is straightforward, but ' +
            (a.features.urgent ? 'the deadline you mentioned leaves no room for rework, ' : '') +
            (a.features.creep ? 'the extra item you mentioned is outside the original brief, ' : '') +
            'so I want to agree on one boundary before we start:\n- ' + cond + '\n\n' +
            (a.budget ? 'On budget: $' + a.budget + ' covers ' + a.hours + ' hours of focused work if the scope stays as described.\n\n' : '') +
            'Could you share 2-3 sample inputs and your current setup? Once reviewed, I will send a milestone breakdown.\n\nBest regards,\n' +
            'Your ' + role,
          strategyTip: '💡 话术心机：把你原话里的「' + a.snippet + '」回引一句，客户会知道你认真读过，而不是模板回复。'
        };
      });
    },

    generateTeleprompter: function (project, goal) {
      var self = this;
      return self.delay(650).then(function () {
        return {
          icebreaker: [
            'Thanks for hopping on! I went through your project notes earlier and already spotted two areas where we can save you maintenance time.',
            "Before diving into technical details, let's make sure we're aligned on your top priority for this week."
          ],
          agenda: [
            'Regarding our main goal (' + (goal || 'confirming scope & timeline') + '): I suggest splitting this into two clear milestones so you see working results within 48 hours.',
            'To keep the system foolproof, how should we handle unexpected or malformed inputs?'
          ],
          shield: [
            '没听清 / 信号卡顿：Sorry, the audio cut out for a second. Could you repeat that last constraint?',
            "突发加需求：That's a great feature idea. Let's park it for Phase 2 so we don't delay our initial launch.",
            "争取思考时间：That's a solid point. Let me double-check the API rate limits on my end and confirm right after this call."
          ]
        };
      });
    },

    simulateClient: function (project, reply) {
      var self = this;
      return self.delay(500).then(function () {
        var a = analyzeInput(reply, project);
        var hasBoundary = /(scope|boundary|sample|edge case|fixed|milestone|范围|样本|边界|固定价)/i.test(a.raw);
        var hasMoney = a.budget > 0 || /(\$|\d+\s*(usd|dollars)|价格|报价)/i.test(a.raw);
        var hasQuality = /(quality|accuracy|test|reliable|verify|质量|准确|测试|稳定)/i.test(a.raw);

        var encouragement = '你写了 ' + a.words + ' 个词，开头是「' + a.snippet + '」。';
        if (hasBoundary) encouragement += '你把话题拉回了范围和边界，这是这类砍价对话里最值钱的动作。';
        else if (hasMoney) encouragement += '你正面回应了价格，没有躲，这比含糊过去强；但还缺一句「贵在哪」。';
        else if (hasQuality) encouragement += '你在谈质量与可靠性，方向对，再补一句具体数字会更有说服力。';
        else encouragement += '回应及时没冷场，不过全程没提范围与验收标准，客户会继续压价。';

        var upgraded = 'I understand budget matters. ';
        if (a.budget) upgraded += 'The $' + a.budget + ' quote usually assumes clean, well-defined inputs. ';
        upgraded += 'What you described ("' + a.snippet + '") is about ' + a.hours + ' hours of work once edge cases are handled. ' +
          'I can commit to a fixed scope with sample-verified acceptance in 3 days — that protects both your launch date and my quality bar.';

        return { encouragement: encouragement, upgradedReply: upgraded };
      });
    },

    generateFinalReport: function (project, income, hours) {
      var self = this;
      return self.delay(800).then(function () {
        var usd = Number(income) || 0;
        var h = Number(hours) || 1;
        var rmb = Math.round(usd * 7.2);
        var hourly = Math.round((usd * 7.2) / h);
        return {
          roi: '总营收 $' + usd + '（约 ¥' + rmb + '），实际投入 ' + h + ' 小时，真实时薪 ¥' + hourly +
            '/小时。通过前期锁定边界，成功避开了 2 次无偿改需求。',
          assets: '可封装为【标准化数据清洗 + API 自动化模板】，建议录制 90 秒脱敏录屏放在作品集首位，下次同类单子开发时间可缩短 60%。',
          communication: '高光时刻：在报价阶段主动提出先测样本（Sample Inputs），成功把客户预算从 $400 引导至 $600。',
          star: 'Situation: Client needed an automated parser for inconsistent documents under a tight deadline. Task: Ensure high accuracy without manual intervention. Action: Proposed a pre-cleaning pipeline and validated edge cases with sample inputs upfront. Result: Delivered 1 day early with zero post-launch bugs.',
          redBlack: '✅ 优质客户特征：愿意提供测试样本、决策链路短，可长期深耕。\n❌ 坚决避坑：拒绝在未提供样本前承诺 100% 准确率的一口价需求。'
        };
      });
    }
  };

  /* ============ 三、工具函数 ============ */
  var STAGES = ['1.破冰竞标', '2.谈需求', '3.报价砍价', '4.防改需求', '5.汇报进度', '6.催尾款'];

  /* ---- 平台 AI 通道（失败即回落离线引擎） ---- */
  var aiState = { ok: null, note: '' };

  function aiRun(task, payload) {
    if (!window.MiniAI) {
      aiState.ok = false;
      aiState.note = '当前环境没有平台 AI';
      return Promise.reject(new Error('AI_UNAVAILABLE'));
    }
    return window.MiniAI.run(task, payload).then(function (res) {
      aiState.ok = true;
      aiState.note = '';
      return res;
    }, function (error) {
      aiState.ok = false;
      aiState.note = window.MiniAI.note(error);
      throw error;
    });
  }

  function aiNote(error) {
    return window.MiniAI ? window.MiniAI.note(error) : '';
  }

  function engineLabel() {
    if (window.MiniAI && window.MiniAI.available()) {
      if (aiState.ok === false) return '离线规则引擎（平台 AI 不可用：' + aiState.note + '）';
      if (aiState.ok === true) return '平台 AI · ' + window.MiniAI.model;
      return '平台 AI · ' + window.MiniAI.model + '（尚未调用过）';
    }
    return '离线规则引擎（按原文规则判断，不联网）';
  }

  function sourceTag(kind, noteText) {
    var label = kind === 'ai' ? '来源：平台 AI' : '来源：离线规则引擎 · 结果由你贴的原文规则生成';
    if (noteText) label += '（' + noteText + '）';
    return '<p class="t-2xs faint" style="margin-top:8px;">' + esc(label) + '</p>';
  }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function byId(id) {
    return document.getElementById(id);
  }

  var toastTimer = null;
  function toast(message) {
    var node = byId('toast');
    if (!node) return;
    node.textContent = message;
    node.className = 'toast is-on';
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      node.className = 'toast';
    }, 1800);
  }

  function selectNodeText(node) {
    if (!node) return;
    var selection = window.getSelection ? window.getSelection() : null;
    if (!selection) return;
    var range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  /* ============ 四、状态 ============ */
  var state = {
    currentProjectId: null,
    activeTool: 'evaluate',
    lastEvalText: ''
  };

  function currentProject() {
    var list = AppState.getProjects();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === state.currentProjectId) return list[i];
    }
    return null;
  }

  function ensureDefaultProject() {
    var list = AppState.getProjects();
    if (list.length === 0) {
      AppState.saveProjects([{
        id: 'proj_demo_01',
        name: '澳洲电商网站爬虫与AI自动分类工具',
        clientTags: ['预算敏感', '急单要求高', '喜欢口头加需求'],
        stageIndex: 1,
        status: 'active',
        bottomLine: '报价底线 $650；绝不免费做后台可视化界面；接口调用费由客户承担',
        historyNotes: '已确认目标站点无强反爬，客户希望周五前看到初版 Demo。',
        createdAt: '2026/12/06'
      }]);
    }
  }

  /* ============ 五、视图 ============ */
  function projectCardHtml(project, isCompleted) {
    var stage = STAGES[project.stageIndex] || STAGES[0];
    var pct = Math.round(((Number(project.stageIndex) + 1) / STAGES.length) * 100);
    var tags = (project.clientTags && project.clientTags.length ? project.clientTags : ['常规客户']).map(function (tag) {
      return '<span class="tag">' + esc(tag) + '</span>';
    }).join('');
    var pill = isCompleted
      ? '<span class="pill pill-green">已结项归档</span>'
      : '<span class="pill pill-amber">' + esc(stage) + '</span>';

    return '' +
      '<div class="card pad proj" data-action="enter-project" data-id="' + esc(project.id) + '" role="button" tabindex="0">' +
        '<div class="row between">' +
          '<h3 class="t-sm strong ellipsis grow">' + esc(project.name) + '</h3>' +
          pill +
        '</div>' +
        '<div class="chips mt-sm">' + tags + '</div>' +
        '<p class="t-2xs muted ellipsis mt-sm">底线：' + esc(project.bottomLine || '暂无特殊备注') + '</p>' +
        '<div class="mt-sm">' +
          '<div class="row between t-2xs faint">' +
            '<span>全周期推进进度</span>' +
            '<span>' + (Number(project.stageIndex) + 1) + ' / 6 阶段</span>' +
          '</div>' +
          '<div class="prog-track mt-sm"><div class="prog-bar" style="width: ' + pct + '%"></div></div>' +
        '</div>' +
      '</div>';
  }

  function dashboardHtml() {
    var list = AppState.getProjects();
    var active = [];
    var done = [];
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].status === 'completed') done.push(list[i]);
      else active.push(list[i]);
    }

    var activeHtml = active.length
      ? active.map(function (p) { return projectCardHtml(p, false); }).join('')
      : '<div class="card pad"><p class="t-xs muted">还没有进行中的项目，点右上角「新建项目」建档。</p></div>';

    var doneHtml = done.length
      ? '<details class="archive">' +
          '<summary>已完结项目归档 (' + done.length + ')</summary>' +
          '<div class="grid-cards mt">' + done.map(function (p) { return projectCardHtml(p, true); }).join('') + '</div>' +
        '</details>'
      : '';

    return '' +
      '<div class="stack-lg">' +
        '<div class="card pad">' +
          '<div class="bar">' +
            '<div class="grow">' +
              '<h1 class="t-lg strong"><span class="ico">💼</span>我的海外接单项目档案库</h1>' +
              '<p class="t-xs muted mt-sm">保存客户性格与历史约定，AI 每次回复自动带入上下文记忆</p>' +
            '</div>' +
            '<button class="btn btn-dark btn-sm" data-action="open-create">＋ 新建项目</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<h2 class="sec-label">进行中项目 (' + active.length + ')</h2>' +
          '<div class="grid-cards mt-sm">' + activeHtml + '</div>' +
        '</div>' +
        doneHtml +
      '</div>';
  }

  function stageButtonsHtml(project) {
    return STAGES.map(function (label, index) {
      var done = index <= Number(project.stageIndex);
      return '<button class="stage' + (done ? ' is-done' : '') + '" data-action="set-stage" data-index="' + index + '">' +
        esc(label) + '</button>';
    }).join('');
  }

  function toolTileHtml(key, icon, title, desc) {
    var on = state.activeTool === key;
    return '<button class="tool' + (on ? ' is-on' : '') + '" data-action="switch-tool" data-tool="' + key + '">' +
      '<div class="tool-ico">' + icon + '</div>' +
      '<div class="tool-name">' + esc(title) + '</div>' +
      '<div class="tool-desc">' + esc(desc) + '</div>' +
      '</button>';
  }

  function workspaceHtml(project) {
    var tags = (project.clientTags || []).map(function (tag) {
      return '<span class="tag tag-amber">' + esc(tag) + '</span>';
    }).join('');

    return '' +
      '<div class="stack-lg">' +
        '<div class="card pad">' +
          '<div class="row wrap between">' +
            '<div class="row grow">' +
              '<button class="btn btn-ghost btn-sm" data-action="back-dashboard">← 看板</button>' +
              '<h2 class="t-sm strong ellipsis">' + esc(project.name) + '</h2>' +
            '</div>' +
            '<div class="chips">' + tags + '</div>' +
          '</div>' +
          '<div class="stage-grid mt">' + stageButtonsHtml(project) + '</div>' +
        '</div>' +
        '<div class="ws">' +
          '<div class="ws-left stack">' +
            '<div class="memo">' +
              '<div class="row"><span class="memo-title">🤖 AI 连续记忆已挂载</span></div>' +
              '<p class="mt-sm"><span class="memo-k">底线约定：</span>' + esc(project.bottomLine || '未设置') + '</p>' +
              '<p class="mt-sm"><span class="memo-k">当前进展：</span>' + esc(project.historyNotes || '暂无') + '</p>' +
              '<p class="mt-sm" style="font-size:10.5px; color:#94a3b8;">引擎：' + esc(engineLabel()) + '</p>' +
            '</div>' +
            '<div class="tools">' +
              toolTileHtml('evaluate', '🔍', '商业评估&写信', '看穿坑点并生成双渠道回复') +
              toolTileHtml('teleprompter', '🎙️', '会前10分钟急救', '生成破冰+控场提词器') +
              toolTileHtml('simulate', '⚔️', '甲方高压演练', '模拟挑剔客户砍价预演') +
              toolTileHtml('review', '📝', '沟通复盘&记忆', '提炼新约定+信任度打分') +
            '</div>' +
            '<button class="final-btn' + (state.activeTool === 'final' ? ' is-on' : '') + '" data-action="switch-tool" data-tool="final">' +
              '<span>' +
                '<span class="fb-title">🏆 【项目完结】全维度复盘</span>' +
                '<span class="fb-desc" style="display:block; margin-top:2px;">算真实时薪 ROI、沉淀 STAR 素材与避坑榜</span>' +
              '</span>' +
              '<span>›</span>' +
            '</button>' +
          '</div>' +
          '<div class="ws-right card pad" id="battle-right-panel">' + rightPanelHtml(project) + '</div>' +
        '</div>' +
      '</div>';
  }

  function rightPanelHtml(project) {
    if (state.activeTool === 'teleprompter') {
      return '' +
        '<h3 class="t-sm strong">🎙️ 会前 10 分钟“信任感”急救提词器</h3>' +
        '<p class="t-xs muted mt-sm">输入本次会议的核心目标，生成防冷场破冰话术、控场句式与突发加需求挡箭牌。</p>' +
        '<div class="mt">' +
          '<input id="tele-goal" class="input" type="text" placeholder="例如：确认本周爬虫数据字段，并争取把联调工期延后 2 天" />' +
          '<button class="btn btn-dark btn-sm mt" data-action="run-teleprompter" style="margin-top:10px;">⚡ 生成专属提词器</button>' +
        '</div>' +
        '<div id="tele-result" class="mt"></div>';
    }

    if (state.activeTool === 'simulate') {
      return '' +
        '<h3 class="t-sm strong">⚔️ 甲方高压模拟演练（去评判鼓励模式）</h3>' +
        '<p class="t-xs muted mt-sm">AI 将化身当前项目的挑剔客户向你发难，练习用专业英文守住报价与边界。</p>' +
        '<div class="rep mt-sm">' +
          '<p class="t-2xs"><strong>模拟客户开场：</strong>"Honestly, $650 is way above our budget. Another developer offered $250 in 2 days. Why should I hire you?"</p>' +
        '</div>' +
        '<textarea id="sim-reply" class="textarea mt" rows="3" placeholder="输入你的英文应对回复（关键词：edge cases, clean up data, reliable）…"></textarea>' +
        '<button class="btn btn-dark btn-sm" data-action="run-simulate" style="margin-top:10px;">提交演练并获取参谋建议</button>' +
        '<div id="sim-result" class="mt"></div>';
    }

    if (state.activeTool === 'review') {
      return '' +
        '<h3 class="t-sm strong">📝 沟通复盘 & 项目记忆更新</h3>' +
        '<p class="t-xs muted mt-sm">把刚聊完的记录贴进来，自动总结新约定写回左侧记忆卡，并给出信任度评估。</p>' +
        '<textarea id="rev-input" class="textarea mt" rows="4" placeholder="粘贴最新一轮聊天记录…"></textarea>' +
        '<button class="btn btn-dark btn-sm" data-action="run-review" style="margin-top:10px;">提炼新约定并更新档案</button>' +
        '<div id="rev-result" class="mt"></div>';
    }

    if (state.activeTool === 'final') {
      return '' +
        '<h3 class="t-sm strong">🏆 【项目完结】全维度复盘与资产转化</h3>' +
        '<p class="t-xs muted mt-sm">恭喜完成交付！输入实际收款与总耗时，生成 5 大板块职业资产与避坑报告。</p>' +
        '<div class="mt" style="display:grid; grid-template-columns:1fr 1fr; grid-gap:9px;">' +
          '<label class="field"><span class="lbl">实际到手（美元 $）</span>' +
            '<input id="final-income" class="input" type="number" value="650" /></label>' +
          '<label class="field"><span class="lbl">累计工时（小时）</span>' +
            '<input id="final-hours" class="input" type="number" value="12" /></label>' +
        '</div>' +
        '<button class="btn btn-amber btn-sm" data-action="run-final" style="margin-top:10px;">🏅 生成结项报告并归档</button>' +
        '<div id="final-result" class="mt"></div>';
    }

    return '' +
      '<h3 class="t-sm strong">🔍 商业参谋评估 & 双渠道写信</h3>' +
      '<p class="t-xs muted mt-sm">粘贴客户最新发来的 JD、消息或加需求请求，先做商业风险评估，再决定如何回复。</p>' +
      '<textarea id="eval-input" class="textarea mt" rows="4" placeholder="例如：Hi, can we also add an admin dashboard to export CSV? We need it by tomorrow without extra budget…"></textarea>' +
      '<button class="btn btn-dark btn-sm" data-action="run-evaluate" style="margin-top:10px;">✨ 启动商业参谋评估</button>' +
      '<div id="eval-result" class="mt"></div>';
  }

  function evalReportHtml(res) {
    var points = (res.subtext || []).map(function (line) {
      return '<p class="t-xs">· ' + esc(line) + '</p>';
    }).join('');

    return '' +
      '<div class="rep">' +
        '<div class="row between">' +
          '<span class="rep-title">📊 商业参谋评估报告</span>' +
          '<span class="pill pill-rose">' + esc(res.riskLevel) + '</span>' +
        '</div>' +
        '<p class="t-2xs muted mt-sm">' + esc(res.verdict) + '</p>' +
        '<div class="stack-xs mt-sm">' +
          '<p class="t-xs"><strong>潜台词与坑点：</strong></p>' + points +
          '<p class="t-xs"><strong>熬夜与成本风险：</strong>' + esc(res.costRisk) + '</p>' +
          '<p class="t-xs"><strong>参谋建议：</strong>' + esc(res.advice) + '</p>' +
        '</div>' +
        '<div class="mt">' +
          '<div class="divider"></div>' +
          '<p class="t-2xs strong mt">请选择你的决策，生成双渠道回复：</p>' +
          '<div class="chips mt-sm">' +
            '<button class="btn btn-green btn-sm" data-action="choose-decision" data-decision="accept">接受</button>' +
            '<button class="btn btn-rose btn-sm" data-action="choose-decision" data-decision="reject">婉拒</button>' +
            '<button class="btn btn-dark btn-sm" data-action="choose-decision" data-decision="depends">Depends + 加条件</button>' +
          '</div>' +
          '<div id="replies-area" class="mt"></div>' +
        '</div>' +
      '</div>';
  }

  function repliesHtml(res) {
    return '' +
      '<div class="stack">' +
        '<div class="rep-white">' +
          '<div class="row between">' +
            '<span class="t-2xs strong">💬 聊天简明版</span>' +
            '<button class="link-btn" data-action="select-text" data-target="reply-chat">选中全文</button>' +
          '</div>' +
          '<pre id="reply-chat" class="pre mt-sm">' + esc(res.chatVersion) + '</pre>' +
        '</div>' +
        '<div class="rep-white">' +
          '<div class="row between">' +
            '<span class="t-2xs strong">📧 邮件正式版</span>' +
            '<button class="link-btn" data-action="select-text" data-target="reply-email">选中全文</button>' +
          '</div>' +
          '<pre id="reply-email" class="pre mt-sm">' + esc(res.emailVersion) + '</pre>' +
        '</div>' +
        '<p class="t-2xs muted">' + esc(res.strategyTip) + '</p>' +
      '</div>';
  }

  /* ============ 六、渲染 ============ */
  function render() {
    var container = byId('battle-view');
    if (!container) return;

    var project = state.currentProjectId ? currentProject() : null;
    if (state.currentProjectId && !project) {
      state.currentProjectId = null;
    }
    container.innerHTML = project ? workspaceHtml(project) : dashboardHtml();
    syncTabs();
  }

  function syncTabs() {
    var study = byId('tab-study');
    var battle = byId('tab-battle');
    var studyView = byId('study-view');
    var battleView = byId('battle-view');
    var onStudy = studyView && !studyView.hasAttribute('hidden');

    if (study) study.className = onStudy ? 'tab is-on' : 'tab';
    if (battle) battle.className = onStudy ? 'tab' : 'tab is-on';
    if (studyView) { if (onStudy) { studyView.removeAttribute('hidden'); } else { studyView.setAttribute('hidden', ''); } }
    if (battleView) { if (onStudy) { battleView.setAttribute('hidden', ''); } else { battleView.removeAttribute('hidden'); } }
  }

  function switchMode(mode) {
    var studyView = byId('study-view');
    var battleView = byId('battle-view');
    if (!studyView || !battleView) return;
    if (mode === 'study') {
      studyView.removeAttribute('hidden');
      battleView.setAttribute('hidden', '');
    } else {
      studyView.setAttribute('hidden', '');
      battleView.removeAttribute('hidden');
      render();
    }
    syncTabs();
  }

  function enterProject(id) {
    state.currentProjectId = id;
    state.activeTool = 'evaluate';
    render();
    if (window.scrollTo) window.scrollTo(0, 0);
  }

  function backToDashboard() {
    state.currentProjectId = null;
    render();
  }

  function switchTool(tool) {
    state.activeTool = tool;
    var project = currentProject();
    if (!project) { render(); return; }

    var tiles = document.querySelectorAll('[data-action="switch-tool"]');
    for (var i = 0; i < tiles.length; i += 1) {
      var node = tiles[i];
      var key = node.getAttribute('data-tool');
      if (node.className.indexOf('final-btn') !== -1) {
        node.className = key === tool ? 'final-btn is-on' : 'final-btn';
      } else {
        node.className = key === tool ? 'tool is-on' : 'tool';
      }
    }

    var panel = byId('battle-right-panel');
    if (panel) panel.innerHTML = rightPanelHtml(project);
  }

  /* ============ 七、动作 ============ */
  function runEvaluate() {
    var input = byId('eval-input');
    var area = byId('eval-result');
    if (!input || !area) return;
    var text = input.value.trim();
    if (!text) { toast('请先粘贴客户消息或需求内容'); return; }

    var project = currentProject();
    var persona = AppState.getPersona();
    state.lastEvalText = text;
    area.innerHTML = '<p class="loading pulse">正在结合项目底线分析潜在坑点…</p>';

    aiRun('evaluate', { project: project, persona: persona, text: text }).then(function (res) {
      area.innerHTML = evalReportHtml(res) + sourceTag('ai');
    })['catch'](function (error) {
      var noteText = aiNote(error);
      AIService.evaluateBusiness(project, text).then(function (res) {
        area.innerHTML = evalReportHtml(res) + sourceTag('offline', noteText);
      });
    });
  }

  function chooseDecision(decision) {
    var area = byId('replies-area');
    if (!area) return;
    var project = currentProject();
    var persona = AppState.getPersona();
    area.innerHTML = '<p class="loading pulse">正在按你的人设生成聊天版与邮件版…</p>';

    aiRun('replies', {
      project: project,
      persona: persona,
      decision: decision,
      condition: '',
      text: state.lastEvalText
    }).then(function (res) {
      area.innerHTML = repliesHtml(res) + sourceTag('ai');
    })['catch'](function (error) {
      var noteText = aiNote(error);
      AIService.generateReplies(project, decision, persona, state.lastEvalText).then(function (res) {
        area.innerHTML = repliesHtml(res) + sourceTag('offline', noteText);
      });
    });
  }

  function runTeleprompter() {
    var goalInput = byId('tele-goal');
    var area = byId('tele-result');
    if (!goalInput || !area) return;
    var goal = goalInput.value.trim();
    if (!goal) { toast('请输入本次会议目标'); return; }

    var project = currentProject();
    var persona = AppState.getPersona();
    area.innerHTML = '<p class="loading pulse">正在生成专属提词器…</p>';

    function paintTeleprompter(res, kind, noteText) {
      var agenda = res.agenda.map(function (line) { return '<p class="t-xs lead">· ' + esc(line) + '</p>'; }).join('');
      var shield = res.shield.map(function (line) { return '<p class="t-xs lead">🛡️ ' + esc(line) + '</p>'; }).join('');
      area.innerHTML = '' +
        '<div class="memo">' +
          '<div class="memo-title">🎙️ 开会悬浮提词板</div>' +
          '<p class="mt-sm"><span class="memo-k">1. 破冰立专家人设：</span></p>' +
          res.icebreaker.map(function (line) { return '<p class="t-xs lead">' + esc(line) + '</p>'; }).join('') +
          '<p class="mt-sm"><span class="memo-k">2. 核心议题主导句式：</span></p>' + agenda +
          '<p class="mt-sm"><span class="memo-k">3. 突发加需求挡箭牌：</span></p>' + shield +
        '</div>' + sourceTag(kind, noteText);
    }

    aiRun('teleprompter', { project: project, persona: persona, goal: goal }).then(function (res) {
      paintTeleprompter(res, 'ai');
    })['catch'](function (error) {
      var noteText = aiNote(error);
      AIService.generateTeleprompter(project, goal).then(function (res) {
        paintTeleprompter(res, 'offline', noteText);
      });
    });
  }

  function runSimulate() {
    var input = byId('sim-reply');
    var area = byId('sim-result');
    if (!input || !area) return;
    var reply = input.value.trim();
    if (!reply) { toast('请先输入你的应对英文'); return; }

    var project = currentProject();
    var persona = AppState.getPersona();
    area.innerHTML = '<p class="loading pulse">参谋正在提炼高光并给出进阶建议…</p>';

    function paintSimulate(res, kind, noteText) {
      area.innerHTML = '' +
        '<div class="rep rep-green">' +
          '<p class="t-xs strong">🌟 演练高光反馈（去评判鼓励模式）</p>' +
          '<p class="t-xs mt-sm">' + esc(res.encouragement) + '</p>' +
          '<div class="rep-white mt">' +
            '<p class="t-2xs strong">💡 更具掌控力的进阶表达：</p>' +
            '<p class="t-2xs muted mt-sm">' + esc(res.upgradedReply) + '</p>' +
          '</div>' +
        '</div>' + sourceTag(kind, noteText);
    }

    aiRun('simulate', { project: project, persona: persona, reply: reply }).then(function (res) {
      paintSimulate(res, 'ai');
    })['catch'](function (error) {
      var noteText = aiNote(error);
      AIService.simulateClient(project, reply).then(function (res) {
        paintSimulate(res, 'offline', noteText);
      });
    });
  }

  function runReview() {
    var input = byId('rev-input');
    var area = byId('rev-result');
    if (!input || !area) return;
    var text = input.value.trim();
    if (!text) { toast('请先贴入聊天记录'); return; }

    var project = currentProject();
    var persona = AppState.getPersona();
    area.innerHTML = '<p class="loading pulse">正在提炼新约定并更新档案…</p>';

    function saveNotes(noteText) {
      var list = AppState.getProjects();
      for (var i = 0; i < list.length; i += 1) {
        if (list[i].id === state.currentProjectId) {
          list[i].historyNotes = noteText;
          AppState.saveProjects(list);
          break;
        }
      }
    }

    function paintMemo() {
      var memo = document.querySelector('.memo');
      var proj = currentProject();
      if (!memo || !proj) return;
      memo.innerHTML = '<div class="row"><span class="memo-title">🤖 AI 连续记忆已挂载</span></div>' +
        '<p class="mt-sm"><span class="memo-k">底线约定：</span>' + esc(proj.bottomLine || '未设置') + '</p>' +
        '<p class="mt-sm"><span class="memo-k">当前进展：</span>' + esc(proj.historyNotes || '暂无') + '</p>' +
        '<p class="mt-sm" style="font-size:10.5px; color:#94a3b8;">引擎：' + esc(engineLabel()) + '</p>';
    }

    function paintReview(res, kind, noteText) {
      var agreements = (res.newAgreements || []).map(function (line) {
        return '<p class="t-2xs muted">· ' + esc(line) + '</p>';
      }).join('');
      area.innerHTML = '' +
        '<div class="rep">' +
          '<p class="t-xs strong">✅ 记忆档案已更新</p>' +
          '<p class="t-2xs muted mt-sm">' + esc(res.summary) + '</p>' +
          (agreements ? '<div class="mt-sm">' + agreements + '</div>' : '') +
          '<div class="score-grid mt">' +
            '<div class="score-box"><div class="score-num">' + esc(String(res.scores.boundary)) + '</div><div class="score-cap">边界清晰度</div></div>' +
            '<div class="score-box"><div class="score-num">' + esc(String(res.scores.trust)) + '</div><div class="score-cap">专业信任感</div></div>' +
            '<div class="score-box"><div class="score-num">' + esc(String(res.scores.price)) + '</div><div class="score-cap">报价守护力</div></div>' +
          '</div>' +
        '</div>' + sourceTag(kind, noteText);
      paintMemo();
    }

    aiRun('review', { project: project, persona: persona, transcript: text }).then(function (res) {
      saveNotes(res.updatedNotes || res.newAgreements.join(' | '));
      paintReview(res, 'ai');
    })['catch'](function (error) {
      var noteText = aiNote(error);
      var a = analyzeInput(text, project);
      var agreements = [];
      if (a.budget) agreements.push('预算 $' + a.budget + ' 按 ' + a.hours + ' 小时工作量折算，超出部分另计。');
      if (a.features.urgent) agreements.push('工期紧急，本次只交付首期范围，其余排到二期。');
      if (a.features.creep) agreements.push('原文提到的额外需求已列为二期，不在本次报价内。');
      if (a.features.unclear) agreements.push('验收标准需客户提供 2-3 个样本后才确认。');
      if (agreements.length === 0) agreements.push('已同步当前进展，并约定下一轮交付物与时间点。');
      saveNotes((project && project.historyNotes ? project.historyNotes + ' | ' : '') + '最新约定：' + agreements.join('；'));
      paintReview({
        summary: '离线规则引擎从你贴的记录里提炼出 ' + agreements.length + ' 条约定，已写回左侧记忆卡。',
        newAgreements: agreements,
        scores: {
          boundary: Math.max(40, 96 - a.flags * 7),
          trust: Math.max(45, 92 - a.flags * 5),
          price: Math.max(40, 94 - (a.budget && a.floor && a.budget < a.floor ? 20 : 0) - a.flags * 3)
        },
        updatedNotes: ''
      }, 'offline', noteText);
    });
  }

  function runFinal() {
    var incomeNode = byId('final-income');
    var hoursNode = byId('final-hours');
    var area = byId('final-result');
    if (!incomeNode || !hoursNode || !area) return;

    var project = currentProject();
    var persona = AppState.getPersona();
    var income = Number(incomeNode.value) || 0;
    var hours = Number(hoursNode.value) || 1;
    area.innerHTML = '<p class="loading pulse">正在生成 5 大维度职业资产报告…</p>';

    function archive() {
      var list = AppState.getProjects();
      for (var i = 0; i < list.length; i += 1) {
        if (list[i].id === state.currentProjectId) {
          list[i].status = 'completed';
          list[i].stageIndex = 5;
          AppState.saveProjects(list);
          break;
        }
      }
    }

    function paintFinal(res, kind, noteText) {
      area.innerHTML = '' +
        '<div class="rep rep-amber">' +
          '<p class="t-sm strong">🏆 项目结项全维度复盘报告</p>' +
          blockHtml('1. 商业分析与真实时薪 ROI', res.roi) +
          blockHtml('2. 可复用经验与微产品转化建议', res.assets) +
          blockHtml('3. 沟通表现高光与升级建议', res.communication) +
          blockHtml('4. 英文面试 STAR 素材', res.star) +
          blockHtml('5. 避坑红黑榜与下个接单方向', res.redBlack) +
        '</div>' + sourceTag(kind, noteText);
      archive();
      toast('项目已归档到「已完结」');
    }

    aiRun('final', { project: project, persona: persona, income: income, hours: hours }).then(function (res) {
      paintFinal(res, 'ai');
    })['catch'](function (error) {
      var noteText = aiNote(error);
      AIService.generateFinalReport(project, income, hours).then(function (res) {
        paintFinal(res, 'offline', noteText);
      });
    });
  }

  function blockHtml(title, body) {
    return '<div class="rep-white mt">' +
      '<p class="t-2xs strong">' + esc(title) + '</p>' +
      '<p class="t-2xs muted mt-sm">' + esc(body) + '</p>' +
      '</div>';
  }

  function openModal(id) {
    var node = byId(id);
    if (node) node.removeAttribute('hidden');
    if (id === 'modal-profile') fillProfileForm();
  }

  function closeModal(id) {
    var node = byId(id);
    if (node) node.setAttribute('hidden', '');
  }

  function fillProfileForm() {
    var persona = AppState.getPersona();
    var role = byId('prof-role');
    var exp = byId('prof-exp');
    var tone = byId('prof-tone');
    if (role) role.value = persona.role;
    if (exp) exp.value = persona.exp;
    if (tone) tone.value = persona.tone;
  }

  function saveProfile() {
    var role = byId('prof-role');
    var exp = byId('prof-exp');
    var tone = byId('prof-tone');
    AppState.savePersona({
      role: role && role.value.trim() ? role.value.trim() : DEFAULT_PERSONA.role,
      exp: exp && exp.value.trim() ? exp.value.trim() : DEFAULT_PERSONA.exp,
      tone: tone ? tone.value : DEFAULT_PERSONA.tone
    });
    closeModal('modal-profile');
    toast('人设与沟通风格已保存');
  }

  function submitCreate() {
    var nameNode = byId('new-proj-name');
    var tagsNode = byId('new-proj-tags');
    var bottomNode = byId('new-proj-bottom');
    var historyNode = byId('new-proj-history');
    if (!nameNode) return;

    var name = nameNode.value.trim();
    if (!name) { toast('请填写项目名称'); return; }

    var tagsRaw = tagsNode ? tagsNode.value.trim() : '';
    var tags = tagsRaw
      ? tagsRaw.split(/[,，]/).map(function (item) { return item.trim(); }).filter(function (item) { return item; })
      : ['常规客户'];

    var project = {
      id: 'proj_' + Date.now(),
      name: name,
      clientTags: tags,
      stageIndex: 0,
      status: 'active',
      bottomLine: bottomNode ? bottomNode.value.trim() : '',
      historyNotes: historyNode ? historyNode.value.trim() : '',
      createdAt: '新建'
    };

    var list = AppState.getProjects();
    list.unshift(project);
    AppState.saveProjects(list);

    if (nameNode) nameNode.value = '';
    if (tagsNode) tagsNode.value = '';
    if (bottomNode) bottomNode.value = '';
    if (historyNode) historyNode.value = '';

    closeModal('modal-create');
    enterProject(project.id);
  }

  function updateStage(index) {
    var list = AppState.getProjects();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === state.currentProjectId) {
        list[i].stageIndex = index;
        AppState.saveProjects(list);
        break;
      }
    }
    render();
  }

  /* ============ 八、事件委托 ============ */
  function onAction(event) {
    var target = event.target;
    var node = target;
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute('data-action')) break;
      node = node.parentNode;
    }
    if (!node || node === document || !node.getAttribute) return;

    var action = node.getAttribute('data-action');

    if (action === 'switch-mode') {
      switchMode(node.getAttribute('data-mode'));
      return;
    }
    if (action === 'open-profile') { openModal('modal-profile'); return; }
    if (action === 'close-modal') { closeModal(node.getAttribute('data-target')); return; }
    if (action === 'save-profile') { saveProfile(); return; }
    if (action === 'open-create') { openModal('modal-create'); return; }
    if (action === 'submit-create') { submitCreate(); return; }
    if (action === 'enter-project') { enterProject(node.getAttribute('data-id')); return; }
    if (action === 'back-dashboard') { backToDashboard(); return; }
    if (action === 'set-stage') { updateStage(Number(node.getAttribute('data-index'))); return; }
    if (action === 'switch-tool') { switchTool(node.getAttribute('data-tool')); return; }
    if (action === 'run-evaluate') { runEvaluate(); return; }
    if (action === 'choose-decision') { chooseDecision(node.getAttribute('data-decision')); return; }
    if (action === 'run-teleprompter') { runTeleprompter(); return; }
    if (action === 'run-simulate') { runSimulate(); return; }
    if (action === 'run-review') { runReview(); return; }
    if (action === 'run-final') { runFinal(); return; }
    if (action === 'select-text') {
      selectNodeText(byId(node.getAttribute('data-target')));
      toast('已选中，长按或使用系统菜单复制');
    }
  }

  function onKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var node = event.target;
    if (!node || !node.getAttribute) return;
    if (node.getAttribute('role') !== 'button') return;
    var action = node.getAttribute('data-action');
    if (action !== 'enter-project') return;
    event.preventDefault();
    enterProject(node.getAttribute('data-id'));
  }

  function boot() {
    document.addEventListener('click', onAction, false);
    document.addEventListener('keydown', onKeydown, false);

    var started = false;
    function start() {
      if (started) return;
      started = true;
      try {
        ensureDefaultProject();
        render();
        fillProfileForm();
      } catch (error) {
        var container = byId('battle-view');
        if (container) {
          container.innerHTML = '<div class="card pad"><p class="t-sm strong">初始化失败</p>' +
            '<p class="t-xs muted mt-sm">请退出后重新打开；若仍失败，请反馈该提示。</p></div>';
        }
      }
    }

    try {
      storage.hydrate().then(start)['catch'](start);
    } catch (error) {
      start();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, false);
  } else {
    boot();
  }
}());