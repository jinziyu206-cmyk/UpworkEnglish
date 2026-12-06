/**
 * 模式二：项目实战舱。
 * 渲染层统一走 safeText / safeLines / sourceTag，缺失字段只会显示占位符，
 * 不会出现 undefined，也不会因为字段改名而抛错。
 */
var STAGES = ['1.破冰竞标', '2.谈需求', '3.报价砍价', '4.防改需求', '5.汇报进度', '6.催尾款'];

var App = {
  currentProjectId: null,
  activeTool: 'evaluate',
  lastEval: null,

  /* ---------------- 通用工具 ---------------- */

  esc: function (value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  // 单值兜底：null / undefined / 空串 → fallback
  safeText: function (value, fallback) {
    var text = value === null || value === undefined ? '' : String(value).trim();
    if (!text || text === 'undefined' || text === 'null') return fallback || '—';
    return App.esc(text);
  },

  // 数组兜底：非数组或空数组 → 一行占位
  safeLines: function (value, fallbackText) {
    var list = Object.prototype.toString.call(value) === '[object Array]' ? value : [];
    var valid = list.filter(function (item) {
      return item !== null && item !== undefined && String(item).trim() !== '';
    });
    if (!valid.length) return '<p class="t-xs faint">' + App.esc(fallbackText || '暂无内容') + '</p>';
    return valid.map(function (item) {
      return '<p class="t-xs lead">· ' + App.esc(item) + '</p>';
    }).join('');
  },

  // 结果来源标签
  sourceTag: function (meta) {
    meta = meta || {};
    var map = {
      live: 'Gemini 实时',
      cache: '缓存命中',
      mock: '演示数据'
    };
    var label = map[meta.source] || '演示数据';
    var extra = meta.source === 'live' && meta.model ? ' · ' + meta.model : '';
    var tone = meta.source === 'live' ? 'pill-green' : (meta.source === 'cache' ? 'pill-slate' : 'pill-amber');
    if (meta.source === 'mock' && meta.reason) extra = ' · ' + meta.reason;
    return '<span style="display:inline-flex; gap:6px; align-items:baseline;">' +
      '<span class="pill ' + tone + '">' + App.esc(label) + '</span>' +
      '<span class="t-2xs faint">' + App.esc(extra) + '</span></span>';
  },

  scoring: function (scores) {
    scores = scores || {};
    var items = [
      ['边界清晰度', scores.boundary],
      ['专业信任感', scores.trust],
      ['报价守护力', scores.price]
    ];
    return '<div class="score-grid mt">' + items.map(function (pair) {
      var value = Number(pair[1]);
      var shown = isFinite(value) ? String(Math.round(value)) : '—';
      return '<div class="score-box"><div class="score-num">' + shown + '</div>' +
        '<div class="score-cap">' + App.esc(pair[0]) + '</div></div>';
    }).join('') + '</div>';
  },

  block: function (title, body) {
    return '<div class="rep-white mt">' +
      '<p class="t-2xs strong">' + App.esc(title) + '</p>' +
      '<p class="t-2xs muted mt-sm">' + App.safeText(body, '暂无') + '</p>' +
      '</div>';
  },

  /* ---------------- 启动 ---------------- */

  init: function () {
    App.ensureDefaultProject();
    App.render();
    App.fillProfileForm();
    AIService.init().then(App.updateAiBadge);
    document.addEventListener('click', App.onAction, false);
    document.addEventListener('keydown', App.onKeydown, false);
  },

  ensureDefaultProject: function () {
    if (AppState.getProjects().length) return;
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
  },

  /* ---------------- 视图 ---------------- */

  projectCardHtml: function (project, isCompleted) {
    var stage = STAGES[Number(project.stageIndex)] || STAGES[0];
    var pct = Math.round(((Number(project.stageIndex) || 0) + 1) / STAGES.length * 100);
    var tags = (project.clientTags && project.clientTags.length ? project.clientTags : ['常规客户'])
      .map(function (tag) { return '<span class="tag">' + App.esc(tag) + '</span>'; }).join('');
    var pill = isCompleted
      ? '<span class="pill pill-green">已结项归档</span>'
      : '<span class="pill pill-amber">' + App.esc(stage) + '</span>';

    return '' +
      '<div class="card pad proj" data-action="enter-project" data-id="' + App.esc(project.id) + '" role="button" tabindex="0">' +
        '<div class="row between">' +
          '<h3 class="t-sm strong ellipsis grow">' + App.esc(project.name || '未命名项目') + '</h3>' + pill +
        '</div>' +
        '<div class="chips mt-sm">' + tags + '</div>' +
        '<p class="t-2xs muted ellipsis mt-sm">底线：' + App.safeText(project.bottomLine, '暂无特殊备注') + '</p>' +
        '<div class="mt-sm">' +
          '<div class="row between t-2xs faint">' +
            '<span>全周期推进进度</span><span>' + ((Number(project.stageIndex) || 0) + 1) + ' / 6 阶段</span>' +
          '</div>' +
          '<div class="prog-track mt-sm"><div class="prog-bar" style="width: ' + pct + '%"></div></div>' +
        '</div>' +
      '</div>';
  },

  dashboardHtml: function () {
    var list = AppState.getProjects();
    var active = [];
    var done = [];
    list.forEach(function (item) {
      if (item.status === 'completed') done.push(item); else active.push(item);
    });

    var activeHtml = active.length
      ? active.map(function (p) { return App.projectCardHtml(p, false); }).join('')
      : '<div class="card pad"><p class="t-xs muted">还没有进行中的项目，点右上角「新建项目」建档。</p></div>';

    var doneHtml = done.length
      ? '<details class="archive"><summary>已完结项目归档 (' + done.length + ')</summary>' +
        '<div class="grid-cards mt">' + done.map(function (p) { return App.projectCardHtml(p, true); }).join('') + '</div>' +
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
  },

  stageButtonsHtml: function (project) {
    var current = Number(project.stageIndex) || 0;
    return STAGES.map(function (label, index) {
      return '<button class="stage' + (index <= current ? ' is-done' : '') + '" data-action="set-stage" data-index="' + index + '">' +
        App.esc(label) + '</button>';
    }).join('');
  },

  toolTileHtml: function (key, icon, title, desc) {
    var on = App.activeTool === key;
    return '<button class="tool' + (on ? ' is-on' : '') + '" data-action="switch-tool" data-tool="' + key + '">' +
      '<div class="tool-ico">' + icon + '</div>' +
      '<div class="tool-name">' + App.esc(title) + '</div>' +
      '<div class="tool-desc">' + App.esc(desc) + '</div>' +
      '</button>';
  },

  workspaceHtml: function (project) {
    var tags = (project.clientTags || []).map(function (tag) {
      return '<span class="tag tag-amber">' + App.esc(tag) + '</span>';
    }).join('');

    return '' +
      '<div class="stack-lg">' +
        '<div class="card pad">' +
          '<div class="row wrap between">' +
            '<div class="row grow">' +
              '<button class="btn btn-ghost btn-sm" data-action="back-dashboard">← 看板</button>' +
              '<h2 class="t-sm strong ellipsis">' + App.esc(project.name || '未命名项目') + '</h2>' +
            '</div>' +
            '<div class="chips">' + tags + '</div>' +
          '</div>' +
          '<div class="stage-grid mt">' + App.stageButtonsHtml(project) + '</div>' +
        '</div>' +
        '<div class="ws">' +
          '<div class="ws-left stack">' +
            '<div class="memo">' +
              '<div class="row"><span class="memo-title">🤖 AI 连续记忆已挂载</span></div>' +
              '<p class="mt-sm"><span class="memo-k">底线约定：</span>' + App.safeText(project.bottomLine, '未设置') + '</p>' +
              '<p class="mt-sm"><span class="memo-k">当前进展：</span>' + App.safeText(project.historyNotes, '暂无') + '</p>' +
            '</div>' +
            '<div class="tools">' +
              App.toolTileHtml('evaluate', '🔍', '商业评估&写信', '看穿坑点并生成双渠道回复') +
              App.toolTileHtml('teleprompter', '🎙️', '会前10分钟急救', '生成破冰+控场提词器') +
              App.toolTileHtml('simulate', '⚔️', '甲方高压演练', '模拟挑剔客户砍价预演') +
              App.toolTileHtml('review', '📝', '沟通复盘&记忆', '提炼新约定+信任度打分') +
            '</div>' +
            '<button class="final-btn' + (App.activeTool === 'final' ? ' is-on' : '') + '" data-action="switch-tool" data-tool="final">' +
              '<span>' +
                '<span class="fb-title">🏆 【项目完结】全维度复盘</span>' +
                '<span class="fb-desc" style="display:block; margin-top:2px;">算真实时薪 ROI、沉淀 STAR 素材与避坑榜</span>' +
              '</span>' +
              '<span>›</span>' +
            '</button>' +
          '</div>' +
          '<div class="ws-right card pad" id="battle-right-panel">' + App.rightPanelHtml(project) + '</div>' +
        '</div>' +
      '</div>';
  },

  rightPanelHtml: function (project) {
    if (App.activeTool === 'teleprompter') {
      return '' +
        '<h3 class="t-sm strong">🎙️ 会前 10 分钟“信任感”急救提词器</h3>' +
        '<p class="t-xs muted mt-sm">输入本次会议的核心目标，生成防冷场破冰话术、控场句式与突发加需求挡箭牌。</p>' +
        '<div class="mt">' +
          '<input id="tele-goal" class="input" type="text" placeholder="例如：确认本周爬虫数据字段，并争取把联调工期延后 2 天" />' +
          '<button class="btn btn-dark btn-sm mt" data-action="run-teleprompter" style="margin-top:10px;">⚡ 生成专属提词器</button>' +
        '</div>' +
        '<div id="tele-result" class="mt"></div>';
    }

    if (App.activeTool === 'simulate') {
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

    if (App.activeTool === 'review') {
      return '' +
        '<h3 class="t-sm strong">📝 沟通复盘 & 项目记忆更新</h3>' +
        '<p class="t-xs muted mt-sm">把刚聊完的记录贴进来，自动总结新约定写回左侧记忆卡，并给出信任度评估。</p>' +
        '<textarea id="rev-input" class="textarea mt" rows="4" placeholder="粘贴最新一轮聊天记录…"></textarea>' +
        '<button class="btn btn-dark btn-sm" data-action="run-review" style="margin-top:10px;">提炼新约定并更新档案</button>' +
        '<div id="rev-result" class="mt"></div>';
    }

    if (App.activeTool === 'final') {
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
  },

  /* ---------------- 报告渲染 ---------------- */

  evalReportHtml: function (res, meta) {
    var decisionMap = { accept: '接受', reject: '婉拒', depends: 'Depends + 加条件' };
    var recommended = decisionMap[res.recommendedDecision] || '';

    return '' +
      '<div class="rep">' +
        '<div class="row between">' +
          '<span class="rep-title">📊 商业参谋评估报告</span>' +
          '<span class="pill pill-rose">' + App.safeText(res.riskLevel, '风险等级未给出') + '</span>' +
        '</div>' +
        '<div class="row between mt-sm">' +
          '<span class="t-2xs muted">' + App.safeText(res.verdict, '结论未给出') + '</span>' +
        '</div>' +
        '<div class="mt-sm">' + App.sourceTag(meta) + '</div>' +
        '<div class="stack-xs mt-sm">' +
          '<p class="t-xs"><strong>潜台词与坑点：</strong></p>' + App.safeLines(res.subtext, '模型未给出潜台词') +
          '<p class="t-xs"><strong>熬夜与成本风险：</strong>' + App.safeText(res.costRisk, '未评估') + '</p>' +
          '<p class="t-xs"><strong>参谋建议：</strong>' + App.safeText(res.advice, '暂无建议') + '</p>' +
          (recommended ? '<p class="t-xs"><strong>推荐决策：</strong>' + App.esc(recommended) + '</p>' : '') +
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
  },

  repliesHtml: function (res, meta) {
    return '' +
      '<div class="stack">' +
        '<div class="row" style="justify-content:space-between;">' + App.sourceTag(meta) + '</div>' +
        '<div class="rep-white">' +
          '<div class="row between">' +
            '<span class="t-2xs strong">💬 聊天简明版</span>' +
            '<button class="link-btn" data-action="select-text" data-target="reply-chat">选中全文</button>' +
          '</div>' +
          '<pre id="reply-chat" class="pre mt-sm">' + App.safeText(res.chatVersion, '未生成') + '</pre>' +
        '</div>' +
        '<div class="rep-white">' +
          '<div class="row between">' +
            '<span class="t-2xs strong">📧 邮件正式版</span>' +
            '<button class="link-btn" data-action="select-text" data-target="reply-email">选中全文</button>' +
          '</div>' +
          '<pre id="reply-email" class="pre mt-sm">' + App.safeText(res.emailVersion, '未生成') + '</pre>' +
        '</div>' +
        '<p class="t-2xs muted">' + App.safeText(res.strategyTip, '') + '</p>' +
      '</div>';
  },

  teleprompterHtml: function (res, meta) {
    var shield = (Object.prototype.toString.call(res.shield) === '[object Array]' ? res.shield : [])
      .map(function (item) {
        if (!item) return '';
        if (typeof item === 'string') return '<p class="t-xs lead">🛡️ ' + App.esc(item) + '</p>';
        var label = item.label ? '<span class="memo-k">' + App.esc(item.label) + '：</span>' : '';
        return '<p class="t-xs lead">🛡️ ' + label + App.esc(item.en || item.text || '') + '</p>';
      }).join('');

    return '' +
      '<div class="memo">' +
        '<div class="row between">' +
          '<div class="memo-title">🎙️ 开会悬浮提词板</div>' + App.sourceTag(meta) +
        '</div>' +
        '<p class="mt-sm"><span class="memo-k">1. 破冰立专家人设：</span></p>' + App.safeLines(res.icebreaker, '未生成破冰话术') +
        '<p class="mt-sm"><span class="memo-k">2. 核心议题主导句式：</span></p>' + App.safeLines(res.agenda, '未生成主导句式') +
        '<p class="mt-sm"><span class="memo-k">3. 突发加需求挡箭牌：</span></p>' +
        (shield || '<p class="t-xs faint">暂无挡箭牌</p>') +
      '</div>';
  },

  /* ---------------- AI 调用 ---------------- */

  project: function () {
    return App.currentProjectId ? AppState.getProject(App.currentProjectId) : null;
  },

  setBusy: function (node, text) {
    if (node) node.innerHTML = '<p class="loading pulse">' + App.esc(text) + '</p>';
  },

  runEvaluate: async function () {
    var input = document.getElementById('eval-input');
    var area = document.getElementById('eval-result');
    if (!input || !area) return;
    var text = input.value.trim();
    if (!text) { App.toast('请先粘贴客户消息或需求内容'); return; }

    App.setBusy(area, '正在结合项目底线分析潜在坑点…');
    var result = await AIService.evaluateBusiness({
      project: App.project() || {},
      persona: AppState.getPersona(),
      text: text
    });
    App.lastEval = { text: text, data: result.data };
    area.innerHTML = App.evalReportHtml(result.data || {}, result.meta);
    App.afterCall(result.meta);
  },

  chooseDecision: async function (decision) {
    var area = document.getElementById('replies-area');
    if (!area) return;
    App.setBusy(area, '正在按你的人设生成聊天版与邮件版…');

    var result = await AIService.generateReplies({
      project: App.project() || {},
      persona: AppState.getPersona(),
      decision: decision,
      condition: '',
      text: (App.lastEval && App.lastEval.text) || ''
    });
    area.innerHTML = App.repliesHtml(result.data || {}, result.meta);
    App.afterCall(result.meta);
  },

  runTeleprompter: async function () {
    var input = document.getElementById('tele-goal');
    var area = document.getElementById('tele-result');
    if (!input || !area) return;
    var goal = input.value.trim();
    if (!goal) { App.toast('请输入本次会议目标'); return; }

    App.setBusy(area, '正在生成专属提词器…');
    var result = await AIService.generateTeleprompter({
      project: App.project() || {},
      persona: AppState.getPersona(),
      goal: goal
    });
    area.innerHTML = App.teleprompterHtml(result.data || {}, result.meta);
    App.afterCall(result.meta);
  },

  runSimulate: async function () {
    var input = document.getElementById('sim-reply');
    var area = document.getElementById('sim-result');
    if (!input || !area) return;
    var reply = input.value.trim();
    if (!reply) { App.toast('请先输入你的应对英文'); return; }

    App.setBusy(area, '参谋正在提炼高光并给出进阶建议…');
    var result = await AIService.simulateClient({
      project: App.project() || {},
      persona: AppState.getPersona(),
      reply: reply
    });
    var res = result.data || {};
    area.innerHTML = '' +
      '<div class="rep rep-green">' +
        '<div class="row between"><p class="t-xs strong">🌟 演练高光反馈（去评判鼓励模式）</p>' + App.sourceTag(result.meta) + '</div>' +
        '<p class="t-xs mt-sm">' + App.safeText(res.encouragement, '暂无反馈') + '</p>' +
        '<div class="rep-white mt">' +
          '<p class="t-2xs strong">💡 更具掌控力的进阶表达：</p>' +
          '<p class="t-2xs muted mt-sm">' + App.safeText(res.upgradedReply, '暂无示范') + '</p>' +
        '</div>' +
      '</div>';
    App.afterCall(result.meta);
  },

  runReview: async function () {
    var input = document.getElementById('rev-input');
    var area = document.getElementById('rev-result');
    if (!input || !area) return;
    var transcript = input.value.trim();
    if (!transcript) { App.toast('请先贴入聊天记录'); return; }

    App.setBusy(area, '正在提炼新约定并更新项目记忆…');
    var project = App.project() || {};
    var result = await AIService.reviewChat({
      project: project,
      persona: AppState.getPersona(),
      transcript: transcript
    });
    var res = result.data || {};

    if (App.currentProjectId && res.updatedNotes) {
      AppState.updateProject(App.currentProjectId, { historyNotes: res.updatedNotes });
    }

    area.innerHTML = '' +
      '<div class="rep">' +
        '<div class="row between"><p class="t-xs strong">✅ 沟通复盘完成</p>' + App.sourceTag(result.meta) + '</div>' +
        '<p class="t-2xs muted mt-sm">' + App.safeText(res.summary, '暂无复盘') + '</p>' +
        '<p class="t-2xs strong mt">本次新达成的约定：</p>' +
        App.safeLines(res.newAgreements, '未提炼出新约定') +
        App.scoring(res.scores) +
      '</div>';

    App.refreshMemo();
    App.afterCall(result.meta);
  },

  runFinal: async function () {
    var incomeNode = document.getElementById('final-income');
    var hoursNode = document.getElementById('final-hours');
    var area = document.getElementById('final-result');
    if (!incomeNode || !hoursNode || !area) return;

    App.setBusy(area, '正在生成 5 大维度职业资产报告…');
    var result = await AIService.finalReport({
      project: App.project() || {},
      persona: AppState.getPersona(),
      income: Number(incomeNode.value) || 0,
      hours: Number(hoursNode.value) || 1
    });
    var res = result.data || {};

    area.innerHTML = '' +
      '<div class="rep rep-amber">' +
        '<div class="row between"><p class="t-sm strong">🏆 项目结项全维度复盘报告</p>' + App.sourceTag(result.meta) + '</div>' +
        App.block('1. 商业分析与真实时薪 ROI', res.roi) +
        App.block('2. 可复用经验与微产品转化建议', res.assets) +
        App.block('3. 沟通表现高光与升级建议', res.communication) +
        App.block('4. 英文面试 STAR 素材', res.star) +
        App.block('5. 避坑红黑榜与下个接单方向', res.redBlack) +
      '</div>';

    if (App.currentProjectId) {
      AppState.updateProject(App.currentProjectId, { status: 'completed', stageIndex: 5 });
      App.toast('项目已归档到「已完结」');
    }
    App.afterCall(result.meta);
  },

  afterCall: function (meta) {
    if (meta && meta.source === 'mock' && meta.reason) {
      App.toast('已切演示数据：' + meta.reason);
    }
    App.updateUsage();
  },

  /* ---------------- 顶部状态 ---------------- */

  updateAiBadge: function () {
    var badge = document.getElementById('ai-badge');
    if (!badge) return;
    var state = AIService.state;
    var mockTip = state.reason === 'force_mock'
      ? '已手动切到演示模式（server/.env 里 AI_MODE=mock）'
      : (state.reason === 'bad_key'
        ? 'Key 格式不对，重新跑 scripts\\set_key.py'
        : '没读到有效 Key：跑 scripts\\set_key.py 接入真实模型');
    var map = {
      live: { text: 'AI 在线', cls: 'badge badge-live', tip: '真实 Gemini 调用 · ' + (state.model || '') },
      mock: { text: '演示模式', cls: 'badge badge-mock', tip: mockTip },
      offline: { text: '后端未连接', cls: 'badge badge-off', tip: state.lastError || '本地后端未启动' },
      unknown: { text: 'AI 检测中', cls: 'badge badge-off', tip: '正在检查本地后端' }
    };
    var item = map[state.mode] || map.unknown;
    badge.className = item.cls;
    badge.textContent = item.text;
    badge.setAttribute('title', item.tip);
    App.updateUsage();
  },

  updateUsage: function () {
    var node = document.getElementById('ai-usage');
    if (!node) return;
    var today = AIService.state.today;
    var mode = AIService.state.mode;
    if (mode === 'offline') {
      node.textContent = '离线演示数据 · 启动 server/app.py 后自动切换真实 AI';
      return;
    }
    if (!today) {
      node.textContent = mode === 'live' ? 'AI 在线' : '演示模式';
      return;
    }
    var cost = today.cost === null || today.cost === undefined
      ? '金额待配置单价'
      : '$' + Number(today.cost).toFixed(4);
    var failed = Number(today.failed) || 0;
    var prefix = mode === 'live' ? '' : '演示模式 · ';
    node.textContent = prefix + '今日 ' + (today.calls || 0) + ' 次调用' +
      (failed ? '（失败 ' + failed + '）' : '') +
      ' · 缓存 ' + (today.cached || 0) + ' 次 · ' + cost +
      ' · 上限 ' + (today.dailyLimit || 80) + ' 次/天';
  },

  /* ---------------- 导航与弹窗 ---------------- */

  onAction: function (event) {
    var node = event.target;
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute('data-action')) break;
      node = node.parentNode;
    }
    if (!node || node === document || !node.getAttribute) return;

    var action = node.getAttribute('data-action');
    var map = {
      'switch-mode': function () { App.switchMode(node.getAttribute('data-mode')); },
      'open-profile': function () { App.openModal('modal-profile'); },
      'close-modal': function () { App.closeModal(node.getAttribute('data-target')); },
      'save-profile': function () { App.saveProfile(); },
      'open-create': function () { App.openModal('modal-create'); },
      'submit-create': function () { App.submitCreate(); },
      'enter-project': function () { App.enterProject(node.getAttribute('data-id')); },
      'back-dashboard': function () { App.currentProjectId = null; App.render(); },
      'set-stage': function () { App.setStage(Number(node.getAttribute('data-index'))); },
      'switch-tool': function () { App.switchTool(node.getAttribute('data-tool')); },
      'run-evaluate': function () { App.runEvaluate(); },
      'choose-decision': function () { App.chooseDecision(node.getAttribute('data-decision')); },
      'run-teleprompter': function () { App.runTeleprompter(); },
      'run-simulate': function () { App.runSimulate(); },
      'run-review': function () { App.runReview(); },
      'run-final': function () { App.runFinal(); },
      'select-text': function () {
        App.selectText(document.getElementById(node.getAttribute('data-target')));
        App.toast('已选中，长按或使用系统菜单复制');
      }
    };
    if (map[action]) map[action]();
  },

  onKeydown: function (event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var node = event.target;
    if (!node || !node.getAttribute || node.getAttribute('role') !== 'button') return;
    if (node.getAttribute('data-action') !== 'enter-project') return;
    event.preventDefault();
    App.enterProject(node.getAttribute('data-id'));
  },

  switchMode: function (mode) {
    var studyView = document.getElementById('study-view');
    var battleView = document.getElementById('battle-view');
    if (!studyView || !battleView) return;
    if (mode === 'study') {
      studyView.removeAttribute('hidden');
      battleView.setAttribute('hidden', '');
    } else {
      studyView.setAttribute('hidden', '');
      battleView.removeAttribute('hidden');
      App.render();
    }
    App.syncTabs();
  },

  syncTabs: function () {
    var studyView = document.getElementById('study-view');
    var onStudy = studyView && !studyView.hasAttribute('hidden');
    var tabStudy = document.getElementById('tab-study');
    var tabBattle = document.getElementById('tab-battle');
    if (tabStudy) tabStudy.className = onStudy ? 'tab is-on' : 'tab';
    if (tabBattle) tabBattle.className = onStudy ? 'tab' : 'tab is-on';
  },

  render: function () {
    var container = document.getElementById('battle-view');
    if (!container) return;
    var project = App.currentProjectId ? AppState.getProject(App.currentProjectId) : null;
    if (App.currentProjectId && !project) App.currentProjectId = null;
    container.innerHTML = project ? App.workspaceHtml(project) : App.dashboardHtml();
    App.syncTabs();
  },

  enterProject: function (id) {
    App.currentProjectId = id;
    App.activeTool = 'evaluate';
    App.lastEval = null;
    App.render();
    if (window.scrollTo) window.scrollTo(0, 0);
  },

  switchTool: function (tool) {
    App.activeTool = tool;
    var project = App.project();
    if (!project) { App.render(); return; }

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

    var panel = document.getElementById('battle-right-panel');
    if (panel) panel.innerHTML = App.rightPanelHtml(project);
  },

  setStage: function (index) {
    if (!App.currentProjectId) return;
    if (!isFinite(index) || index < 0 || index > 5) return;
    AppState.updateProject(App.currentProjectId, { stageIndex: index });
    App.render();
  },

  refreshMemo: function () {
    var memo = document.querySelector('.memo');
    var project = App.project();
    if (!memo || !project) return;
    memo.innerHTML = '<div class="row"><span class="memo-title">🤖 AI 连续记忆已挂载</span></div>' +
      '<p class="mt-sm"><span class="memo-k">底线约定：</span>' + App.safeText(project.bottomLine, '未设置') + '</p>' +
      '<p class="mt-sm"><span class="memo-k">当前进展：</span>' + App.safeText(project.historyNotes, '暂无') + '</p>';
  },

  openModal: function (id) {
    var node = document.getElementById(id);
    if (node) node.removeAttribute('hidden');
    if (id === 'modal-profile') App.fillProfileForm();
  },

  closeModal: function (id) {
    var node = document.getElementById(id);
    if (node) node.setAttribute('hidden', '');
  },

  fillProfileForm: function () {
    var persona = AppState.getPersona();
    var role = document.getElementById('prof-role');
    var exp = document.getElementById('prof-exp');
    var tone = document.getElementById('prof-tone');
    if (role) role.value = persona.role;
    if (exp) exp.value = persona.exp;
    if (tone) tone.value = persona.tone;
  },

  saveProfile: function () {
    var role = document.getElementById('prof-role');
    var exp = document.getElementById('prof-exp');
    var tone = document.getElementById('prof-tone');
    AppState.savePersona({
      role: role && role.value.trim() ? role.value.trim() : DEFAULT_PERSONA.role,
      exp: exp && exp.value.trim() ? exp.value.trim() : DEFAULT_PERSONA.exp,
      tone: tone ? tone.value : DEFAULT_PERSONA.tone
    });
    App.closeModal('modal-profile');
    App.toast('人设与沟通风格已保存');
  },

  submitCreate: function () {
    var nameNode = document.getElementById('new-proj-name');
    if (!nameNode) return;
    var name = nameNode.value.trim();
    if (!name) { App.toast('请填写项目名称'); return; }

    var tagsNode = document.getElementById('new-proj-tags');
    var bottomNode = document.getElementById('new-proj-bottom');
    var historyNode = document.getElementById('new-proj-history');

    var tagsRaw = tagsNode ? tagsNode.value.trim() : '';
    var tags = tagsRaw
      ? tagsRaw.split(/[,，]/).map(function (item) { return item.trim(); }).filter(Boolean)
      : ['常规客户'];

    var project = {
      id: 'proj_' + Date.now(),
      name: name,
      clientTags: tags,
      stageIndex: 0,
      status: 'active',
      bottomLine: bottomNode ? bottomNode.value.trim() : '',
      historyNotes: historyNode ? historyNode.value.trim() : '',
      createdAt: new Date().toLocaleDateString()
    };

    var list = AppState.getProjects();
    list.unshift(project);
    AppState.saveProjects(list);

    [nameNode, tagsNode, bottomNode, historyNode].forEach(function (node) {
      if (node) node.value = '';
    });

    App.closeModal('modal-create');
    App.enterProject(project.id);
  },

  selectText: function (node) {
    if (!node) return;
    var selection = window.getSelection ? window.getSelection() : null;
    if (!selection) return;
    var range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  },

  toast: function (message) {
    var node = document.getElementById('toast');
    if (!node) return;
    node.textContent = message;
    node.className = 'toast is-on';
    clearTimeout(App._toastTimer);
    App._toastTimer = setTimeout(function () { node.className = 'toast'; }, 2200);
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', App.init, false);
} else {
  App.init();
}