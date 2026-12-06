/**
 * 前端自测：通过 CDP 驱动无头 Chrome，跑完六条主流程并断言页面无 undefined。
 * 用法：node scripts/ui_check.mjs [url]
 * 需要先启动本地后端，并另开一个带 --remote-debugging-port 的 Chrome。
 */

const PORT = process.env.CDP_PORT || 9333;
const URL_UNDER_TEST = process.argv[2] || 'http://127.0.0.1:8000/index.html';
const EXPECT = process.env.EXPECT_SOURCE === 'live' ? 'live' : 'mock';
const BADGE_WANT = EXPECT === 'live' ? 'AI 在线' : '演示模式';
const TAG_RE = EXPECT === 'live' ? '/Gemini 实时/' : '/演示数据/';

const DRIVER = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  let fails = 0;
  const rec = (ok, name, extra) => {
    if (!ok) fails += 1;
    log.push((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' :: ' + extra : ''));
  };
  const txt = (el) => (el ? el.innerText : '');
  const hasU = (t) => /undefined/.test(String(t || ''));

  for (let i = 0; i < 80 && !window.App; i += 1) await sleep(50);
  rec(!!window.App, 'App 初始化');
  if (!window.App) return { log, fails, errs: window.__errs || [] };

  await sleep(400);
  const badge = document.getElementById('ai-badge');
  rec(!!badge && badge.textContent.trim() === '${BADGE_WANT}', 'AI 状态徽标', badge ? badge.textContent : 'null');
  const usage = txt(document.getElementById('ai-usage'));
  rec(/今日|演示|离线/.test(usage), '用量行', usage);

  window.App.enterProject('proj_demo_01');
  await sleep(80);
  rec(!hasU(txt(document.querySelector('.memo'))), '记忆卡无 undefined');
  const stages = Array.from(document.querySelectorAll('.stage'));
  rec(stages.length === 6 && stages[0].className.indexOf('is-done') !== -1 && stages[1].className.indexOf('is-done') !== -1,
    '阶段按钮高亮', stages.slice(0, 2).map((el) => getComputedStyle(el).backgroundColor + '/' + getComputedStyle(el).color).join(' , '));

  document.getElementById('eval-input').value = 'Need a quick Python script to scrape 50 sites by tomorrow, fixed price $30. Handling messy PDFs is required.';
  await window.App.runEvaluate();
  await sleep(60);
  const evalText = txt(document.getElementById('eval-result'));
  rec(!hasU(evalText), '评估报告无 undefined', evalText.slice(0, 26).replace(/\\n/g, ' '));
  rec(/潜台词与坑点/.test(evalText) && /熬夜与成本风险/.test(evalText) && /参谋建议/.test(evalText), '评估四段齐全');
  rec(/·/.test(evalText), '潜台词按条渲染');
  rec(${TAG_RE}.test(evalText), '数据来源标签', evalText.slice(0, 40).replace(/\\n/g, ' '));

  for (const decision of ['accept', 'reject', 'depends']) {
    await window.App.chooseDecision(decision);
    await sleep(40);
    const rep = txt(document.getElementById('replies-area'));
    rec(!hasU(rep) && /聊天简明版/.test(rep) && /邮件正式版/.test(rep) && rep.length > 120, '写信 ' + decision);
  }

  window.App.switchTool('teleprompter');
  await sleep(40);
  document.getElementById('tele-goal').value = '确认爬虫字段并把联调延后两天';
  await window.App.runTeleprompter();
  await sleep(40);
  const tele = txt(document.getElementById('tele-result'));
  rec(!hasU(tele), '提词器无 undefined');
  rec(/破冰立专家人设/.test(tele) && /挡箭牌/.test(tele) && tele.length > 150, '提词器三段齐全');

  window.App.switchTool('simulate');
  await sleep(40);
  document.getElementById('sim-reply').value = 'I understand budget matters, but messy files take far more time than a clean dataset.';
  await window.App.runSimulate();
  await sleep(40);
  const sim = txt(document.getElementById('sim-result'));
  rec(!hasU(sim) && /进阶/.test(sim) && sim.length > 80, '甲方演练');

  window.App.switchTool('review');
  await sleep(40);
  document.getElementById('rev-input').value = 'Client: can you also add CSV export by tomorrow? Me: that is Phase 2, CSV export needs extra budget.';
  await window.App.runReview();
  await sleep(40);
  const rev = txt(document.getElementById('rev-result'));
  rec(!hasU(rev) && /新达成/.test(rev) && /边界清晰度/.test(rev), '沟通复盘');
  rec(!hasU(txt(document.querySelector('.memo'))), '复盘后记忆卡无 undefined');

  window.App.switchTool('final');
  await sleep(40);
  await window.App.runFinal();
  await sleep(40);
  const fin = txt(document.getElementById('final-result'));
  rec(!hasU(fin), '结项报告无 undefined');
  rec(/STAR/.test(fin) && /ROI/.test(fin) && fin.length > 200, '结项五段齐全');

  rec(!hasU(txt(document.body)), '整页无 undefined');

  window.App.openModal('modal-create');
  document.getElementById('new-proj-name').value = '自测项目 A';
  window.App.submitCreate();
  await sleep(60);
  rec(!!document.querySelector('.stage-grid') && !hasU(txt(document.getElementById('battle-view'))), '新建项目可用');

  return { log, fails, errs: window.__errs || [] };
})()`;

async function main() {
  const base = `http://127.0.0.1:${PORT}`;
  const targets = await (await fetch(`${base}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('没有可用的 page target');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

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

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = (seq += 1);
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      'window.__errs=[];window.addEventListener("error",function(e){window.__errs.push(String(e.message))});' +
      'window.addEventListener("unhandledrejection",function(e){window.__errs.push("rejection: "+String((e.reason&&e.reason.message)||e.reason))});'
  });

  await new Promise((resolve) => {
    const handler = (msg) => {
      if (msg.method === 'Page.loadEventFired') {
        listeners.delete(handler);
        resolve();
      }
    };
    listeners.add(handler);
    send('Page.navigate', { url: URL_UNDER_TEST });
  });

  const result = await send('Runtime.evaluate', {
    expression: DRIVER,
    awaitPromise: true,
    returnByValue: true,
    timeout: 90000
  });

  const value = result.result ? result.result.value : null;
  if (!value) {
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(value.log.join('\n'));
  if (value.errs && value.errs.length) {
    console.log('\nJS 运行时错误：');
    value.errs.forEach((line) => console.log('  ! ' + line));
  }
  console.log('\nRESULT fails=' + value.fails);
  process.exitCode = value.fails === 0 && (!value.errs || value.errs.length === 0) ? 0 : 1;
  ws.close();
}

main().catch((err) => {
  console.error('ui_check 失败：', err && err.message);
  process.exitCode = 1;
});