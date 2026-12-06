/* 海外接单商务副驾 · 平台 AI 适配层
 *
 * 用容器注入的 window.xhs.AI 调用小红书平台对话模型（内测，需 appId 加白）。
 * 不联网、不带 Key、不含自定义模型地址。
 * 任何失败（未注入 / 未加白 / 配额用完 / 内容被拦 / 超时 / JSON 不合法）
 * 都 reject 一个带 code 的错误，由 app.js 回落到离线引擎并标注来源。
 */
(function () {
  'use strict';

  var MODEL_ID = 'DeepSeek-V4.1-Flash-1017';
  var MAX_OUTPUT_TOKENS = 1200;
  var TEMPERATURE = 0.7;
  var TIMEOUT_MS = 40000;
  var STAGES = ['1.破冰竞标', '2.谈需求', '3.报价砍价', '4.防改需求', '5.汇报进度', '6.催尾款'];

  var BASE_SYSTEM = [
    '你是「海外接单商务副驾」，服务对象是中国自由职业开发者，主要在 Upwork / Fiverr 上接海外单。',
    '',
    '你的判断标准：',
    '- 时薪与交付成本优先，随时识别隐性工作量、范围蔓延、画饼压价、无边界返工。',
    '- 建议必须可执行：要样本、锁工期、写边界、加预算、拆阶段，而不是空泛安慰。',
    '- 不替用户做违法承诺，不建议虚假宣传或伪造交付能力。',
    '',
    '输出要求：',
    '- 只输出一个 JSON 对象，不要 markdown 代码块，不要任何解释性前后缀。',
    '- 中文字段用中文写；英文话术字段用自然、地道、可以直接发出去的英文写。',
    '- 英文话术里不要出现 markdown 符号，不要自称 AI，不要编造客户没说过的事实。'
  ].join('\n');

  var SCHEMA_TEXT = {
    evaluate: '{"verdict": "一句话结论（中文）", "riskLevel": "风险等级（中文，含中高风险/中低风险等）", ' +
      '"subtext": ["潜台词与坑点，2-4 条，每条中文一句话"], "costRisk": "熬夜与成本风险（中文）", ' +
      '"advice": "参谋建议（中文，可执行）"}',
    replies: '{"chatVersion": "可直接发的英文聊天版，2-4 句", "emailVersion": "含 Subject 行的完整英文邮件", ' +
      '"strategyTip": "一句中文点评，说明这版话术的心机"}',
    teleprompter: '{"icebreaker": ["英文破冰 2 条"], "agenda": ["英文核心议题主导句式 2-3 条"], ' +
      '"shield": ["英文应急挡箭牌 3 条，分别应对：没听清 / 突发加需求 / 争取思考时间"]}',
    simulate: '{"encouragement": "中文鼓励反馈，先肯定做得好的地方", "upgradedReply": "更强的英文示范回复"}',
    review: '{"summary": "中文复盘", "newAgreements": ["新约定 1-4 条，每条中文一句话"], ' +
      '"scores": {"boundary": 0, "trust": 0, "price": 0}, "updatedNotes": "合并旧记忆后的项目进展摘要（中文）"}',
    final: '{"roi": "商业分析与真实时薪（中文）", "assets": "可复用经验与微产品转化建议（中文）", ' +
      '"communication": "沟通表现高光与升级建议（中文）", "star": "英文 STAR 素材", ' +
      '"redBlack": "避坑红黑榜（中文，用换行分隔正反两类）"}'
  };

  function clip(text, limit) {
    var value = String(text === null || text === undefined ? '' : text).trim();
    if (value.length <= limit) return value;
    return value.slice(0, limit) + '\n……（已截断）';
  }

  function projectBlock(project) {
    var item = project || {};
    var tags = item.clientTags;
    if (Object.prototype.toString.call(tags) !== '[object Array]') tags = [];
    var stageIndex = Number(item.stageIndex);
    var stage = (stageIndex >= 0 && stageIndex < STAGES.length) ? STAGES[stageIndex] : '未标注';
    return [
      '【项目档案】',
      '- 项目名称：' + (item.name || '未命名项目'),
      '- 客户标签：' + (tags.length ? tags.join('、') : '无'),
      '- 我的底线约定：' + (item.bottomLine || '未设置'),
      '- 当前进展：' + (item.historyNotes || '暂无'),
      '- 当前阶段：' + stage
    ].join('\n');
  }

  function personaBlock(persona) {
    var item = persona || {};
    return [
      '【我的人设】',
      '- 角色与技术栈：' + (item.role || '全栈开发 / Python 自动化工程师'),
      '- 过往成绩：' + (item.exp || '5 年交付经验，擅长提前排查边界问题'),
      '- 沟通风格：' + (item.tone || '专业顾问型（不卑不亢、主动排雷、有边界感）')
    ].join('\n');
  }

  var DECISION_LABEL = {
    accept: '接受这单（按我的底线推进）',
    reject: '婉拒这单',
    depends: '有条件接单（加条件：加价、延期、限定范围）'
  };

  function buildMessages(task, payload) {
    var p = payload || {};
    var system = BASE_SYSTEM + '\n当前任务：' + ({
      evaluate: '商业参谋评估。判断这段客户消息里有哪些坑，风险多大，该不该接。',
      replies: '写回复。以开发者本人的口吻，写聊天简洁版与正式邮件版英文回复，不要暴露自己是顾问或 AI。',
      teleprompter: '会前 10 分钟提词器。所有话术用英文，短句、口语化、能直接念出来。',
      simulate: '甲方高压演练点评。客户刚说报价太高、别人更便宜。先肯定用户做得好的地方，再给更强的英文示范。',
      review: '沟通复盘与项目记忆更新。从聊天记录里提炼新约定，更新项目进展摘要。',
      final: '项目结项复盘。基于真实收款与工时算 ROI，沉淀可复用资产与 STAR 素材。'
    }[task] || '商务写作辅助。') + '\n请严格按这个 JSON 结构输出：' + (SCHEMA_TEXT[task] || '{}');

    var body = projectBlock(p.project) + '\n' + personaBlock(p.persona) + '\n';

    if (task === 'evaluate') {
      body += '\n【客户消息 / JD 原文】\n' + clip(p.text, 4000);
    } else if (task === 'replies') {
      body += '\n【我的决策】' + (DECISION_LABEL[p.decision] || DECISION_LABEL.depends);
      if (p.condition) body += '\n【额外条件】' + clip(p.condition, 300);
      if (p.text) body += '\n【客户原话】\n' + clip(p.text, 3000);
    } else if (task === 'teleprompter') {
      body += '\n【本次会议目标】' + clip(p.goal, 500);
    } else if (task === 'simulate') {
      body += '\n【客户开场】Honestly, $650 is way above our budget. Another developer offered $250 in 2 days. Why should I hire you?\n';
      body += '\n【我的应对】\n' + clip(p.reply, 2000);
    } else if (task === 'review') {
      body += '\n【最新聊天记录】\n' + clip(p.transcript, 4000);
    } else if (task === 'final') {
      body += '\n【真实到手】' + (Number(p.income) || 0) + ' 美元\n【累计工时】' + (Number(p.hours) || 1) + ' 小时';
    }

    return [
      { role: 'system', content: system },
      { role: 'user', content: body }
    ];
  }

  function makeError(code, message) {
    var err = new Error(message || code);
    err.code = code;
    return err;
  }

  function classify(err) {
    var raw = String((err && (err.errMsg || err.message)) || '');
    if (/AI_NOT_ALLOWED/i.test(raw)) return 'AI_NOT_ALLOWED';
    if (/AI_QUOTA_EXCEEDED/i.test(raw)) return 'AI_QUOTA_EXCEEDED';
    if (/AI_CONTENT_BLOCKED/i.test(raw)) return 'AI_CONTENT_BLOCKED';
    if (err && err.code) return err.code;
    return 'AI_FAILED';
  }

  var NOTE = {
    AI_UNAVAILABLE: '当前环境没有平台 AI',
    AI_NOT_ALLOWED: '平台 AI 未开放，appid 未加白',
    AI_QUOTA_EXCEEDED: '今日 AI 额度已用完',
    AI_CONTENT_BLOCKED: '内容被平台审核拦截',
    AI_TIMEOUT: '平台 AI 超时',
    AI_BAD_OUTPUT: '平台 AI 返回格式异常',
    AI_FAILED: '平台 AI 调用失败'
  };

  function available() {
    var ai = window.xhs && window.xhs.AI;
    return !!(ai && typeof ai.createModel === 'function');
  }

  function readText(result) {
    var choices = result && result.choices;
    if (Object.prototype.toString.call(choices) !== '[object Array]' || !choices.length) return '';
    var first = choices[0] || {};
    var message = first.message || {};
    return typeof message.content === 'string' ? message.content : '';
  }

  function parseJson(text) {
    var raw = String(text || '').trim();
    if (!raw) return null;
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch (e) {
      return null;
    }
  }

  function str(value) {
    return typeof value === 'string' ? value.trim() : (value === null || value === undefined ? '' : String(value).trim());
  }

  function lines(value, limit) {
    if (Object.prototype.toString.call(value) !== '[object Array]') return [];
    var out = [];
    for (var i = 0; i < value.length && out.length < limit; i += 1) {
      var item = value[i];
      if (item && typeof item === 'object') {
        var label = str(item.label || item.name || '');
        var en = str(item.en || item.text || item.value || '');
        var mixed = label && en ? (label + '：' + en) : (label || en);
        if (mixed) out.push(mixed);
      } else {
        var plain = str(item);
        if (plain) out.push(plain);
      }
    }
    return out;
  }

  function score(value) {
    var num = Number(value);
    if (!isFinite(num)) return 0;
    num = Math.round(num);
    if (num < 0) return 0;
    if (num > 100) return 100;
    return num;
  }

  function normalize(task, data) {
    var d = data || {};
    if (task === 'evaluate') {
      var subtext = lines(d.subtext, 6);
      if (!str(d.verdict) || !subtext.length) return null;
      return {
        verdict: str(d.verdict),
        riskLevel: str(d.riskLevel) || '未标注风险',
        subtext: subtext,
        costRisk: str(d.costRisk) || '未提供',
        advice: str(d.advice) || '未提供'
      };
    }
    if (task === 'replies') {
      if (!str(d.chatVersion) || !str(d.emailVersion)) return null;
      return {
        chatVersion: str(d.chatVersion),
        emailVersion: str(d.emailVersion),
        strategyTip: str(d.strategyTip) || '平台 AI 生成了这一版话术。'
      };
    }
    if (task === 'teleprompter') {
      var icebreaker = lines(d.icebreaker, 4);
      var agenda = lines(d.agenda, 5);
      var shield = lines(d.shield, 5);
      if (!icebreaker.length || !agenda.length || !shield.length) return null;
      return { icebreaker: icebreaker, agenda: agenda, shield: shield };
    }
    if (task === 'simulate') {
      if (!str(d.encouragement) || !str(d.upgradedReply)) return null;
      return { encouragement: str(d.encouragement), upgradedReply: str(d.upgradedReply) };
    }
    if (task === 'review') {
      var agreements = lines(d.newAgreements, 4);
      var scores = d.scores || {};
      if (!str(d.summary) || !agreements.length) return null;
      return {
        summary: str(d.summary),
        newAgreements: agreements,
        scores: { boundary: score(scores.boundary), trust: score(scores.trust), price: score(scores.price) },
        updatedNotes: str(d.updatedNotes)
      };
    }
    if (task === 'final') {
      if (!str(d.roi) || !str(d.star)) return null;
      return {
        roi: str(d.roi),
        assets: str(d.assets) || '未提供',
        communication: str(d.communication) || '未提供',
        star: str(d.star),
        redBlack: str(d.redBlack) || '未提供'
      };
    }
    return null;
  }

  function run(task, payload) {
    return new Promise(function (resolve, reject) {
      if (!available()) { reject(makeError('AI_UNAVAILABLE')); return; }

      var model;
      try {
        model = window.xhs.AI.createModel(MODEL_ID);
      } catch (error) {
        reject(makeError('AI_UNAVAILABLE'));
        return;
      }
      if (!model || typeof model.generateText !== 'function') {
        reject(makeError('AI_UNAVAILABLE'));
        return;
      }

      var settled = false;
      var timer = window.setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(makeError('AI_TIMEOUT'));
      }, TIMEOUT_MS);

      function done(fn, value) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        fn(value);
      }

      var request;
      try {
        request = model.generateText({
          messages: buildMessages(task, payload),
          max_output_tokens: MAX_OUTPUT_TOKENS,
          temperature: TEMPERATURE
        });
      } catch (error) {
        done(reject, makeError(classify(error)));
        return;
      }

      if (!request || typeof request.then !== 'function') {
        done(reject, makeError('AI_FAILED'));
        return;
      }

      request.then(function (result) {
        var data = normalize(task, parseJson(readText(result)));
        if (!data) { done(reject, makeError('AI_BAD_OUTPUT')); return; }
        done(resolve, data);
      })['catch'](function (error) {
        done(reject, makeError(classify(error)));
      });
    });
  }

  function note(error) {
    var code = (error && error.code) || classify(error);
    return NOTE[code] || NOTE.AI_FAILED;
  }

  window.MiniAI = {
    model: MODEL_ID,
    available: available,
    run: run,
    note: note
  };
}());