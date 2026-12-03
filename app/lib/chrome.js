// Headless Google Chrome over the DevTools protocol (no dependencies): used by the renderer, the gallery snapshot and the tests.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const BIN = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
module.exports = async (url = 'about:blank', w = 1920, h = 1080, tmp = os.tmpdir()) => {
  if (!fs.existsSync(BIN)) throw new Error('Google Chrome not found at ' + BIN + ' (set CHROME=/path/to/chrome)');
  const prof = fs.mkdtempSync(path.join(tmp, 'drawalong-chrome-')), errs = [];
  const p = spawn(BIN, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${w},${h}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await new Promise((r, j) => { let b = ''; p.stderr.on('data', d => { b += d; const m = b.match(/127\.0\.0\.1:(\d+)\//); if (m) r(m[1]); }); p.on('exit', () => j(new Error('Chrome: ' + b))); setTimeout(() => j(new Error('Chrome did not start')), 30000); });
  const tg = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'), ws = new WebSocket(tg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const w8 = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { w8.get(d.id)(d); w8.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise((r, j) => { const n = ++id; w8.set(n, d => d.error ? j(new Error(d.error.message)) : r(d.result)); ws.send(JSON.stringify({ id: n, method, params })); });
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  if (url !== 'about:blank') { const loaded = new Promise(r => { const f = ws.onmessage; ws.onmessage = m => { f(m); if (JSON.parse(m.data).method === 'Page.loadEventFired') r(); }; }); await cmd('Page.navigate', { url }); await Promise.race([loaded, new Promise(r => setTimeout(r, 10000))]); }
  return {
    cmd, errs,
    ev: async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; },
    shot: async (f, o = {}) => fs.writeFileSync(f, Buffer.from((await cmd('Page.captureScreenshot', o)).data, 'base64')),
    key: async k => { const c = k === ' ' ? 'Space' : 'Key' + k.toUpperCase(); await cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: c, text: k }); await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: c }); },
    close: async () => { const g = new Promise(r => p.on('exit', r)); cmd('Browser.close').catch(() => {}); await Promise.race([g, new Promise(r => setTimeout(r, 3000))]); p.kill('SIGKILL'); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} },
  };
};
