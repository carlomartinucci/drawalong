// End to end without microphone and without Claude: synthetic speech (macOS `say`) -> whisper -> a fake `claude` (test/bin)
// -> drawings on the wall; then "End session" from the control page, and the wall exported as SVG/PNG.
// Needs ffmpeg, whisper-server and its model; skipped if they are missing.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), MODEL = process.env.WHISPER_MODEL || path.join(os.homedir(), '.cache/whisper-models/ggml-large-v3-turbo.bin');
const which = c => { try { execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; } };
const missing = ['ffmpeg', 'whisper-server', 'say'].filter(c => !which(c)).concat(fs.existsSync(MODEL) ? [] : ['whisper model']);
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('speech in, drawings out, end session, export', { skip: missing.length ? 'missing: ' + missing.join(', ') : false, timeout: 150000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drawalong-e2e-')), talk = path.join(tmp, 'talk'), sessions = path.join(tmp, 'sessions'), PORT = 4791;
  fs.mkdirSync(talk); fs.writeFileSync(path.join(talk, 'config.json'), JSON.stringify({ language: 'en' }));
  fs.writeFileSync(path.join(talk, 'outline.md'), '# Opening\n- why we are here\n- draw: a door opening onto a garden\n\n# Main idea\n- draw: a bridge built from both sides\n');
  const txt = path.join(tmp, 's.txt'); fs.writeFileSync(txt, 'Good morning everyone. Today I want to talk about building bridges between people who do not agree. [[slnc 800]] Imagine two teams starting a bridge from opposite banks of a river, hoping to meet in the middle. [[slnc 800]] If they never talk to each other, the two halves miss by a few metres, and nobody can cross. [[slnc 2500]]');
  execFileSync('say', ['-v', 'Daniel', '-f', txt, '-o', path.join(tmp, 's.aiff')]); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(tmp, 's.aiff'), '-ac', '1', '-ar', '16000', path.join(tmp, 's.wav')]);
  const env = { ...process.env, PATH: path.join(__dirname, 'bin') + ':' + process.env.PATH, DRAWALONG_TALK: talk, DRAWALONG_SESSIONS: sessions };
  const srv = spawn('node', [path.join(ROOT, 'app/server.js'), '--port', String(PORT), '--file', path.join(tmp, 's.wav'), '--session', 'e2e'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); const exit = new Promise(r => srv.on('exit', r));
  try {
    const U = `http://127.0.0.1:${PORT}`; let st = null;
    for (let i = 0; i < 400 && !(st && st.draws >= 1); i++) { await sleep(250); try { st = await (await fetch(U + '/st')).json(); } catch {} }
    assert.ok(st && st.draws >= 1, 'at least one drawing; log:\n' + log.slice(-2000));
    for (const p of ['/', '/control', '/gallery']) assert.equal((await fetch(U + p)).status, 200, p);
    assert.match(await (await fetch(U + '/gallery')).text(), /Ready-made elements/);
    await sleep(2500); // let the strokes be written
    await fetch(U + '/do/end', { method: 'POST' });
    assert.equal(await Promise.race([exit, sleep(15000).then(() => 'timeout')]), 0, 'exits with 0 after End session');
    const ev = fs.readFileSync(path.join(sessions, 'e2e/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(ev.some(e => e.e === 'tr' && /bridge|morning|talk/i.test(e.text)), 'transcribed speech');
    assert.ok(ev.filter(e => e.e === 's').length >= 3, 'strokes written'); assert.ok(ev.some(e => e.e === 's' && e.txt === '?'), 'allowed text kept');
    assert.ok(ev.some(e => e.e === 'log' && /ended from the control page/.test(e.m))); assert.equal(ev.at(-1).e, 'stop');
    const sys = log.match(/outline with (\d+) sections/); assert.ok(sys && sys[1] === '2', 'outline read');
    execFileSync('node', [path.join(ROOT, 'tools/render.js'), path.join(sessions, 'e2e'), '--export', path.join(tmp, 'wall.svg')], { env });
    assert.ok(fs.statSync(path.join(tmp, 'wall.png')).size > 1000, 'wall PNG');
  } finally { srv.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
