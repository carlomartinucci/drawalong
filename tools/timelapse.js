#!/usr/bin/env node
// node tools/timelapse.js <session> <out.mp4> [seconds=90]: the whole wall filling up, stroke after stroke, in the order they were drawn.
const fs = require('fs'), path = require('path'), os = require('os'), { spawn, execFileSync } = require('child_process'), chrome = require('../app/lib/chrome');
const [name, outArg, secs = 90] = process.argv.slice(2); if (!name || !outArg) { console.error('usage: node tools/timelapse.js <session> <out.mp4> [seconds]'); process.exit(1); }
const W = 1920, H = 1080, FPS = 25, N = secs * FPS, HOLD = 4 * FPS, out = path.resolve(outArg), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawalong-tl-'));
execFileSync('node', [path.join(__dirname, 'render.js'), name, '--export', path.join(tmp, 'wall.svg')], { stdio: 'ignore' });
const html = path.join(tmp, 'tl.html');
fs.writeFileSync(html, `<!doctype html><body style="margin:0;background:#faf5ea;display:flex;align-items:center;justify-content:center;width:${W}px;height:${H}px">${fs.readFileSync(path.join(tmp, 'wall.svg'), 'utf8').replace(/width="[\d.]+" height="[\d.]+"/, 'width="1880" height="1040" preserveAspectRatio="xMidYMid meet"')}</body>`);
(async () => {
  const c = await chrome('file://' + html, W, H, tmp); await new Promise(r => setTimeout(r, 1500));
  const P = await c.ev(`window.P=[...document.querySelectorAll('g[id] path,g[id] text')];P.forEach(p=>p.style.visibility='hidden');P.length`);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', 'pipe:0', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise(r => ff.on('close', r)); let shown = 0;
  for (let i = 0; i <= N + HOLD; i++) { const k = Math.min(P, Math.round(P * Math.min(1, i / N)));
    if (k > shown) { await c.ev(`for(let j=${shown};j<${k};j++)P[j].style.visibility='visible';0`); shown = k; }
    const s = await c.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 92 }); if (!ff.stdin.write(Buffer.from(s.data, 'base64'))) await new Promise(r => ff.stdin.once('drain', r)); }
  ff.stdin.end(); await done; await c.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log('wrote', out, P, 'paths');
})().catch(e => { console.error(e.message); process.exit(1); });
