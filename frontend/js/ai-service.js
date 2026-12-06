/**
 * AI 客户端：只调本地后端 /api/*，浏览器里没有任何 API Key。
 * 任何失败都会降级为 AiMock 演示数据，并标记来源，页面不会卡在 loading。
 */
var AIService = (function () {
  'use strict';

  function detectBase() {
    if (window.__AI_BASE__) return String(window.__AI_BASE__).replace(/\/$/, '');
    var loc = window.location || {};
    if (loc.protocol === 'file:') return 'http://127.0.0.1:8000';
    if (loc.port && loc.port !== '8000') return 'http://127.0.0.1:8000';
    return '';
  }

  var TASK_PATH = {
    evaluate: '/api/evaluate',
    replies: '/api/replies',
    teleprompter: '/api/teleprompter',
    simulate: '/api/simulate',
    review: '/api/review',
    final: '/api/final'
  };

  var state = {
    ready: false,
    mode: 'unknown',      // live | mock | offline
    reason: '',           // live | no_key | bad_key | force_mock
    model: '',
    keyPresent: false,
    today: null,
    lastError: ''
  };

  function withTimeout(url, options, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, ms);
    options.signal = controller.signal;
    return fetch(url, options).finally(function () { clearTimeout(timer); });
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function request(path, body, opts) {
    opts = opts || {};
    var attempts = opts.attempts || 2;
    var lastError = null;

    for (var i = 0; i < attempts; i += 1) {
      try {
        var res = await withTimeout(detectBase() + path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        }, opts.timeout || 50000);

        var text = await res.text();
        var json = null;
        try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }

        if (!res.ok) {
          var err = new Error((json && json.message) || ('HTTP ' + res.status));
          err.status = res.status;
          err.payload = json;
          throw err;
        }
        if (!json || !json.data) {
          var bad = new Error('后端返回为空');
          bad.status = 502;
          throw bad;
        }
        return json;
      } catch (e) {
        lastError = e;
        var status = e && e.status;
        var retryable = !status || status >= 500;
        if (!retryable || i === attempts - 1) break;
        await sleep(800);
      }
    }
    throw lastError || new Error('请求失败');
  }

  function fallback(task, ctx, reason) {
    state.mode = state.mode === 'live' ? 'live' : 'offline';
    state.lastError = reason || '';
    return {
      data: AiMock[task](ctx || {}),
      meta: { source: 'mock', model: 'mock', reason: reason || '后端不可用' }
    };
  }

  async function run(task, ctx) {
    var body = { project: (ctx && ctx.project) || {}, persona: (ctx && ctx.persona) || {} };
    if (ctx) {
      if (ctx.text !== undefined) body.text = ctx.text;
      if (ctx.decision !== undefined) body.decision = ctx.decision;
      if (ctx.condition !== undefined) body.condition = ctx.condition;
      if (ctx.goal !== undefined) body.goal = ctx.goal;
      if (ctx.reply !== undefined) body.reply = ctx.reply;
      if (ctx.transcript !== undefined) body.transcript = ctx.transcript;
      if (ctx.income !== undefined) body.income = Number(ctx.income) || 0;
      if (ctx.hours !== undefined) body.hours = Number(ctx.hours) || 1;
    }

    try {
      var json = await request(TASK_PATH[task], body);
      if (json.today) state.today = json.today;
      if (json.meta && json.meta.source === 'live') state.mode = 'live';
      return { data: json.data, meta: json.meta || {} };
    } catch (e) {
      var msg = e && e.status === 429
        ? ((e.payload && e.payload.message) || '今日额度已用尽')
        : (e && e.name === 'AbortError' ? '请求超时' : (e && e.message) || '网络错误');
      return fallback(task, ctx, msg);
    }
  }

  async function init() {
    try {
      var res = await withTimeout(detectBase() + '/api/health', { method: 'GET' }, 4000);
      var json = await res.json();
      state.ready = !!json.ok;
      state.mode = json.mode === 'live' ? 'live' : 'mock';
      state.reason = json.reason || '';
      state.model = json.model || '';
      state.keyPresent = !!json.keyPresent;
      state.today = json.today || null;
      state.lastError = '';
    } catch (e) {
      state.ready = false;
      state.mode = 'offline';
      state.lastError = '本地后端未启动';
    }
    return state;
  }

  return {
    state: state,
    init: init,
    run: run,
    base: detectBase,
    evaluateBusiness: function (ctx) { return run('evaluate', ctx); },
    generateReplies: function (ctx) { return run('replies', ctx); },
    generateTeleprompter: function (ctx) { return run('teleprompter', ctx); },
    simulateClient: function (ctx) { return run('simulate', ctx); },
    reviewChat: function (ctx) { return run('review', ctx); },
    finalReport: function (ctx) { return run('final', ctx); }
  };
}());