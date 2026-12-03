// Audio source: a microphone (native helper or ffmpeg/avfoundation) or a file played at real speed.
// The raw audio is always written to disk; blocks are cut on silence and handed to speech-to-text.
const { spawn, spawnSync, execFile } = require('child_process'), fs = require('fs'), path = require('path');
const RATE = 16000, F = 480; // 30 ms frames
const HELPER = path.join(__dirname, '../../bin/drawalong-mic');

// --- capture backends -------------------------------------------------------------------------
// The native helper (app/native/mic.swift, built by ./drawalong into bin/) is preferred: ffmpeg's
// avfoundation input drops about 11% of the audio of the built-in MacBook microphone (measured
// 3 Dec 2026: 0.886 s of audio per wall-clock second, even with -c copy at the native 48 kHz).
const useHelper = () => process.env.DRAWALONG_CAPTURE !== 'ffmpeg' && fs.existsSync(HELPER);
const parseDev = s => { const i = s.indexOf('audio devices'); if (i < 0) return []; return [...s.slice(i).matchAll(/\] \[\d+\] (.+)/g)].map(m => m[1].trim()); };
const devices = () => new Promise(r => {
  if (useHelper()) return execFile(HELPER, ['--list'], { timeout: 6000 }, (e, so) => r(String(so || '').split('\n').map(x => x.trim()).filter(Boolean)));
  execFile('ffmpeg', ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''], { timeout: 6000 }, (e, so, se) => r(parseDev(String(se))));
});
const capture = dev => useHelper()
  ? spawn(HELPER, [dev], { stdio: ['pipe', 'pipe', 'pipe'] })
  : spawn('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-f', 'avfoundation', '-thread_queue_size', '2048', '-i', ':' + dev, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-flush_packets', '1', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
const backendName = () => useHelper() ? 'native helper' : 'ffmpeg';

const has = (d, want) => !!want && d.toLowerCase().includes(String(want).toLowerCase());
// preferred device if present, otherwise AirPods, the built-in microphone, the first one; never a device in `avoid`
function pick(list, want, avoid) {
  const ok = list.filter(d => d !== avoid), l = ok.length ? ok : list;
  return l.find(d => has(d, want)) || l.find(d => /airpods/i.test(d)) || l.find(d => /macbook|built-?in/i.test(d)) || l[0];
}

class Vad {
  constructor(onBlock) { this.onBlock = onBlock; this.noise = []; this.level = -90; this.clear(); this.pre = []; }
  clear() { this.fr = []; this.sil = 0; this.voiced = 0; this.on = false; }
  push(f, tEnd) {
    let s = 0; for (let i = 0; i < F; i++) { const v = f.readInt16LE(i * 2); s += v * v; } const db = 10 * Math.log10(s / F / 1073741824 + 1e-10); this.level = this.level * .8 + db * .2;
    this.noise.push(db); if (this.noise.length > 1000) this.noise.shift();
    if (!this._k || ++this._k % 33 === 0) { this._k = this._k || 1; const a = [...this.noise].sort((x, y) => x - y), n = a.length; this.lo = a[Math.floor(n * .08)]; this.hi = a[Math.floor(n * .9)]; this.thr = Math.max(-58, this.lo + Math.max(6, (this.hi - this.lo) * .3)); if (n < 100) this.thr = Math.min(this.thr, -45); }
    const v = db > this.thr && db > -60;
    if (!this.on) { this.pre.push({ f, t: tEnd }); if (this.pre.length > 12) this.pre.shift(); this.run = v ? (this.run || 0) + 1 : 0; if (this.run >= 3) { this.on = true; this.fr = this.pre.map(x => ({ ...x, db })); this.pre = []; this.sil = 0; this.voiced = 3; } return; }
    this.fr.push({ f, t: tEnd, db }); if (v) { this.voiced++; this.sil = 0; } else this.sil++;
    const L = this.fr.length * .03, S = this.sil * .03;
    if ((L >= 3.8 && S >= .3) || S >= .75) this.flush();
    else if (L >= 9) { let b = -1, m = 1e9; for (let i = this.fr.length - 75; i < this.fr.length - 3; i++) { const q = (this.fr[i - 1].db + this.fr[i].db + this.fr[i + 1].db); if (q < m) { m = q; b = i; } } const rest = this.fr.slice(b); this.fr = this.fr.slice(0, b); this.flush(); this.on = true; this.fr = rest; this.voiced = rest.filter(x => x.db > this.thr).length; this.sil = 0; }
  }
  flush() { const fr = this.fr, ok = this.voiced >= 12; const sil = this.sil; this.clear(); this.pre = []; if (ok && fr.length) this.onBlock(Buffer.concat(fr.map(x => x.f)), fr[0].t - 30, fr[fr.length - 1].t - sil * 30); }
}

class Audio {
  // list/capture can be replaced (tests); checkMs: how often to look for the preferred microphone while on another one
  constructor({ pids, dir, now, log, ev, onBlock, onFail, onWarn, onEnd, list = devices, capture: cap = capture, checkMs = 5000, probeMs = 3000, firstMs = 9000, silentMs = 3000, tickMs = 1000, rateMs = 10000 }) {
    Object.assign(this, { pids, dir, now, log, ev, onFail, onWarn: onWarn || (() => {}), onEnd, list, cap, checkMs, probeMs, firstMs, silentMs, tickMs, rateMs });
    this.vad = new Vad(onBlock); this.device = '-'; this.devs = []; this.pref = null;
    this.k = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^seg-/.test(f)).length : 0; fs.mkdirSync(dir, { recursive: true }); this.rest = Buffer.alloc(0); this.stopped = true;
  }
  open(dev) { this.device = dev; this.file = `seg-${String(++this.k).padStart(3, '0')}.pcm`; this.fd = fs.openSync(path.join(this.dir, this.file), 'a'); this.bytes = 0; this.first = true; this.lastData = Date.now(); this.lastSync = 0; this.zero = 0; this.rest = Buffer.alloc(0); this.vad.clear(); this.rate = { w: 0, b: 0, low: 0 }; }
  data(b) {
    const t = this.now(); this.lastData = Date.now();
    if (this.first) { this.first = false; this.ev({ e: 'seg', t: Math.round(t - b.length / 32), file: this.file, device: this.device }); this.rate = { w: Date.now(), b: 0, low: 0 }; }
    try { fs.writeSync(this.fd, b); } catch (e) { this.log('AUDIO WRITE ERROR: ' + e.message); this.wErr = e.message; } this.bytes += b.length;
    if (t - this.lastSync > 10000) { this.lastSync = t; this.ev({ e: 'sync', t: Math.round(t), file: this.file, bytes: this.bytes }); }
    this.checkRate();
    this.zero = b.every(x => x === 0) ? this.zero + b.length / 32 : 0;
    let q = Buffer.concat([this.rest, b]), n = Math.floor(q.length / (F * 2)); const left = q.length - n * F * 2;
    for (let i = 0; i < n; i++) this.vad.push(q.subarray(i * F * 2, (i + 1) * F * 2), t - left / 32 - (n - 1 - i) * 30); this.rest = q.subarray(n * F * 2);
  }
  // audio seconds written per wall-clock second, over 10 s windows (rateMs): a microphone that loses pieces shows up here
  checkRate() {
    if (this.kind !== 'mic') return; const r = this.rate, w = Date.now() - r.w; if (w < this.rateMs) return;
    const ratio = (this.bytes - r.b) / 32 / w; this.rate = { w: Date.now(), b: this.bytes, low: ratio < .95 ? r.low + 1 : 0 };
    if (ratio < .95 && this.rate.low >= 2) { this.onWarn(`"${this.device}" delivers only ${Math.round(ratio * 100)}% of real-time audio (pieces are lost; the video render will re-align). Capture: ${backendName()}.`); this.ev({ e: 'rate', ratio: +ratio.toFixed(3), device: this.device }); }
    else if (ratio > .98) this.onWarn(null);
  }
  async mic(want) {
    this.kind = 'mic'; if (want !== undefined && want !== null) { this.pref = want; this.avoid = null; } else if (!this.pref) this.pref = 'AirPods';
    this.stopped = false; const my = this.gen = (this.gen || 0) + 1; this.devs = await this.list(); if (this.gen !== my) return;
    const d = pick(this.devs, this.pref, this.avoid); if (!d) { this.onFail('no microphone found'); this.retry(my); return; }
    this.open(d); this.log(`microphone: ${d} -> ${this.file} (${backendName()}${has(d, this.pref) ? '' : `; preferred "${this.pref}" not usable now, checking every ${this.checkMs / 1000} s`})`); let err = '';
    const p = this.p = this.cap(d); this.lastCheck = Date.now();
    this.pids && this.pids.add(p.pid, 'capture'); p.stdin && p.stdin.on('error', () => {}); p.stdout.on('data', b => { if (this.p === p) this.data(b); }); p.stderr && p.stderr.on('data', x => err = (err + x).slice(-500)); p.on('error', e => err = e.message);
    p.on('close', c => { if (this.p !== p || this.stopped) return; this.onFail(`microphone "${d}" stopped (${c}) ${err.slice(-160)}`); this.retry(my); });
    clearInterval(this.wd); this.wd = setInterval(async () => {
      if (this.p !== p || this.stopped) return;
      if (Date.now() - this.lastData > (this.first ? this.firstMs : this.silentMs)) {
        // no audio: retry the same device once, then move to another one and remember to come back
        this.fails = (this.fails || 0) + 1; this.avoid = this.fails % 2 ? null : d;
        this.onFail(`microphone "${d}" sends no audio: ${this.avoid ? 'switching to another one' : 'restarting it'}`); this.p = null; p.kill('SIGKILL'); this.retry(my);
      }
      else if (this.zero > 8000) { const l = await this.list(); if (this.p !== p) return; if (!l.includes(d)) { this.onFail(`"${d}" disappeared: switching microphone`); this.p = null; p.kill('SIGKILL'); this.retry(my); } else this.onFail(`"${d}" sends pure silence (microphone permission for the terminal? AirPods off?)`); this.zero = 0; }
      else {
        if (!this.first && this.zero === 0) { this.fails = 0; this.onFail(null); }
        if (!has(d, this.pref) && Date.now() - this.lastCheck >= this.checkMs) { this.lastCheck = Date.now(); this.checkPref(my, p); }
      }
    }, this.tickMs);
  }
  // while on another microphone: is the preferred one listed again, and does it really send audio? Then go back to it.
  async checkPref(my, cur) {
    if (this.probing) return; this.probing = true;
    try {
      const l = await this.list(); if (this.gen !== my || this.p !== cur) return; this.devs = l;
      const p = l.find(x => has(x, this.pref)); if (!p) { this.prefGone = true; return; }
      const back = this.prefGone; this.prefGone = false;
      if (!back && Date.now() < (this.nextProbe || 0)) return;
      const ok = await this.probe(p); if (this.gen !== my || this.p !== cur || this.stopped) return;
      if (ok) { this.log(`preferred microphone "${p}" is back: switching to it`); this.avoid = null; this.fails = 0; this.backoff = 0; this.nextProbe = 0; this.p = null; cur.kill('SIGKILL'); this.mic(); }
      else { this.backoff = Math.min(300000, (this.backoff || 15000) * 2); this.nextProbe = Date.now() + this.backoff; this.log(`preferred microphone "${p}" is listed but sends no audio; next try in ${this.backoff / 1000} s`); }
    } finally { this.probing = false; }
  }
  // a short parallel capture, thrown away: real, non-zero audio?
  probe(dev) {
    return new Promise(res => {
      let n = 0, nz = false, p; try { p = this.cap(dev); } catch { return res(false); }
      p.stdout.on('data', b => { n += b.length; if (!nz) for (let i = 0; i < b.length; i++) if (b[i]) { nz = true; break; } });
      p.on('error', () => {}); const t = setTimeout(() => { p.kill('SIGKILL'); res(n >= this.probeMs * 32 * .5 && nz); }, this.probeMs);
      p.on('close', () => { clearTimeout(t); res(n >= this.probeMs * 32 * .5 && nz); });
    });
  }
  retry(my) { if (this.stopped || this.gen !== my) return; setTimeout(() => { if (!this.stopped && this.gen === my) this.mic(); }, 700); }
  async file_(f, from = 0) {
    this.kind = 'file'; this.stopped = false; const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(from), '-i', f, '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { maxBuffer: 1e9 }); const B = r.stdout; this.open('file ' + path.basename(f)); const t0 = this.now(); let o = 0;
    const iv = this.iv = setInterval(() => { const due = Math.min(B.length, Math.floor((this.now() - t0) * 32 / 960) * 960); if (due > o) { this.data(B.subarray(o, due)); o = due; } if (o >= B.length - 960) { clearInterval(iv); this.vad.flush(); this.log('end of audio file'); this.onEnd && this.onEnd(); } }, 50);
  }
  stop() { this.stopped = true; this.gen = (this.gen || 0) + 1; clearInterval(this.iv); clearInterval(this.wd); this.vad.flush(); const p = this.p; this.p = null; if (this.fd != null) { try { fs.closeSync(this.fd); } catch {} this.fd = null; } if (p) { p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 800); process.once('exit', () => { try { p.kill('SIGKILL'); } catch {} }); } } // ffmpeg can ignore SIGTERM while avfoundation is open
}
module.exports = { Audio, devices, pick, backendName, HELPER };
