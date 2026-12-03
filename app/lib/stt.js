// Speech-to-text: a local whisper-server (whisper.cpp), one block at a time, with filters for the usual hallucinations.
const { spawn } = require('child_process'), os = require('os'), path = require('path');
const MODEL = process.env.WHISPER_MODEL || path.join(os.homedir(), '.cache/whisper-models/ggml-large-v3-turbo.bin');
const JUNK = /^[\s.\[\]()♪*-]*$|^\W*(thank you( very much| so much)?|thanks for watching.*|you|bye( bye)?|okay|please subscribe.*|subtitles by.*|blank_audio|music|silence|applause|laughter|inaudible|grazie( a tutti)?|sottotitoli.*|gracias.*|merci.*|danke.*|untertitel.*)\W*$/i;
class Stt {
  constructor({ pids, port, log, onText, onFail, vocab, lang = 'en', model = MODEL }) { Object.assign(this, { pids, port, log, onText, onFail, vocab, lang, model }); this.q = []; this.start(); }
  start() { if (this.dead) return; const p = this.p = spawn('whisper-server', ['-m', this.model, '--port', String(this.port), '-l', this.lang, '-mc', '0', '-bs', '5', '-ac', '750', '-sns', '-t', '6'], { stdio: ['ignore', 'ignore', 'ignore'] }); this.pids && this.pids.add(p.pid, 'whisper-server'); p.on('error', e => this.log('whisper: ' + e.message)); p.on('exit', c => { if (this.dead) return; this.onFail('whisper-server crashed, restarting'); setTimeout(() => this.start(), 800); }); }
  async ready() { for (let i = 0; i < 120; i++) { try { await fetch(`http://127.0.0.1:${this.port}/`); return true; } catch { await new Promise(r => setTimeout(r, 250)); } } return false; }
  push(pcm, a0, a1) { this.q.push({ pcm, a0, a1, tries: 0 }); if (this.q.length > 12) { this.q.splice(0, this.q.length - 12); this.log('whisper is behind: blocks dropped'); } this.run(); }
  async run() {
    if (this.busy) return; this.busy = true;
    while (this.q.length) {
      const b = this.q[0], t = Date.now();
      try {
        const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + b.pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(b.pcm.length, 40);
        const f = new FormData(); f.set('file', new Blob([h, b.pcm]), 'a.wav'); f.set('response_format', 'verbose_json'); f.set('temperature', b.redo ? '0.4' : '0'); if (this.vocab) f.set('prompt', this.vocab);
        const r = await fetch(`http://127.0.0.1:${this.port}/inference`, { method: 'POST', body: f, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('http ' + r.status); const j = await r.json();
        this.ms = Date.now() - t; this.onFail(null);
        const text = (j.segments || []).filter(s => !((s.no_speech_prob > .6 && s.avg_logprob < -.6) || s.avg_logprob < -1.3)).map(s => s.text).join(' ').replace(/\s+/g, ' ').trim();
        const w = text.toLowerCase().split(' '), loop = w.length > 14 && new Set(w).size < w.length * .25;
        if (loop && !b.redo) { b.redo = true; this.log('whisper is looping: retrying the block'); continue; } this.q.shift();
        if (JUNK.test(text) || loop) { if (text) this.log('dropped from whisper: ' + text.slice(0, 60)); } else this.onText(text, b.a0, b.a1);
      } catch (e) { b.tries++; this.onFail('whisper: ' + e.message); if (b.tries > 4) this.q.shift(); else if (b.tries === 2 && this.p) this.p.kill('SIGKILL'); await new Promise(r => setTimeout(r, 1500)); }
    }
    this.busy = false;
  }
  stop() { this.dead = true; this.p && this.p.kill('SIGKILL'); }
}
module.exports = { Stt };
