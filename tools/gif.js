#!/usr/bin/env node
// node tools/gif.js <session> <drawing id, e.g. d12> <out.gif> [--width 720]
// A GIF of one drawing being drawn, at real speed (no sound). The camera move onto the drawing is moved earlier so that
// the strokes are seen from the first one; the GIF stops before the next camera move. Drawing ids: node tools/stats.js <session>
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process'), { ROOT } = require('../app/lib/config'), { timeMap } = require('../app/lib/timemap');
const [name, id, outArg] = process.argv.slice(2), W = +(process.argv.includes('--width') ? process.argv[process.argv.indexOf('--width') + 1] : 720);
if (!name || !id || !outArg) { console.error('usage: node tools/gif.js <session> <drawing id> <out.gif>'); process.exit(1); }
const SDIR = path.resolve(process.env.DRAWALONG_SESSIONS || path.join(ROOT, 'sessions')), dir = fs.existsSync(path.join(SDIR, name)) ? path.join(SDIR, name) : path.resolve(name), out = path.resolve(outArg);
const ev = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
const d = ev.find(e => e.e === 'draw' && e.id === id); if (!d) { console.error('no drawing ' + id); process.exit(1); }
let st = ev.filter(e => e.e === 's' && e.draw === id); const b0 = Math.min(...st.map(e => e.batch)); st = st.filter(e => e.batch === b0); // the drawing, not the later additions
const t0 = Math.min(...st.map(e => e.t0)), t1 = Math.max(...st.map(e => e.t0 + e.dur)), cams = ev.filter(e => e.e === 'cam');
const c = cams.filter(e => Math.abs(e.t - d.t) < 1500)[0], next = Math.min(...cams.filter(e => c && e.t > c.t).map(e => e.t), t1 + 2000);
if (c) c.t = t0 - c.dur - 1200;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawalong-gif-')); fs.writeFileSync(path.join(tmp, 'events.jsonl'), ev.map(e => JSON.stringify(e)).join('\n') + '\n');
if (fs.existsSync(path.join(dir, 'audio'))) fs.symlinkSync(path.join(dir, 'audio'), path.join(tmp, 'audio'));
const size = f => { const p = path.join(dir, 'audio', f); return fs.existsSync(p) ? fs.statSync(p).size & ~1 : null; }, { M } = timeMap(ev, size);
const from = (M(t0) - 700) / 1000, to = (M(Math.min(t1 + 600, next - 150))) / 1000;
try {
  execFileSync('node', [path.join(__dirname, 'render.js'), tmp, path.join(tmp, 'g.mp4'), '--from', from.toFixed(2), '--to', to.toFixed(2)], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(tmp, 'g.mp4'), '-vf', `crop=1440:1080:240:0,fps=15,scale=${W}:-1:flags=lanczos,tpad=stop_mode=clone:stop_duration=3,split[a][b];[a]palettegen=max_colors=32[p];[b][p]paletteuse=dither=none`, out]);
  console.log(`wrote ${out} (${id} "${d.about}", ${from.toFixed(1)}-${to.toFixed(1)} s)`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
