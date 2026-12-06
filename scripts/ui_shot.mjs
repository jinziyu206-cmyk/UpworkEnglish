/**
 * 截图用：按手机宽度打开页面、跑一次评估并截图，用于人工核对排版。
 * 用法：node scripts/ui_shot.mjs [url] [out.png] [width]
 * 依赖已开启 --remote-debugging-port=9333 的 Chrome。
 */

import { writeFileSync } from 'node:fs';

const PORT = process.env.CDP_PORT || 9333;
const URL_UNDER_TEST = process.argv[2] || 'http://127.0.0.1:8000/index.html';
const OUT = process.argv[3] || 'logs/ui-shot.png';
const WIDTH = Number(process.argv[4] || 390);

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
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
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });

  await new Promise((resolve) => {
    const handler = (msg) => { if (msg.method === 'Page.loadEventFired') { listeners.delete(handler); resolve(); } };
    listeners.add(handler);
    send('Page.navigate', { url: URL_UNDER_TEST });
  });

  await new Promise((r) => setTimeout(r, 800));
  await send('Runtime.evaluate', { expression: 'localStorage.clear()' });
  await new Promise((resolve) => {
    const handler = (msg) => { if (msg.method === 'Page.loadEventFired') { listeners.delete(handler); resolve(); } };
    listeners.add(handler);
    send('Page.reload', { ignoreCache: true });
  });
  await new Promise((r) => setTimeout(r, 600));
  await send('Runtime.evaluate', {
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 60 && !window.App; i += 1) await sleep(50);
      window.App.enterProject('proj_demo_01');
      await sleep(80);
      document.getElementById('eval-input').value = 'Need a quick Python script to scrape 50 sites by tomorrow, fixed $30. Also handling messy PDFs is required.';
      await window.App.runEvaluate();
      await sleep(80);
      await window.App.chooseDecision('depends');
      await sleep(160);
      return true;
    })()`,
    awaitPromise: true,
    returnByValue: true,
    timeout: 60000
  });

  const metrics = await send('Page.getLayoutMetrics');
  const contentHeight = Math.min(Math.max(metrics.cssContentSize.height, 844), 5000);
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: WIDTH, height: contentHeight, scale: 1 }
  });
  writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('saved ' + OUT);
  ws.close();
}

main().catch((err) => { console.error(err); process.exitCode = 1; });