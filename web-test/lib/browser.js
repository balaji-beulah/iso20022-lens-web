// Drives headless Edge or Chrome over the DevTools protocol (no extra packages; needs Node 22+ for WebSocket).
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ].filter(Boolean);
  return candidates.find(c => fs.existsSync(c));
}

async function openPage(url, opts = {}) {
  const { width = 1200, height = 900, scale = 1, dark, reduce, permissions = true } = opts;
  const browser = findBrowser();
  if (!browser) throw new Error('No Edge or Chrome found (set BROWSER_PATH)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-'));
  const port = 9300 + Math.floor(Math.random() * 600);
  const proc = spawn(browser, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let tab;
  for (let i = 0; i < 80 && !tab; i++) {
    try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch { /* not up yet */ }
    if (!tab) await new Promise(r => setTimeout(r, 250));
  }
  if (!tab) { proc.kill(); throw new Error('browser did not start'); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const logs = [];
  const requests = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type.toUpperCase() + ' ' + m.params.args.map(a => a.value ?? a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) logs.push('LOG ' + m.params.entry.level + ' ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    else if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable'); await send('DOM.enable');
  if (permissions) { try { await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(url).origin }); } catch { /* optional */ } }
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 600 });
  const feats = [];
  if (dark !== undefined) feats.push({ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' });
  if (reduce) feats.push({ name: 'prefers-reduced-motion', value: 'reduce' });
  if (feats.length) await send('Emulation.setEmulatedMedia', { features: feats });

  const page = {
    logs, requests, send,
    async goto(u, settle = 700) { await send('Page.navigate', { url: u }); await page.wait(settle); },
    async reload(settle = 700) { await send('Page.reload'); await page.wait(settle); },
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) + '\n  in: ' + expr.slice(0, 160));
      return r.result.result.value;
    },
    async waitFor(expr, timeout = 8000, what = expr) {
      const end = Date.now() + timeout;
      while (Date.now() < end) { try { if (await page.eval(`!!(${expr})`)) return true; } catch { /* page may be loading */ } await page.wait(60); }
      throw new Error('timed out waiting for: ' + what);
    },
    wait: ms => new Promise(r => setTimeout(r, ms)),
    async click(sel) { await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no element ${sel.replace(/'/g, '')}'); e.click(); })()`); },
    async key(key, code, vk) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    },
    async shot(file, full) {
      let clip;
      if (full) { const m = await send('Page.getLayoutMetrics'); const c = m.result.cssContentSize; clip = { x: 0, y: 0, width: c.width, height: Math.min(c.height, 6000), scale: 1 }; }
      const r = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: !!full });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    },
    async setFile(selector, file) {
      const doc = await send('DOM.getDocument', { depth: 0 });
      const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector });
      await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [file] });
    },
    async close() {
      try { ws.close(); } catch { /* already closed */ }
      proc.kill();
      await new Promise(r => setTimeout(r, 300));
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* browser may still hold the folder */ }
    }
  };
  await page.goto(url);
  return page;
}

module.exports = { openPage, findBrowser };
