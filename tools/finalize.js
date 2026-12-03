#!/usr/bin/env node
// node tools/finalize.js: validates talk/gen/raw/*.jsonl, leaves out the ids listed in talk/gen/rejected.txt
// (one per line or space-separated), and writes talk/assets/<id>.json with the section ("sec") taken from the file name.
const fs = require('fs'), path = require('path'), I = require('../app/public/ink.js'), C = require('../app/lib/config');
const RAW = path.join(C.TALK, 'gen/raw'), OUT = path.join(C.TALK, 'assets'), REJ = path.join(C.TALK, 'gen/rejected.txt');
if (!fs.existsSync(RAW)) { console.error('nothing in ' + RAW + ': run tools/repertoire.js or tools/gen.js first'); process.exit(1); }
const no = new Set((fs.existsSync(REJ) ? fs.readFileSync(REJ, 'utf8') : '').split(/\s+/).filter(Boolean));
fs.mkdirSync(OUT, { recursive: true }); for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json')) fs.unlinkSync(path.join(OUT, f));
let ok = 0; const bad = [], ids = new Set(), per = {};
for (const f of fs.readdirSync(RAW).filter(f => f.endsWith('.jsonl')).sort()) {
  const sec = path.basename(f, '.jsonl');
  for (const l of fs.readFileSync(path.join(RAW, f), 'utf8').split('\n')) {
    if (!l.trim().startsWith('{')) continue; let a; try { a = JSON.parse(l); } catch { bad.push(sec + ': bad JSON line'); continue; }
    if (no.has(a.id)) continue; if (ids.has(a.id)) { bad.push(a.id + ' duplicate'); continue; }
    try { if (!/^[\w-]+$/.test(a.id || '')) throw new Error('id'); if (!(a.w > 0 && a.h > 0 && a.w <= 400 && a.h <= 300)) throw new Error('size'); if (!a.strokes?.length) throw new Error('no strokes'); for (const s of a.strokes) { const b = I.bbox(I.parse(s.d)); if (b[0] < -12 || b[1] < -12 || b[2] > a.w + 12 || b[3] > a.h + 12) throw new Error('outside its box'); } } catch (e) { bad.push(a.id + ' ' + e.message); continue; }
    ids.add(a.id); per[sec] = (per[sec] || 0) + 1; fs.writeFileSync(path.join(OUT, a.id + '.json'), JSON.stringify({ id: a.id, sec, desc: a.desc, bbox: [0, 0, a.w, a.h], strokes: a.strokes })); ok++;
  }
}
console.log(`elements ${ok} (${Object.entries(per).map(([k, v]) => k + ' ' + v).join(', ')}), rejected by hand ${no.size}, invalid ${bad.length}${bad.length ? ': ' + bad.join('; ') : ''}`);
