// Microphone switching with a fake device list and fake capture processes (no real microphone).
// Regression for 2 Dec 2026: the AirPods stopped sending audio, drawalong moved to the MacBook microphone and never came back.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { EventEmitter } = require('events'), { PassThrough } = require('stream');
const { Audio, pick } = require('../app/lib/audio');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// a fake world: which devices are listed, which of them really send audio, and at what fraction of real time
function world() {
  const w = { listed: ['MacBook Pro Microphone', "Someone's AirPods Pro"], works: { 'MacBook Pro Microphone': 1, "Someone's AirPods Pro": 1 }, procs: [] };
  w.list = async () => [...w.listed];
  w.capture = dev => {
    const p = new EventEmitter(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough(); p.pid = 0; p.dev = dev;
    const t0 = Date.now(); let sent = 0;
    const iv = setInterval(() => { const r = w.works[dev] || 0; if (!r || !w.listed.includes(dev)) return; const due = Math.floor((Date.now() - t0) * 32 * r / 2) * 2; if (due > sent) { const b = Buffer.alloc(due - sent); for (let i = 0; i < b.length; i += 2) b.writeInt16LE(((i / 2) % 50) * 40, i); p.stdout.write(b); sent = due; } }, 20);
    p.kill = () => { if (p.dead) return; p.dead = true; clearInterval(iv); setImmediate(() => p.emit('close', null)); };
    w.procs.push(p); return p;
  };
  return w;
}
function audio(w, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drawalong-test-')), logs = [], warns = [], T0 = Date.now();
  const a = new Audio({ dir, now: () => Date.now() - T0, log: m => logs.push(m), ev: () => {}, onBlock: () => {}, onFail: m => m && logs.push('FAIL ' + m), onWarn: m => warns.push(m), list: w.list, capture: w.capture, checkMs: 300, probeMs: 250, firstMs: 500, silentMs: 300, tickMs: 50, rateMs: 400, ...extra });
  a.logs = logs; a.warns = warns; a.cleanup = () => { a.stop(); fs.rmSync(dir, { recursive: true, force: true }); }; return a;
}
const until = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(25); } return false; };

test('pick prefers the wanted device, then AirPods, then the built-in one, never the avoided one', () => {
  const l = ['MacBook Pro Microphone', 'USB Mic', "Someone's AirPods Pro"];
  assert.equal(pick(l, 'usb'), 'USB Mic'); assert.equal(pick(l, null), "Someone's AirPods Pro");
  assert.equal(pick(l, 'AirPods', "Someone's AirPods Pro"), 'MacBook Pro Microphone');
});

test('AirPods go silent: switch to the MacBook, then back to the AirPods when they send audio again', async () => {
  const w = world(), a = audio(w); try {
    a.mic(); assert.ok(await until(() => /AirPods/.test(a.device), 500), 'starts on AirPods');
    w.works["Someone's AirPods Pro"] = 0; // they stop sending (but stay listed, as on 2 Dec)
    assert.ok(await until(() => /MacBook/.test(a.device), 4000), 'moved to the MacBook: ' + a.logs.join(' | '));
    await sleep(800); assert.match(a.device, /MacBook/, 'stays on the MacBook while the AirPods are silent');
    assert.ok(a.logs.some(l => /listed but sends no audio/.test(l)), 'probed the silent AirPods without leaving the MacBook');
    w.listed = w.listed.filter(d => !/AirPods/.test(d)); await sleep(400); // taken out...
    w.listed.push("Someone's AirPods Pro"); w.works["Someone's AirPods Pro"] = 1; // ...and put back
    assert.ok(await until(() => /AirPods/.test(a.device), 3000), 'back on the AirPods: ' + a.logs.join(' | '));
    assert.ok(a.logs.some(l => /preferred microphone .* is back/.test(l)), 'logged the return');
  } finally { a.cleanup(); }
});

test('the device chosen with --device (or on the control page) is the one it returns to', async () => {
  const w = world(), a = audio(w); try {
    w.listed = ['MacBook Pro Microphone', 'USB Mic']; w.works['USB Mic'] = 1;
    a.mic('USB'); assert.ok(await until(() => a.device === 'USB Mic', 500));
    w.listed = ['MacBook Pro Microphone']; assert.ok(await until(() => /MacBook/.test(a.device), 4000), 'fell back: ' + a.logs.join(' | '));
    w.listed = ['MacBook Pro Microphone', 'USB Mic']; assert.ok(await until(() => a.device === 'USB Mic', 3000), 'returned to USB Mic: ' + a.logs.join(' | '));
  } finally { a.cleanup(); }
});

test('a microphone that loses audio (89% of real time) raises a warning; a healthy one does not', async () => {
  const w = world(); w.listed = ['MacBook Pro Microphone']; w.works['MacBook Pro Microphone'] = .89;
  const a = audio(w); try {
    a.mic('MacBook'); assert.ok(await until(() => a.warns.some(m => m && /89% of real-time/.test(m)), 3000), 'warned: ' + a.warns.join(' | '));
  } finally { a.cleanup(); }
  const w2 = world(); w2.listed = ['MacBook Pro Microphone']; const b = audio(w2); try {
    b.mic('MacBook'); await sleep(1500); assert.ok(!b.warns.some(Boolean), 'no warning: ' + b.warns.join(' | '));
  } finally { b.cleanup(); }
});
