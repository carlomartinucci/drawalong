// Microphone check (2 minutes, no Claude): device in use, level, local transcription. Usage: ./mic-check [part of the device name]
const { Audio, devices, backendName } = require('./lib/audio'), { Stt } = require('./lib/stt'), C = require('./lib/config'), fs = require('fs'), path = require('path'), os = require('os');
const CFG = C.load(), PORT = 4739, pids = require('./lib/pids')(PORT, console.log), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drawalong-mic-')), T0 = Date.now(); let errs = {};
const want = process.argv[2] || CFG.device || undefined;
const line = m => console.log('\r\x1b[K' + m), fail = k => m => { if (m && errs[k] !== m) line('WARNING: ' + m); errs[k] = m; };
const stt = new Stt({ pids, port: PORT, log: line, lang: CFG.language, onFail: fail('whisper'), onText: (t, a0, a1) => line(`[${((Date.now() - T0 - a1) / 1000).toFixed(1)} s later] ${t}`) });
const a = new Audio({ pids, dir, now: () => Date.now() - T0, log: line, ev: () => {}, onFail: fail('mic'), onWarn: fail('rate'), onBlock: (p, x, y) => stt.push(p, x, y), onEnd: () => {} });
(async () => {
  line('loading whisper...'); if (!(await stt.ready())) line('WARNING: whisper-server did not start (model missing? see SETUP.md)');
  line(`inputs (${backendName()}): ` + (await devices()).join(', ')); a.mic(want);
  line(`Preferred: ${want || 'AirPods if present'}. Speak now; your words should appear within a few seconds. ctrl-C to stop.`);
  setInterval(() => { const n = Math.max(0, Math.round((a.vad.level + 70) / 2)); process.stdout.write(`\r\x1b[K${a.device}  ${Math.round(a.vad.level)} dB  ${'#'.repeat(Math.min(32, n))}`); }, 300);
})();
const end = () => { a.stop(); stt.stop(); pids.clear(); fs.rmSync(dir, { recursive: true, force: true }); console.log('\ndone (test audio deleted)'); process.exit(0); };
process.on('SIGINT', end); process.on('SIGTERM', end); setTimeout(end, 120000);
