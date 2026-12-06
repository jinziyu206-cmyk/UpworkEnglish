/**
 * 离线演示数据（与后端 schema 同构）。
 * 仅在：后端未启动 / 无 Key / 额度用尽 / 上游失败 时使用，
 * 保证页面永远有内容，不会停在 loading 或出现 undefined。
 */
var AiMock = {
  evaluate: function (ctx) {
    var project = ctx.project || {};
    var heavy = String(ctx.text || '').length > 160;
    return {
      verdict: '建议有条件接单（Depends + 锁定边界）',
      riskLevel: heavy ? '中高风险 · 警惕隐性需求蔓延' : '中低风险 · 警惕隐性需求蔓延',
      subtext: [
        '客户用 simple script / quick task 这类词描述需求，但同时要求处理格式混乱的输入，这里通常藏着 50%~70% 的数据清洗与边界调试工作量。',
        '客户强调 looking for long-term partner，常见目的是用长期合作换首单低价，不要用首单让价换未签字的未来。'
      ],
      costRisk: '按同类交付估算真实投入 8~10 小时（含异常格式调试与联调）。若报价低于底线，实际时薪会被拖到接近最低工资，并带来通宵改格式的风险。',
      advice: '先要 3 份典型样本做准确率验证，再锁固定工期与总价；把「格式适配」「超出范围按小时计费」写进需求边界，并守住你的约定：' + (project.bottomLine || '报价底线') + '。',
      recommendedDecision: 'depends'
    };
  },

  replies: function (ctx) {
    var persona = ctx.persona || {};
    var isCJK = function (s) { return /[\u4e00-\u9fa5]/.test(String(s || '')); };
    // 演示话术是英文的，人设字段是中文时换成等价英文，避免中英混排
    var role = isCJK(persona.role) || !persona.role ? 'Python automation' : persona.role;
    var exp = isCJK(persona.exp) || !persona.exp ? '5+ years delivering similar projects' : persona.exp;
    var cond = ctx.condition || 'let us validate 3 sample files first, then lock the timeline and fixed price';
    var head = ctx.decision === 'accept' ? 'Great, let\'s move forward. '
      : ctx.decision === 'reject' ? 'Thanks for the details, but this one is not a fit for me right now. ' : '';
    return {
      chatVersion: head + 'Hi! I\'ve reviewed your requirements and this sits right in my wheelhouse (' + role + '). Before we jump into coding, I noticed the inputs can get messy, which is where most delays come from. How about we test 3 sample files first (' + cond + ') so I can give you a fixed timeline and price?',
      emailVersion: 'Subject: Next steps & edge-case check for your project\n\nHi there,\n\nThank you for sharing the project details. Based on my experience (' + exp + '), the core workflow is straightforward, and I can keep the delivery predictable.\n\nTo protect both your launch date and the quality bar, I recommend we align on one boundary upfront:\n- ' + cond + '\n\nCould you share 2-3 sample inputs and your current setup? Once reviewed, I will send a milestone breakdown with fixed timeline and cost.\n\nBest regards,\nYour Tech Partner',
      strategyTip: '用 Before we jump into coding 先立专家姿态，再用「要样本」把定价权拿回自己手里，客户很难在没给样本前继续压价。'
    };
  },

  teleprompter: function (ctx) {
    var goal = ctx.goal || '确认范围与工期';
    return {
      icebreaker: [
        'Thanks for hopping on — I went through your project notes beforehand and already spotted two places where we can save you maintenance time.',
        'Before we get into technical details, let\'s align on your top priority for this week.'
      ],
      agenda: [
        'On our main goal (' + goal + '): I suggest splitting this into two milestones, so you see working results within 48 hours.',
        'To keep the system reliable, how should we handle unexpected or malformed inputs on your side?',
        'If anything lands outside today\'s scope, I will quote it separately so your launch date does not slip.'
      ],
      shield: [
        { label: '没听清 / 信号卡顿', en: 'Sorry, the audio cut out for a second. Could you repeat that last constraint?' },
        { label: '挡住突发加需求', en: 'That is a great idea — let us park it for Phase 2 so it does not delay the initial launch.' },
        { label: '争取思考时间', en: 'That is a fair point. Let me double-check the API limits on my end and confirm right after this call.' }
      ]
    };
  },

  simulate: function (ctx) {
    var words = String(ctx.reply || '').split(/\s+/).filter(Boolean).length;
    return {
      encouragement: words >= 12
        ? '你没有跟着对方的报价走，而是把话题拉回交付质量与边界，这一点很稳——客户会感到你是有原则的专家，而不是等在价格上让步的备选。'
        : '你回应得很及时，没有冷场。再补一句「数据质量决定工期」的说明，把低价方案的前提条件讲清楚，说服力会明显变强。',
      upgradedReply: 'I understand budget matters, and $250 usually assumes clean, well-structured files. Your inputs are mixed-format, so roughly 60% of the work is data cleaning and edge-case handling. I can deliver a fixed scope, sample-verified, in 3 days — that protects both your launch date and my quality bar.'
    };
  },

  review: function (ctx) {
    var project = ctx.project || {};
    var old = project.historyNotes || '';
    var note = '已确认交付边界与验收标准，客户同意先给样本再定总价。';
    var merged = old ? (old.indexOf(note) !== -1 ? old : old + ' | ' + note) : note;
    return {
      summary: '这轮沟通你把主动权留在了自己手里：先确认输入质量再谈价格，没有被拉着进入比价循环。隐患是工期还没有落到书面，容易被后续口头加需求稀释。',
      newAgreements: ['客户先提供 3 份典型样本', '样本验证通过后再锁定总价与工期', '超出原定范围的需求单独报价'],
      scores: { boundary: 92, trust: 88, price: 95 },
      updatedNotes: merged.slice(0, 120)
    };
  },

  final: function (ctx) {
    var usd = Number(ctx.income) || 0;
    var h = Number(ctx.hours) || 1;
    var rmb = Math.round(usd * 7.2);
    var hourly = Math.round((usd * 7.2) / h);
    return {
      roi: '总营收 $' + usd + '（约 ¥' + rmb + '），实际投入 ' + h + ' 小时，真实时薪 ¥' + hourly + '/小时。前期锁定边界至少帮你避开了 2 次无偿改需求。',
      assets: '可封装为【标准化数据清洗 + API 自动化模板】，录一段 90 秒脱敏录屏放作品集首位，下次同类单子开发时间可缩短约 60%。',
      communication: '高光时刻：报价阶段主动提出先测样本，把客户预算从 $400 带到 $600；可升级点是把「样本验证周期」也写进里程碑，进一步压缩扯皮空间。',
      star: 'Situation: the client needed an automated parser for inconsistent documents under a tight deadline. Task: keep accuracy high without manual intervention. Action: proposed a pre-cleaning pipeline and validated edge cases with sample inputs upfront. Result: delivered a day early with zero post-launch bugs.',
      redBlack: '✅ 优质客户特征：愿意提供测试样本、决策链路短，可以长期深耕。\n❌ 坚决避坑：在拿到样本前就承诺 100% 准确率的一口价需求。'
    };
  }
};