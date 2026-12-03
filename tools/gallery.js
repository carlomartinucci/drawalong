#!/usr/bin/env node
// node tools/gallery.js [out.png] [--talk-only]: all ready-made elements grouped by outline section.
// Writes talk/gallery.html (open it in a browser) and, if given, a PNG snapshot of the whole page (to review the drawings).
const fs = require('fs'), path = require('path'), C = require('../app/lib/config'), { html } = require('../app/lib/gallery'), chrome = require('../app/lib/chrome');
const out = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : null, cfg = C.load();
const dirs = process.argv.includes('--talk-only') ? [path.join(C.TALK, 'assets')] : C.assetDirs(cfg), A = [];
for (const d of dirs) if (fs.existsSync(d)) for (const f of fs.readdirSync(d).sort()) if (f.endsWith('.json')) try { A.push(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))); } catch {}
const ol = path.join(C.TALK, 'outline.md'), titles = fs.existsSync(ol) ? fs.readFileSync(ol, 'utf8').split('\n').filter(l => /^#{1,3} /.test(l)).map(l => l.replace(/^#+ /, '').trim()) : [];
fs.mkdirSync(C.TALK, { recursive: true }); const page = path.join(C.TALK, 'gallery.html'); fs.writeFileSync(page, html(A, titles.map(C.slug), titles)); console.log('wrote', page, A.length, 'elements');
(async () => { if (!out) return; const c = await chrome('file://' + page, 1700, 1000); await new Promise(r => setTimeout(r, 1200)); const H = await c.ev('document.documentElement.scrollHeight');
  await c.cmd('Emulation.setDeviceMetricsOverride', { width: 1700, height: Math.min(H, 16000), deviceScaleFactor: 1, mobile: false }); await new Promise(r => setTimeout(r, 400)); await c.shot(out); await c.close(); console.log('wrote', out); })().catch(e => { console.error(e.message); process.exit(1); });
