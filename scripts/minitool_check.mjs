/**
 * 小工具自测：不起真实小红书容器，用 CDP 注入 window.xhs 桩，验证
 *   1) 平台 AI 可用时走平台模型并标注「来源：平台 AI」
 *   2) AI 未加白 / 失败时回落离线引擎并标注原因
 *   3) 整页无 undefined、无 JS 运行时错误
 *
 * 用法：node scripts/minitool_check.mjs [dir]
 * 需要另开带 --remote-debugging-port 的 Chrome：
 *   chrome --headless=new --remote-debugging-port=9333 about:blank
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(process.argv[2] || 'overseas-copilot-minitool');
const PORT = 8123;
const CDP_PORT = process.env.CDP_PORT || 9333;
const STOP_OFFLINE = process.env.STOP_OFFLINE === '1' ? 'true' : 'false';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(DIR, rel === '/' ? 'index.html' : rel);
      if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

/* 容器桩：window.xhs.miniTool（Storage）+ window.xhs.AI（平台模型） */
const STUB = `
window.__stub = { aiMode: 'ok', calls: 0 };
window.xhs = {
  launchOptions: { miniToolEnv: { buildVersion: 9550001, userDataPath: '/tmp' } },
  miniTool: {
    getStorage: function (o) { return Promise.resolve({ data: '', errMsg: 'getStorage:ok' }); },
    setStorage: function (o) { return Promise.resolve({ errMsg: 'setStorage:ok' }); }
  },
  AI: {
    createModel: function (id) {
      return {
        generateText: function (opts) {
          window.__stub.calls += 1;
          var system = (opts.messages[0] && opts.messages[0].content) || '';
          if (window.__stub.aiMode === 'not_allowed') {
            return Promise.reject({ errMsg: 'generateText:fail AI_NOT_ALLOWED', errCode: 10003 });
          }
          if (window.__stub.aiMode === 'quota') {
            return Promise.reject({ errMsg: 'generateText:fail AI_QUOTA_EXCEEDED' });
          }
          if (window.__stub.aiMode === 'broken') {
            return Promise.resolve({ choices: [] });
          }
          var data;
          if (system.indexOf('商业参谋评估') >= 0) {
            data = { verdict: '桩：建议有条件接单', riskLevel: '中高风险 · 桩数据',
              subtext: ['桩潜台词一', '桩潜台词二'], costRisk: '桩成本风险', advice: '桩建议：先要样本' };
          } else if (system.indexOf('写回复') >= 0) {
            data = { chatVersion: 'Stub chat reply about scope.', emailVersion: 'Subject: Stub\\n\\nStub mail body.', strategyTip: '桩点评' };
          } else if (system.indexOf('提词器') >= 0) {
            data = { icebreaker: ['Stub ice one', 'Stub ice two'], agenda: ['Stub agenda one', 'Stub agenda two'], shield: ['Stub shield one', 'Stub shield two', 'Stub shield three'] };
          } else if (system.indexOf('演练点评') >= 0) {
            data = { encouragement: '桩鼓励', upgradedReply: 'Stub upgraded reply.' };
          } else if (system.indexOf('沟通复盘') >= 0) {
            data = { summary: '桩复盘', newAgreements: ['桩约定一', '桩约定二'], scores: { boundary: 77, trust: 66, price: 88 }, updatedNotes: '桩：进展已更新' };
          } else {
            data = { roi: '桩 ROI', assets: '桩资产', communication: '桩沟通', star: 'Stub STAR.', redBlack: '桩红黑榜' };
          }
          return Promise.resolve({ request_id: 'stub-req', choices: [{ message: { content: '\\\\u0060\\\\u0060\\\\u0060json\\n' + JSON.stringify(data) + '\\n\\\\u0060\\\\u0060\\\\u0060' } }] });
        }
      };
    }
  }
};
`;

const DRIVER = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  let fails = 0;
  const rec = (ok, name, extra) => { if (!ok) fails += 1; log.push((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' :: ' + extra : '')); };
  const hasU = (t) => /undefined/.test(String(t || ''));
  const click = (sel) => { const n = document.querySelector(sel); if (n) { n.click(); return !!n; } return false; };
  const type = (sel, value) => { const n = document.querySelector(sel); if (!n) return false; n.value = value; return true; };
  const waitFor = async (fn, ms) => { for (let i = 0; i < (ms || 4000) / 50; i += 1) { if (fn()) return true; await sleep(50); } return false; };

  rec(!!window.MiniAI, '平台 AI 适配层已加载');
  rec(await waitFor(() => document.querySelector('[data-action="enter-project"]')), '看板渲染完成');

  click('[data-action="enter-project"][data-id="proj_demo_01"]');
  rec(await waitFor(() => document.querySelector('[data-action="run-evaluate"]')), '进入工作台');

  const engine = (document.querySelector('.memo') || {}).textContent || '';
  rec(engine.indexOf('平台 AI') >= 0, '记忆卡显示引擎', engine.slice(-40));

  /* 1. 平台 AI 正常 */
  type('#eval-input', 'Hi, can we also add an admin dashboard by tomorrow without extra budget?');
  click('[data-action="run-evaluate"]');
  await waitFor(() => (document.getElementById('eval-result') || {}).textContent && document.getElementById('eval-result').textContent.indexOf('来源') >= 0, 6000);
  let out = (document.getElementById('eval-result') || {}).innerHTML || '';
  rec(out.indexOf('来源：平台 AI') >= 0, 'AI 评估走平台模型');
  rec(out.indexOf('桩：建议有条件接单') >= 0, 'AI 评估内容进入渲染');
  rec(!hasU(out), 'AI 评估无 undefined');

  click('[data-action="choose-decision"][data-decision="depends"]');
  await waitFor(() => (document.getElementById('replies-area') || {}).textContent && document.getElementById('replies-area').textContent.indexOf('来源') >= 0, 6000);
  out = (document.getElementById('replies-area') || {}).innerHTML || '';
  rec(out.indexOf('Stub chat reply') >= 0 && out.indexOf('来源：平台 AI') >= 0, 'AI 写信双渠道');

  /* 2. 未加白 → 回落离线 */
  window.__stub.aiMode = 'not_allowed';
  click('[data-action="run-evaluate"]');
  await waitFor(() => ((document.getElementById('eval-result') || {}).textContent || '').indexOf('离线规则引擎') >= 0, 6000);
  out = (document.getElementById('eval-result') || {}).innerHTML || '';
  rec(out.indexOf('来源：离线规则引擎') >= 0, '未加白回落离线引擎');
  rec(out.indexOf('未开放') >= 0 || out.indexOf('未加白') >= 0, '回落原因写进界面', out.replace(/<[^>]+>/g, ' ').slice(-60));
  rec(!hasU(out), '回落结果无 undefined');

  /* 2b. 离线引擎必须吃到原文，而不是固定话术 */
  type('#eval-input', 'Hi, I need a bakery logo, 3 concepts, budget $50, deliver tomorrow morning.');
  click('[data-action="run-evaluate"]');
  await waitFor(() => ((document.getElementById('eval-result') || {}).textContent || '').indexOf('紧急工期信号') >= 0, 6000);
  const offlineText = (document.getElementById('eval-result') || {}).textContent || '';
  rec(offlineText.indexOf('$50') >= 0, '离线引擎读到原文金额');
  rec(offlineText.indexOf('紧急工期信号') >= 0, '离线引擎读到原文工期词');
  rec(offlineText.indexOf('还可以接') < 0, '离线结论不是固定话术');
  if (${STOP_OFFLINE}) return { log, fails, errs: window.__errs || [], calls: window.__stub.calls };

  /* 3. 额度用完 */
  window.__stub.aiMode = 'quota';
  click('[data-action="switch-tool"][data-tool="teleprompter"]');
  await waitFor(() => document.querySelector('#tele-goal'));
  type('#tele-goal', '确认本周爬虫字段并把联调工期延后 2 天');
  click('[data-action="run-teleprompter"]');
  await waitFor(() => ((document.getElementById('tele-result') || {}).textContent || '').indexOf('额度') >= 0, 6000);
  out = (document.getElementById('tele-result') || {}).textContent || '';
  rec(out.indexOf('额度') >= 0, '额度用完有明确提示');

  /* 4. choices 为空 → 回落 */
  window.__stub.aiMode = 'broken';
  click('[data-action="switch-tool"][data-tool="simulate"]');
  await waitFor(() => document.querySelector('#sim-reply'));
  type('#sim-reply', 'The $250 offer usually assumes clean, well-structured files.');
  click('[data-action="run-simulate"]');
  await waitFor(() => ((document.getElementById('sim-result') || {}).textContent || '').indexOf('来源') >= 0, 8000);
  out = (document.getElementById('sim-result') || {}).textContent || '';
  rec(out.indexOf('离线规则引擎') >= 0, '空 choices 回落离线引擎');

  /* 5. 记忆写法：复盘成功后写回 updatedNotes */
  window.__stub.aiMode = 'ok';
  click('[data-action="switch-tool"][data-tool="review"]');
  await waitFor(() => document.querySelector('#rev-input'));
  type('#rev-input', 'Client: ok let us start with 3 samples.');
  click('[data-action="run-review"]');
  await waitFor(() => ((document.getElementById('rev-result') || {}).textContent || '').indexOf('77') >= 0, 6000);
  const memo = (document.querySelector('.memo') || {}).textContent || '';
  rec(memo.indexOf('桩：进展已更新') >= 0, '复盘写回项目记忆', memo.slice(-40));

  /* 6. 结项 */
  click('[data-action="switch-tool"][data-tool="final"]');
  await waitFor(() => document.querySelector('[data-action="run-final"]'));
  click('[data-action="run-final"]');
  await waitFor(() => ((document.getElementById('final-result') || {}).textContent || '').indexOf('桩 ROI') >= 0, 6000);
  out = (document.getElementById('final-result') || {}).innerHTML || '';
  rec(out.indexOf('桩 ROI') >= 0 && out.indexOf('来源：平台 AI') >= 0, '结项报告五段');

  await sleep(200);
  rec(!hasU(document.body.innerText), '整页无 undefined', document.body.innerText.match(/.{0,20}undefined.{0,20}/) || '');
  return { log, fails, errs: window.__errs || [], calls: window.__stub.calls };
})()`;

async function main() {
  const server = await serve();
  const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('没有可用的 page target');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let seq = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      return;
    }
    listeners.forEach((fn) => fn(msg));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = (seq += 1);
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__errs=[];window.addEventListener("error",function(e){window.__errs.push(String(e.message))});' +
      "window.addEventListener('unhandledrejection',function(e){window.__errs.push('rejection: '+String((e.reason&&e.reason.message)||e.reason))});" +
      STUB
  });

  await new Promise((resolve) => {
    const handler = (msg) => {
      if (msg.method === 'Page.loadEventFired') { listeners.delete(handler); resolve(); }
    };
    listeners.add(handler);
    send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
  });

  const result = await send('Runtime.evaluate', { expression: DRIVER, awaitPromise: true, returnByValue: true, timeout: 120000 });
  const value = result.result ? result.result.value : null;
  if (!value) {
    console.log(JSON.stringify(result, null, 2));
    server.close();
    process.exitCode = 1;
    return;
  }
  console.log(value.log.join('\n'));
  if (value.errs && value.errs.length) {
    console.log('\nJS 运行时错误：');
    value.errs.forEach((line) => console.log('  ! ' + line));
  }
  console.log('\nAI 调用次数：' + value.calls);
  console.log('RESULT fails=' + value.fails);

  if (process.env.SHOT) {
    const metrics = await send('Page.getLayoutMetrics');
    const width = 390;
    const height = Math.min(Math.ceil(metrics.cssContentSize.height), 1400);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 2 } });
    fs.writeFileSync(process.env.SHOT, Buffer.from(shot.data, 'base64'));
    await send('Emulation.clearDeviceMetricsOverride');
    console.log('SHOT ' + process.env.SHOT);
  }
  process.exitCode = value.fails === 0 && (!value.errs || value.errs.length === 0) ? 0 : 1;
  ws.close();
  server.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});