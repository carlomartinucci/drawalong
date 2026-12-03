#!/usr/bin/env node
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const I = require('./public/ink.js'), { Audio, devices } = require('./lib/audio'), { Stt } = require('./lib/stt'), { Director } = require('./lib/director'), C = require('./lib/config');
const CFG = C.load();
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const APP = __dirname, PORT = +arg('port', 4747), FILE = arg('file'), SDIR = path.resolve(process.env.DRAWALONG_SESSIONS || path.join(C.ROOT, 'sessions'));
fs.mkdirSync(SDIR, { recursive: true });
let dir = arg('resume'); if (dir === true && typeof arg('session') === 'string') dir = arg('session'); if (dir === true) dir = fs.readdirSync(SDIR).filter(x => fs.existsSync(path.join(SDIR, x, 'events.jsonl'))).sort((a, b) => fs.statSync(path.join(SDIR, a, 'events.jsonl')).mtimeMs - fs.statSync(path.join(SDIR, b, 'events.jsonl')).mtimeMs).pop();
const resume = !!dir; const D8 = new Date(), pad = n => String(n).padStart(2, '0');
dir = path.resolve(SDIR, dir || arg('session') || `${D8.getFullYear()}-${pad(D8.getMonth() + 1)}-${pad(D8.getDate())}-${pad(D8.getHours())}${pad(D8.getMinutes())}${pad(D8.getSeconds())}`); fs.mkdirSync(dir, { recursive: true });
const EV = path.join(dir, 'events.jsonl'); if (!resume && fs.existsSync(EV)) { console.error('this session already exists: use --resume ' + path.basename(dir)); process.exit(2); }
let events = [], T0 = Date.now();
if (resume && fs.existsSync(EV)) { const raw = fs.readFileSync(EV, 'utf8'); if (raw && !raw.endsWith('\n')) fs.appendFileSync(EV, '\n'); for (const l of raw.split('\n')) if (l) try { events.push(JSON.parse(l)); } catch {} const s = events.find(e => e.e === 'start'); if (s) T0 = s.wall; }
const efd = fs.openSync(EV, 'a'), now = () => Date.now() - T0, clients = new Set();
function emit(e) { if (e.t == null) e.t = Math.round(now()); if (e.e !== 'sync') events.push(e); try { fs.writeSync(efd, JSON.stringify(e) + '\n'); } catch (x) { errs.disk = 'DISK: ' + x.message; } for (const c of clients) if (c.all || VIS.has(e.e)) c.send('ev', e); }
const VIS = new Set(['draw', 's', 'cam', 'undo']), errs = {};
const log = m => { console.log(new Date().toTimeString().slice(0, 8), m); emit({ e: 'log', m }); };
const fail = k => m => { if (m && errs[k] !== m) log('WARNING ' + m); errs[k] = m; };
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
// ready-made elements
const assets = {}; for (const ad of C.assetDirs(CFG)) try { for (const f of fs.readdirSync(ad)) if (f.endsWith('.json')) try { const a = JSON.parse(read(path.join(ad, f))); for (const d of a.strokes.map(x => x.d || x)) I.parse(d); if (a.id && !a.bbox && a.w) a.bbox = [0, 0, a.w, a.h]; if (a.id && a.bbox) assets[a.id] = a; } catch (e) { console.log('element dropped', f, e.message); } } catch {}
// outline: talk/outline.md, one section per # heading; the ready-made elements of each section (asset "sec" = section slug) are listed under it
const outline = read(path.join(C.TALK, 'outline.md')).replace(/^---[\s\S]*?\n---\n/, '').trim(), secs = outline.split('\n').filter(l => /^#{1,3} /.test(l)).map(l => l.replace(/^#+ /, '').trim()); let k = 0;
const bySec = {}; for (const a of Object.values(assets)) (bySec[a.sec] ||= []).push(a.id);
const outNum = outline.replace(/^#{1,3} (.*)$/gm, (m, a) => { const r = bySec[C.slug(a)]; return `[${++k}] ${a.trim()}` + (r ? `\n- ready-made for this section: ${r.join(', ')}` : ''); }).replace(/^(\s*)-\s+draw:\s*/gm, '$1- planned image: ');
const system = C.prompt(CFG, read(path.join(APP, 'prompt.md'))) + (Object.keys(assets).length ? '\nREADY-MADE ELEMENTS (id: what it is, width x height; full scenes are 400x300). The outline says which belong to each section.\n' + Object.values(assets).map(a => `${a.id}: ${a.desc}, ${Math.round(a.bbox[2] - a.bbox[0])}x${Math.round(a.bbox[3] - a.bbox[1])}`).join('\n') : '') + (outline ? '\n\nOUTLINE OF THE TALK (background from the speaker; draw only what has actually been said)\n' + outNum : '');
// state
const S = { page: 0, slot: 0, n: 0, sid: 0, q: 0, camT: 0, rest: true, pano: false, theme: '', at: 0, paused: false, recoff: false, lat: null, batch: 0 }, draws = new Map(); const run = require('./lib/pids')(PORT, log); let pend = [], recent = [], lastDrawEnd = -1e9, undoable = [];
for (const e of events) { // rebuilt for --resume
  if (e.e === 'draw') { draws.set(e.id, { ...e, box: null, str: [] }); S.n = Math.max(S.n, +e.id.slice(1)); S.page = e.page; S.slot = e.slot + e.span; undoable.push({ draw: e.id }); }
  else if (e.e === 's') { S.sid = Math.max(S.sid, e.sid); S.batch = Math.max(S.batch, e.batch || 0); S.q = Math.max(S.q, e.t0 + e.dur); const d = draws.get(e.draw); if (d) { d.str.push(e.txt != null ? 'txt ' + e.txt : e.d); grow(d, e); if (e.add && undoable.at(-1)?.batch !== e.batch) undoable.push({ draw: e.draw, batch: e.batch }); } }
  else if (e.e === 'undo') { if (e.batch == null) draws.delete(e.draw); undoable = undoable.filter(u => !(u.draw === e.draw && u.batch === e.batch)); } else if (e.e === 'cam') S.camT = Math.max(S.camT, e.t); else if (e.e === 'page') { S.page = e.page; S.slot = 0; S.theme = e.theme; } else if (e.e === 'tr') { if (!e.paused) recent.push(e); } else if (e.e === 'pause') S.paused = e.on; else if (e.e === 'rec') S.recoff = !e.on; else if (e.e === 'at') S.at = e.at;
} recent = recent.slice(-12); lastDrawEnd = S.q || -1e9; S.q = Math.min(S.q, now());
function grow(d, e) { if (e.abs) return; let b; if (e.txt != null) b = [e.x, e.y - e.size, e.x + e.size * .6 * e.txt.length, e.y]; else try { b = I.bbox(I.tf(I.parse(e.d), e.tf)); } catch { return; } d.box = d.box ? [Math.min(d.box[0], b[0]), Math.min(d.box[1], b[1]), Math.max(d.box[2], b[2]), Math.max(d.box[3], b[3])] : b; }
function cam(r, t, dur) { t = Math.max(t, S.camT + 1); S.camT = t; emit({ e: 'cam', t: Math.round(t), cx: Math.round(r.cx), cy: Math.round(r.cy), w: Math.round(r.w), dur }); }
const rectCam = (x0, y0, x1, y1, m, min) => ({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: Math.max(min, x1 - x0 + 2 * m, (y1 - y0 + 2 * m) * 16 / 9) });
const pageDraws = p => [...draws.values()].filter(d => d.page === p);
function restCam() { const a = pageDraws(S.page); if (!a.length) return; const r = rectCam(Math.min(...a.map(d => d.x)), Math.min(...a.map(d => d.y)), Math.max(...a.map(d => d.x + d.w)), Math.max(...a.map(d => d.y + d.h)), 55, 690), p = I.pagePos(S.page); r.cx = Math.max(r.cx, p.x - 70 + r.w / 2); r.cy = Math.max(r.cy, p.y - 70 + r.w * 9 / 32); cam(r, now(), 1800); S.rest = true; }
function panoCam() { const a = [...draws.values()]; if (!a.length) return; cam(rectCam(Math.min(...a.map(d => d.x)), Math.min(...a.map(d => d.y)), Math.max(...a.map(d => d.x + d.w)), Math.max(...a.map(d => d.y + d.h)), 80, 690), now(), 2600); }
const slotCam = d => ({ cx: d.x + d.w / 2, cy: d.y + d.h / 2, w: d.w > 400 ? 930 : 590 });
// executing the model's lines
let cur = null; // {d, n, batch, add}
function newPage(theme) { if (pageDraws(S.page).length || S.slot) { S.page++; } S.slot = 0; S.theme = theme || ''; emit({ e: 'page', page: S.page, theme: S.theme }); }
const num = (v, d, a, b) => { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
function stroke(e, L) {
  if (cur.n >= 44) return; const back = S.q - now(), sp = back > 9000 ? 2.2 : back > 5000 ? 1.5 : 1, dur = e.txt != null ? 250 + 200 * e.txt.length : Math.max(110, Math.min(2200, L / .52)) / sp, t0 = Math.max(now() + 30, S.q + 70 / sp, cur.start || 0);
  const ev = { e: 's', t: Math.round(now()), t0: Math.round(t0), dur: Math.round(dur), sid: ++S.sid, draw: cur.d.id, batch: cur.batch, ...(cur.add ? { add: 1 } : {}), ...e }; emit(ev); S.q = t0 + dur; cur.n++; grow(cur.d, ev); cur.d.str.push(e.txt != null ? 'txt ' + e.txt : e.d); lastDrawEnd = S.q;
  if (cur.n === 1 && !cur.add) { S.lat = +((t0 - turnA1) / 1000).toFixed(1); emit({ e: 'lat', draw: cur.d.id, t0: Math.round(t0), a1: turnA1, ms: Math.round(t0 - turnA1) }); } if (cur.n === 1 && cur.add) undoable.push({ draw: cur.d.id, batch: cur.batch });
}
function path_(d, o, tf, c, hatch) { let b, L; if (typeof d !== 'string' || d.length > 1500) return; try { const p = I.tf(I.parse(d), tf); b = I.bbox(p); L = I.len(p) + (hatch ? I.len(I.hatch(p)) : 0); } catch (e) { log('stroke dropped: ' + d.slice(0, 50)); return; } const W = cur.d.w, H = cur.d.h; if (b[0] < -25 || b[1] < -25 || b[2] > W + 25 || b[3] > H + 25) { log(`stroke outside its box dropped (${b.map(Math.round)})`); return; } if (L > 9000) return; stroke({ d, ...(tf ? { tf } : {}), ...(c === 'a' || c === 'accent' ? { c: 'a' } : {}), ...(hatch ? { hatch: 1 } : {}) }, L); }
function exec(o) {
  if (dropTurn) return;
  if (o.page !== undefined && o.draw === undefined) { if (pageDraws(S.page).length && S.slot >= 5) newPage(String(o.page).slice(0, 60)); return; }
  if (o.draw !== undefined) {
    if (onlyAdd || opened) { dropTurn = true; log('new drawing too early: dropped'); return; } opened = now();
    const span = o.wide ? 2 : 1; let sl = S.slot; if (span === 2 && sl % 3 === 2) sl++; if (sl + span > 6) { newPage(S.theme); sl = 0; }
    const r = I.slotRect(S.page, sl, span), id = 'd' + (++S.n), d = { id, page: S.page, slot: sl, span, ...r, about: String(o.draw).slice(0, 80) }; S.slot = sl + span;
    const t = Math.max(now(), S.q + (S.q > now() ? 900 : 0)); emit({ e: 'draw', ...d }); draws.set(id, { ...d, box: null, str: [] }); undoable.push({ draw: id }); cam(slotCam(d), t, 1300); S.rest = S.pano = S.autoPano = false; cur = { d: draws.get(id), n: 0, batch: ++S.batch, start: t + 450 }; made++; return;
  }
  if (o.add !== undefined) { const d = draws.get(o.add); if (!d || Math.abs(d.page - S.page) > 1) { cur = null; log('add to a missing drawing'); return; } const t = Math.max(now(), S.q + 300); cam(slotCam(d), t, 1300); S.rest = S.pano = S.autoPano = false; cur = { d, n: 0, batch: ++S.batch, add: true, start: t + 700 }; made++; return; }
  if (o.at !== undefined && secs[o.at - 1] && o.at !== S.at) { S.at = o.at; emit({ e: 'at', at: o.at }); }
  if (o.end !== undefined) { emit({ e: 'end', draw: cur?.d.id, quote: String(o.end), n: cur?.n }); return; }
  if (o.wait !== undefined || !cur) return;
  if (o.link) { const [a, b] = o.link.map(x => draws.get(x)); if (a && b && a !== b && a.page === b.page) link(a, b); return; }
  if (o.use !== undefined) { const a = assets[o.use]; if (!a) { log('missing element: ' + o.use); return; } const [x0, y0, x1, y1] = a.bbox, w = x1 - x0, h = y1 - y0; let s = num(o.h, 180, 20, 300) / h; s = Math.min(s, (cur.d.w - 6) / w); const x = num(o.x, 20, 0, Math.max(0, cur.d.w - w * s)), y = num(o.y, 40, 0, Math.max(0, cur.d.h - h * s)); for (const st of a.strokes) path_(st.d || st, o, { x: +(x - x0 * s).toFixed(1), y: +(y - y0 * s).toFixed(1), s: +s.toFixed(3), ...(o.flip ? { fx: 1, w: x0 + x1 } : {}) }, o.c || st.c, st.hatch); return; }
  if (o.txt !== undefined) { const t = String(o.txt).slice(0, 14); if (!TXT.test(t.trim())) { log('text dropped: ' + t); return; } const size = num(o.size, 56, 30, 120); stroke({ txt: t, x: num(o.x, 180, 0, cur.d.w - size * .55 * t.length), y: num(o.y, 80, size * .8, cur.d.h), size, ...(o.c === 'a' ? { c: 'a' } : {}) }, 0); return; }
  if (o.d !== undefined) path_(o.d, o, null, o.c, o.hatch);
}
function link(a, b) { const ca = [a.x + a.w / 2, a.y + a.h / 2], cb = [b.x + b.w / 2, b.y + b.h / 2], dx = cb[0] - ca[0], dy = cb[1] - ca[1]; if (Math.abs(dx) > 660 || (Math.abs(dx) > 50 && Math.abs(dy) > 50)) { log('arrow dropped: boxes not adjacent'); return; } const h = Math.abs(dx) > 50, s = Math.sign(h ? dx : dy), A = h ? [s > 0 ? a.x + a.w - 12 : a.x + 12, ca[1]] : [ca[0], s > 0 ? a.y + a.h : a.y], B = h ? [s > 0 ? b.x + 12 : b.x + b.w - 12, cb[1]] : [cb[0], s > 0 ? b.y : b.y + b.h]; const n = h ? `${A[0]} ${A[1]} Q ${(A[0] + B[0]) / 2} ${A[1] - 16} ${B[0]} ${B[1]}` : `${A[0]} ${A[1]} Q ${A[0] + 14} ${(A[1] + B[1]) / 2} ${B[0]} ${B[1]}`; const k = h ? `M${B[0] - s * 16} ${B[1] - 13} L${B[0]} ${B[1]} L${B[0] - s * 16} ${B[1] + 11}` : `M${B[0] - 12} ${B[1] - s * 16} L${B[0]} ${B[1]} L${B[0] + 12} ${B[1] - s * 16}`; stroke({ abs: 1, d: `M${n} ${k}`, c: 'a' }, 120); }
// turns
const TXT = C.textRe(CFG);
const GAP = +arg('gap', 32) * 1000; let lastOpen = -1e9, lastAny = -1e9, onlyAdd = false;
for (const d of draws.values()) lastOpen = Math.max(lastOpen, d.t); lastAny = lastOpen;
let turnA1 = 0, made = 0, opened = 0, dropTurn = false, force = false, nextAt = 0, backoff = 0, busy = false;
const cwd = path.join(dir, 'cwd'); fs.mkdirSync(cwd, { recursive: true });
const dirc = new Director({ pids: run, env: process.env.CLAUDE_TEST_PROXY ? { HTTPS_PROXY: process.env.CLAUDE_TEST_PROXY, HTTP_PROXY: process.env.CLAUDE_TEST_PROXY } : {}, system, cwd, model: arg('model', CFG.model), effort: arg('effort', CFG.effort), maxTurns: +arg('max-turns', 40), timeout: +arg('turn-timeout', 40) * 1000, log, onRestart: () => { if (cur) { const u = undoable.at(-1); if (u && u.draw === cur.d.id && (u.batch == null) === !cur.add) undo(); } cur = null; made = opened = 0; dropTurn = false; }, onLine: o => { try { exec(o); } catch (e) { log('riga scartata: ' + e.message); } } });
const mmss = t => `${Math.floor(t / 60000)}:${pad(Math.floor(t / 1000) % 60)}`;
function message(took, fresh, f) { const cut = took.length ? took.at(-1).a1 - 11000 : 0, text = took.filter(p => p.a1 >= cut).map(p => p.text).join(' '), old = took.filter(p => p.a1 < cut).map(p => p.text).join(' ');
  const P = pageDraws(S.page), n5 = [...draws.values()].filter(d => d.t > now() - 180000).length, total = draws.size; let m = `[${mmss(now())}]`;
  if (fresh && (total || recent.length > 1)) { m += ` You are taking over mid-talk. Earlier speech: "${recent.slice(0, -1).map(r => r.text).join(' ').slice(-1600)}"\nDrawings already on the wall: ${[...draws.values()].slice(-40).map(d => d.id + ' ' + d.about).join('; ') || 'none'}.\n`; for (const d of P.slice(-2)) m += `Strokes of ${d.id}: ${d.str.join(' | ').slice(0, 1400)}\n`; }
  m += `\nPage ${S.page + 1}${S.theme ? ' "' + S.theme + '"' : ''}, ${Math.min(6, S.slot)}/6 boxes used: ${P.map(d => `${d.id} "${d.about}" [${(d.box || []).map(Math.round)}]`).join('; ') || 'empty'}. Last drawing ${total ? Math.max(0, Math.round((now() - lastDrawEnd) / 1000)) + ' s ago' : 'never'}; ${n5} in the last 3 minutes.${secs.length ? ` Outline: probably section ${S.at || 1} (${secs[(S.at || 1) - 1]}).` : ''}${old ? `\nEARLIER, already past (context): "${old}"` : ''}\nNEW SPEECH: "${text || '(none)'}"`;
  if (onlyAdd) { const L = [...draws.values()].at(-1), na = new Set(events.filter(e => e.e === 's' && e.add && e.draw === L.id).map(e => e.batch)).size; m += '\nNo new drawing is possible now (pace limit): answer with add, or with wait.' + (now() - lastDrawEnd > 10000 && na < 1 ? ` It is a good moment to let ${L.id} (or another drawing of this page) grow: if the new speech says anything that its characters could react to or act out, add it in the free space.` : ''); } else if (P.length > 1 && !f) m += '\nIf you draw and it answers, continues or contrasts a neighbouring drawing, include a link.'; if (onlyAdd) ;  else if (f) m += '\nThe speaker asks for a drawing NOW: draw the best idea of the recent speech, do not wait.'; else if (now() - lastDrawEnd > 40000 && total) m += '\nThe wall has been still for a while: if there is any idea worth an image in what you have heard, draw it now.'; return m;
}
async function tick() {
  if (busy || S.paused || Date.now() < backoff) return; const text = pend.map(p => p.text).join(' '), words = text.split(/\s+/).filter(Boolean).length;
  if (!force && (words < 9 || now() < nextAt || now() < lastDrawEnd - 2500 || now() < lastAny + 9000)) return; onlyAdd = !force && now() < lastOpen + GAP; if (onlyAdd && !draws.size) return; if (force && !text && !recent.length) { force = false; return; }
  const f = force; force = false; const took = pend; pend = []; busy = true; turnA1 = took.length ? took.at(-1).a1 : now(); made = 0; opened = 0; dropTurn = false; cur = null; const n0 = S.sid, q0 = undoable.length;
  const fresh = dirc.fresh, r = await dirc.turn(message(took, fresh, f)); busy = false; S.wms = r.ms;
  if (made) lastAny = now() - r.ms; if (opened) lastOpen = opened;
  if (r.ok) { fail('claude')(null); delete errs.internal; fails = 0; emit({ e: 'turn', made, first: r.first, ms: r.ms, words, usage: r.usage && { in: r.usage.input_tokens, cr: r.usage.cache_read_input_tokens, cw: r.usage.cache_creation_input_tokens, out: r.usage.output_tokens }, cost: r.cost }); nextAt = made ? Math.max(now(), S.q - 1500) : now() + 2500; if (cur && cur.n === 0 && !cur.add) undo(); }
  else { fails++; if (r.err !== 'aborted') fail('claude')(`Claude: ${r.err} (attempt ${fails})`); if (cur && !cur.add && cur.n < 4 && undoable.at(-1)?.draw === cur.d.id) undo(); else if (!made && !S.paused) pend = took.filter(p => p.a1 > now() - 45000).concat(pend); backoff = Date.now() + Math.min(8000, 1000 * fails); }
  cur = null;
} let fails = 0;
function undo() { const u = undoable.pop(); if (!u) return; const d = draws.get(u.draw); emit({ e: 'undo', ...u }); if (u.batch == null) { draws.delete(u.draw); undoable = undoable.filter(x => x.draw !== u.draw); if (d && d.page === S.page && d.slot + d.span === S.slot) S.slot = d.slot; } if (cur && cur.d.id === u.draw) { dropTurn = true; } S.q = Math.min(S.q, now()); lastDrawEnd = S.q; }
const audio = new Audio({ pids: run, dir: path.join(dir, 'audio'), now, log, ev: emit, onFail: fail('audio'), onWarn: fail('rate'), onBlock: (pcm, a0, a1) => stt.push(pcm, Math.round(a0), Math.round(a1)), onEnd: () => finish() });
const stt = new Stt({ pids: run, port: PORT + 1, log, lang: CFG.language, vocab: read(path.join(C.TALK, 'vocab.txt')).trim(), onFail: fail('stt'), onText: (text, a0, a1) => { lastSpeech = now(); const off = S.paused || (a1 > pause0 && a0 < pause1 - 150), e = { e: 'tr', a0, a1, text, paused: off || undefined }; emit(e); if (off) return; recent.push(e); recent = recent.slice(-12); pend.push(e); if (pend.length > 40) pend = pend.slice(-40); tick(); } });
setInterval(() => { tick(); if (!S.rest && !busy && now() > S.q + 3500) restCam(); if (S.rest && !S.autoPano && !S.pano && new Set([...draws.values()].map(d => d.page)).size > 1 && now() > S.q + 60000) { S.autoPano = true; panoCam(); } if (S.pano) { /* stays wide */ } }, 250);
async function finish() { const end = Date.now() + 60000; await new Promise(r => setTimeout(r, 1500)); while (Date.now() < end && (stt.busy || busy || (pend.length && fails < 2 && pend.map(p => p.text).join(' ').split(' ').length >= 9) || now() < S.q + 500)) await new Promise(r => setTimeout(r, 200)); S.rest = true; panoCam(); await new Promise(r => setTimeout(r, 6500)); quit(); }
let pause0 = S.paused ? 0 : Infinity, pause1 = Infinity;
const firstSeg = () => events.find(e => e.e === 'seg')?.t; function source() { if (FILE) { const s = firstSeg(); audio.file_(path.resolve(FILE), +arg('from', 0) + (s == null ? 0 : (now() - s) / 1000)); } else audio.mic(typeof arg('device') === 'string' ? arg('device') : CFG.device || undefined); }
const ACT = {
  pause() { audio.vad.flush(); S.paused = !S.paused; force = false; if (S.paused) { pend = []; pause0 = now(); pause1 = Infinity; } else { pause1 = now(); recent = recent.slice(-6); } emit({ e: 'pause', on: S.paused }); log(S.paused ? 'model paused' : 'model listening'); },
  rec() { S.recoff = !S.recoff; emit({ e: 'rec', on: !S.recoff }); if (S.recoff) { audio.stop(); fail('audio')(null); } else source(); log(S.recoff ? 'recording stopped' : 'recording resumed'); },
  undo, now() { if (S.paused) return; audio.vad.flush(); setTimeout(() => { if (!S.paused) { force = true; tick(); } }, 1300); log('draw now'); },
  pano() { S.pano = !S.pano; if (S.pano) panoCam(); else restCam(); }, page() { newPage(''); log('new page'); }, recycle() { dirc.wantRecycle = true; log('recycling Claude at the next turn'); },
  async devices() { audio.devs = await devices(); }, device(q) { audio.kind = 'mic'; audio.stop(); S.recoff = false; setTimeout(() => audio.mic(q.get('name')), 900); log('microphone chosen from the control page: ' + q.get('name')); },
  fault(q) { dirc.env = q.get('on') === '1' ? { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9' } : {}; dirc.kill(dirc.spare); dirc.spare = dirc.make(); dirc.abort ? dirc.abort() : dirc.swap(); dirc.kill(dirc.spare); dirc.spare = dirc.make(); log('TEST: network for Claude ' + (q.get('on') === '1' ? 'cut' : 'restored')); },
  flushtest() { audio.p && audio.p.kill('SIGKILL'); }, quit() { quit(); },
  end() { if (ending) return; ending = true; log('session ended from the control page'); audio.stop(); S.rest = true; panoCam(); setTimeout(quit, 3000); } };
let ending = false;
const st = () => ({ now: now(), paused: S.paused, recoff: S.recoff, device: audio.device, devices: audio.devs, level: Math.round(audio.vad.level), draws: draws.size, page: S.page + 1, at: S.at ? S.at + ' ' + secs[S.at - 1] : '', lat: S.lat, wms: stt.ms, dir: busy ? 'working' : Date.now() < backoff ? 'waiting after an error' : 'ready', pids: [dirc.cur.p.pid, dirc.spare.p.pid], turns: dirc.total, recycles: dirc.recycles, error: Object.values(errs).filter(Boolean).join(' | ') || null });
const MIME = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/events') { r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); const all = u.searchParams.has('all'), c = { all, send: (k, d) => r.write(`event: ${k}\ndata: ${JSON.stringify(d)}\n\n`) }; c.send('init', { now: now(), events: all ? events.filter(e => ['tr', 'log', 'draw'].includes(e.e)) : events.filter(e => VIS.has(e.e)), outline: outNum }); c.send('st', st()); clients.add(c); r.on('error', () => {}); q.on('close', () => clients.delete(c)); return; }
  if (u.pathname === '/gallery') { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return r.end(require('./lib/gallery').html(Object.values(assets), secs.map(C.slug), secs)); }
  if (u.pathname === '/st') { r.end(JSON.stringify(st())); return; }
  if (u.pathname.startsWith('/do/') && q.method === 'POST') { const a = ACT[u.pathname.slice(4)]; const o = q.headers.origin; if (!a || (o && !/^http:\/\/(localhost|127\.0\.0\.1):/.test(o))) { r.statusCode = 404; return r.end(); } try { a(u.searchParams); } catch (e) { log('key: ' + e.message); } return r.end('ok'); }
  const f = u.pathname === '/' ? '/index.html' : u.pathname === '/control' ? '/control.html' : u.pathname; if (!/^\/[\w.-]+$/.test(f)) { r.statusCode = 404; return r.end(); } fs.readFile(path.join(APP, 'public', f), (e, b) => { if (e) { r.statusCode = 404; return r.end(); } r.writeHead(200, { 'Content-Type': (MIME[path.extname(f)] || 'text/plain') + '; charset=utf-8', 'Cache-Control': 'no-store' }); r.end(b); });
});
// the talk is over but nobody stopped drawalong (2 Dec 2026: it kept running for hours): warn, then end by itself
const IDLE = +arg('idle-warn', 10) * 60000, AUTOEND = +arg('auto-end', 60) * 60000; let lastSpeech = now(), pausedSince = S.paused || S.recoff ? now() : null;
setInterval(() => {
  if (S.paused || S.recoff) pausedSince ??= now(); else pausedSince = null;
  const quiet = now() - lastSpeech, held = pausedSince == null ? 0 : now() - pausedSince, m = x => Math.round(x / 60000);
  if (!FILE && !ending && held > IDLE) errs.idle = `${S.recoff ? 'Recording stopped' : 'Model paused'} for ${m(held)} min. If the talk is over, press "End session" on the control page.`;
  else if (!FILE && !ending && quiet > IDLE) errs.idle = `No speech for ${m(quiet)} min. If the talk is over, press "End session" on the control page${AUTOEND ? ` (it ends by itself after ${m(AUTOEND)} min of silence)` : ''}.`;
  else delete errs.idle;
  if (AUTOEND && !FILE && !ending && quiet > AUTOEND) { log(`no speech for ${m(quiet)} min: ending the session`); ACT.end(); }
  for (const c of clients) c.send('st', st());
}, 1000);
let quitting = false; function quit() { if (quitting) return; quitting = true; audio.stop(); emit({ e: 'stop' }); dirc.stop(); stt.stop(); setTimeout(() => { run.clear(); process.exit(0); }, 400); }
process.on('SIGINT', quit); process.on('SIGTERM', quit); process.on('SIGHUP', () => {}); process.on('uncaughtException', e => { console.error(e); errs.internal = 'internal error: ' + e.message; try { log('EXCEPTION ' + e.stack.slice(0, 300)); } catch {} }); process.on('unhandledRejection', e => { console.error(e); try { log('REJECTION ' + e); } catch {} });
let tries = 0; srv.on('error', e => { if (e.code === 'EADDRINUSE' && resume && ++tries < 8) return setTimeout(() => srv.listen(PORT, '127.0.0.1'), 700); console.error('port ' + PORT + ' in use? (another drawalong running?)', e.message); dirc.stop(); stt.stop(); process.exit(2); });
srv.listen(PORT, '127.0.0.1', async () => {
  spawn('caffeinate', ['-dims', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {});
  emit(resume ? { e: 'resume' } : { e: 'start', t: 0, wall: T0, source: FILE || 'mic' }); log(`session ${path.basename(dir)}${resume ? ' (resumed)' : ''}; ${Object.keys(assets).length} ready-made elements, outline with ${secs.length} sections, language ${CFG.language}; canvas http://localhost:${PORT}/ control http://localhost:${PORT}/control`);
  if (FILE) await stt.ready(); if (S.recoff) log('recording stopped (as before the restart): press r'); else source(); if (arg('open')) spawn('open', ['-na', 'Google Chrome', '--args', '--new-window', `--app=http://localhost:${PORT}/`], { stdio: 'ignore' });
});
