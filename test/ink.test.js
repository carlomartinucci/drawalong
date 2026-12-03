// Path parsing and the wall layout (shared by server, canvas and renderer).
const test = require('node:test'), assert = require('node:assert'), I = require('../app/public/ink.js');
test('parses lines, curves, arcs and rejects garbage', () => {
  const b = I.bbox(I.parse('M100 150 a50 50 0 1 0 100 0 a50 50 0 1 0 -100 0'));
  assert.ok(Math.abs(b[0] - 100) < 1 && Math.abs(b[2] - 200) < 1 && Math.abs(b[1] - 100) < 1 && Math.abs(b[3] - 200) < 1, String(b));
  assert.ok(I.len(I.parse('M0 0 L30 40')) > 49.9); assert.ok(I.parse('M0 0 C10 10 20 10 30 0 Q40 -10 50 0 Z').length === 1);
  assert.throws(() => I.parse('M0 0 L x')); assert.throws(() => I.parse(''));
});
test('pages and boxes never overlap', () => {
  const r = []; for (let p = 0; p < 6; p++) for (let s = 0; s < 6; s++) r.push(I.slotRect(p, s));
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `boxes ${i} ${j}`); }
});
