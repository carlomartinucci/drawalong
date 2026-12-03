#!/usr/bin/env node
// Video of a session, in sync with the voice:   node tools/render.js <session> <out.mp4> [--fps 25] [--from s --to s] [--no-remap]
// The whole wall as one picture:               node tools/render.js <session> --export <out.svg>   (also writes the .png)
// <session> is a folder name in sessions/ or a path to a session folder.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), I = require('../app/public/ink.js'), chrome = require('../app/lib/chrome'), { timeMap, remap } = require('../app/lib/timemap'), { ROOT } = require('../app/lib/config');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const name = process.argv[2]; if (!name) { console.error('usage: node tools/render.js <session> <out.mp4> | --export <out.svg>'); process.exit(1); }
const SDIR = path.resolve(process.env.DRAWALONG_SESSIONS || path.join(ROOT, 'sessions'));
const dir = fs.existsSync(path.join(SDIR, name)) ? path.join(SDIR, name) : path.resolve(name);
let evs = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
// one temporary folder per run: two renders of the same session in parallel used to delete each other's audio (2 Dec 2026)
const tmp = path.join(dir, 'tmp', 'run-' + process.pid); fs.mkdirSync(tmp, { recursive: true });
function svg() {
  const D = new Map(); for (const e of evs) { if (e.e === 'draw') D.set(e.id, { ...e, s: [] }); else if (e.e === 's') D.get(e.draw)?.s.push(e); else if (e.e === 'undo') { if (e.batch == null) D.delete(e.draw); else { const d = D.get(e.draw); if (d) d.s = d.s.filter(s => s.batch !== e.batch); } } }
  const a = [...D.values()]; if (!a.length) throw new Error('no drawings in this session'); const x0 = Math.min(...a.map(d => d.x)) - 80, y0 = Math.min(...a.map(d => d.y)) - 80, x1 = Math.max(...a.map(d => d.x + d.w)) + 80, y1 = Math.max(...a.map(d => d.y + d.h)) + 80; const P = s => s.map(q => 'M' + q.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')).join('');
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" width="${x1 - x0}" height="${y1 - y0}"><rect x="${x0}" y="${y0}" width="100%" height="100%" fill="${I.PAPER}"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">\n`;
  for (const d of a) { o += `<g id="${d.id}"><title>${d.about.replace(/[<&]/g, '')}</title>`; for (const s of d.s) { const c = s.c === 'a' ? I.ACC : I.INK; if (s.txt != null) { o += `<text x="${d.x + s.x}" y="${d.y + s.y}" font-size="${s.size}" font-family='Chalkboard SE, Marker Felt, cursive' fill="${c}">${s.txt.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`; continue; } try { const b = I.build(s, s.abs ? { x: 0, y: 0 } : d); o += `<path stroke="${c}" stroke-width="${I.LW}" d="${P(b.main)}"/><path stroke="${c}" stroke-width="${I.LW * .72}" d="${P(b.second)}"/>` + (b.hatch.length ? `<path stroke="${c}" opacity=".8" stroke-width="${I.LW * .62}" d="${P(b.hatch)}"/>` : ''); } catch {} } o += '</g>\n'; } return { s: o + '</g></svg>', w: x1 - x0, h: y1 - y0 };
}
(async () => {
  if (arg('export')) {
    const o = path.resolve(arg('export')), { s, w, h } = svg(); fs.writeFileSync(o, s); const k = Math.min(2, 8000 / w, 8000 / h), W = Math.round(w * k), H = Math.round(h * k); const c = await chrome('about:blank', 800, 600, tmp);
    const b = await c.ev(`(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}';await i.decode();const v=document.createElement('canvas');v.width=${W};v.height=${H};v.getContext('2d').drawImage(i,0,0,${W},${H});return v.toDataURL('image/png').split(',')[1]})()`);
    fs.writeFileSync(o.replace(/\.svg$/, '') + '.png', Buffer.from(b, 'base64')); await c.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log('wrote', o, 'and the .png'); return;
  }
  const out = path.resolve(process.argv[3] || 'drawalong.mp4'), fps = +arg('fps', 25);
  // audio: segments laid end to end on one track; event times moved onto that track
  const size = f => { const p = path.join(dir, 'audio', f); return fs.existsSync(p) ? fs.statSync(p).size & ~1 : null; };
  const { M, layout, worst } = timeMap(evs, size);
  if (!process.argv.includes('--no-remap')) { evs = remap(evs, M); if (worst < .97) console.log(`audio lost while recording (worst ${Math.round(worst * 100)}% of real time): drawings re-aligned on the continuous audio`); }
  const raw = path.join(tmp, 'all.pcm'), fd = fs.openSync(raw, 'w'); let pos = 0; const Z = Buffer.alloc(1 << 20);
  const padTo = ms => { let n = Math.round(ms * 16) * 2 - pos; while (n > 0) { const k = Math.min(n, Z.length); fs.writeSync(fd, Z, 0, k); pos += k; n -= k; } };
  for (const s of layout) { padTo(s.at); const B = fs.openSync(path.join(dir, 'audio', s.file), 'r'), b = Buffer.alloc(1 << 20); let o = 0, k; while ((k = fs.readSync(B, b, 0, b.length, o)) > 0) { fs.writeSync(fd, b, 0, k & ~1); o += k; pos += k & ~1; } fs.closeSync(B); }
  fs.closeSync(fd);
  const last = Math.max(...evs.map(e => e.e === 's' ? e.t0 + e.dur : e.t || 0)), from = +arg('from', 0) * 1000, to = arg('to') ? +arg('to') * 1000 : last + 500;
  const c = await chrome('about:blank', 1920, 1080, tmp); const js = f => fs.readFileSync(path.join(ROOT, 'app/public', f), 'utf8'); await c.ev(js('ink.js') + ';0'); await c.ev(js('view.js') + ';0');
  const vis = evs.filter(e => ['draw', 's', 'cam', 'undo'].includes(e.e)); await c.ev(`(()=>{document.documentElement.innerHTML='<body></body>';const v=document.createElement('canvas');v.width=1920;v.height=1080;window.V=new View(v);window.E=[];window.F=(a,b)=>{if(a!==null&&!V.active(a,b))return null;V.draw(b);return new Promise(r=>v.toBlob(x=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(x)},'image/jpeg',.93))};})()`);
  for (let i = 0; i < vis.length; i += 200) await c.ev(`(${JSON.stringify(vis.slice(i, i + 200))}).forEach(e=>V.add(e)),V.busyAll=V.busy.length,0`);
  await c.ev(`V.active=function(a,b){for(const x of this.busy)if(x[0]<=b&&x[1]>=a)return true;return false},0`);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0', '-f', 's16le', '-ar', '16000', '-ac', '1', '-ss', String(from / 1000), '-i', raw, '-af', 'apad', '-t', String((to - from) / 1000), '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise(r => ff.on('close', r)); let buf = null, prev = null, n = 0, r = 0; const N = Math.ceil((to - from) / 1000 * fps), t0 = Date.now();
  for (let i = 0; i < N; i++) { const t = from + i * 1000 / fps, b = await c.ev(`F(${prev},${t})`); if (b) { buf = Buffer.from(b, 'base64'); r++; } prev = t; if (!ff.stdin.write(buf)) await new Promise(k => ff.stdin.once('drain', k)); if (++n % 1000 === 0) console.log(`${n}/${N} frames (${r} drawn) ${Math.round((Date.now() - t0) / 1000)} s`); }
  ff.stdin.end(); const code = await done; console.log(`ffmpeg exit ${code}; ${N} frames, ${r} drawn, ${Math.round((Date.now() - t0) / 1000)} s -> ${out}`); await c.close(); fs.rmSync(tmp, { recursive: true, force: true });
})().catch(e => { console.error(e.message || e); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} process.exit(1); });
