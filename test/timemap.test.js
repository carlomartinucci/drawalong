// The renderer's time map: drawings follow the continuous audio even when a microphone lost pieces of it.
const test = require('node:test'), assert = require('node:assert'), { timeMap, remap } = require('../app/lib/timemap');
// a segment that started at wall time `t` and wrote `ratio` ms of audio per wall ms, with a sync point every 10 s
function seg(file, t, dur, ratio) { const ev = [{ e: 'seg', t, file }]; for (let w = 10000; w <= dur; w += 10000) ev.push({ e: 'sync', t: t + w, file, bytes: Math.round(w * ratio) * 32 }); return { ev, bytes: Math.round(dur * ratio) * 32 }; }

test('healthy microphone: the map is the identity', () => {
  const a = seg('seg-001.pcm', 1000, 60000, 1), { M, layout, worst } = timeMap(a.ev, () => a.bytes);
  for (const t of [0, 1000, 25000, 61000, 70000]) assert.ok(Math.abs(M(t) - t) < 1, `M(${t}) = ${M(t)}`);
  assert.equal(layout[0].at, 1000); assert.ok(worst > .99);
});

test('a microphone writing 8.9 s every 10 s: times are compressed onto the audio, nothing is padded', () => {
  const a = seg('seg-001.pcm', 0, 600000, .89), { M, worst } = timeMap(a.ev, () => a.bytes);
  assert.ok(Math.abs(worst - .89) < .005, 'worst ' + worst);
  assert.ok(Math.abs(M(300000) - 267000) < 2, 'M(5 min) = ' + M(300000)); // what was said at wall 5:00 is at 4:27 in the audio
  const ev = remap([{ e: 'start', t: 0, wall: 1 }, { e: 's', t: 300000, t0: 300500, dur: 800 }], M);
  assert.equal(ev[0].t, 0); assert.ok(Math.abs(ev[1].t0 - 267445) < 2); assert.equal(ev[1].dur, 800);
});

test('a device switch: the second segment starts after the first one plus the real gap', () => {
  const a = seg('seg-001.pcm', 0, 100000, 1), b = seg('seg-002.pcm', 103000, 100000, .9), bytes = { 'seg-001.pcm': a.bytes, 'seg-002.pcm': b.bytes };
  const { M, layout } = timeMap([...a.ev, ...b.ev], f => bytes[f]);
  assert.equal(layout[1].at, 103000); assert.ok(Math.abs(M(153000) - (103000 + 45000)) < 2, 'M = ' + M(153000));
});

test('missing audio files are skipped', () => {
  const a = seg('seg-001.pcm', 0, 30000, 1), { layout, M } = timeMap([...a.ev, { e: 'seg', t: 40000, file: 'gone.pcm' }], f => f === 'seg-001.pcm' ? a.bytes : null);
  assert.equal(layout.length, 1); assert.ok(Math.abs(M(45000) - 45000) < 1);
});
