#!/usr/bin/env node
// node tools/stats.js <session> [--log]: drawings, latencies, turns, tokens and cost from the session log
const fs = require('fs'), path = require('path'), { ROOT } = require('../app/lib/config');
const name = process.argv[2], SDIR = path.resolve(process.env.DRAWALONG_SESSIONS || path.join(ROOT, 'sessions')), dir = fs.existsSync(path.join(SDIR, name || '')) ? path.join(SDIR, name) : path.resolve(name || '.');
const E = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean), W = [];
for (const r of E.filter(e => e.e === 'tr')) { const w = norm(r.text); w.forEach((x, i) => W.push([x, r.a0 + (r.a1 - r.a0) * (i + 1) / w.length])); }
const D = E.filter(e => e.e === 'draw'), und = E.filter(e => e.e === 'undo').length, L = [], Q = [];
for (const d of D) {
  const l = E.find(e => e.e === 'lat' && e.draw === d.id), n = E.find(e => e.e === 'end' && e.draw === d.id), s = E.filter(e => e.e === 's' && e.draw === d.id); let q = null;
  if (l && n) { const w = norm(n.quote); for (let i = W.length - w.length; i >= 0; i--) if (W[i][1] < l.t0 && w.every((x, k) => W[i + k]?.[0] === x)) { q = l.t0 - W[i + w.length - 1][1]; break; } }
  if (l) L.push(l.ms); if (q) Q.push(q);
  console.log((d.t / 1000).toFixed(0).padStart(5) + 's', d.id, d.about, '| strokes', s.length, '| latency from block', l ? (l.ms / 1000).toFixed(1) : '-', '| from quote', q ? (q / 1000).toFixed(1) : '-', '|', n?.quote ?? '');
}
const f = a => { a.sort((x, y) => x - y); return a.length ? `median ${(a[a.length >> 1] / 1000).toFixed(1)} s, worst ${(a.at(-1) / 1000).toFixed(1)} s (n=${a.length})` : '-'; };
const T = E.filter(e => e.e === 'turn'), u = k => T.reduce((a, t) => a + (t.usage?.[k] || 0), 0);
// total_cost_usd is cumulative per Claude process; a drop means a new (recycled) process
let cost = 0, prev = 0; for (const t of T) if (t.cost != null) { cost += t.cost >= prev ? t.cost - prev : t.cost; prev = t.cost; }
const span = Math.max(0, ...E.map(e => e.t || 0)) / 60000;
console.log(`\ndrawings ${D.length}, undone ${und}, additions ${new Set(E.filter(e => e.add).map(e => e.batch)).size}, session ${span.toFixed(1)} min`);
console.log('end of last heard block -> first stroke:', f(L)); console.log('quoted words -> first stroke:', f(Q));
console.log(`turns ${T.length} (silent ${T.filter(t => !t.made).length}); tokens in ${u('in')}, cache read ${u('cr')}, cache write ${u('cw')}, out ${u('out')}; API-equivalent cost reported by Claude Code $${cost.toFixed(2)}${span ? ` ($${(cost / span * 5).toFixed(2)} per 5 min)` : ''}`);
if (process.argv.includes('--log')) for (const e of E) if (e.e === 'log') console.log(' log', e.t, e.m);
