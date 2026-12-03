// A persistent Claude Code process (claude -p, stream-json), one turn at a time, with a spare already running and recycling.
const { spawn } = require('child_process');
class Director {
  constructor({ pids, env = {}, system, cwd, model = 'opus', effort = 'low', maxTurns = 40, timeout = 40000, log, onLine, onRestart }) { Object.assign(this, { pids, env, system, cwd, model, effort, maxTurns, timeout, log, onLine, onRestart }); this.total = 0; this.recycles = 0; this.cur = this.make(); this.spare = this.make(); }
  make() {
    const env = { ...process.env, ...this.env }; for (const k of Object.keys(env)) if (/^CLAUDE(_CODE|CODE)/.test(k) || k === 'CLAUDE_EFFORT') delete env[k];
    const p = spawn('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--system-prompt', this.system, '--model', this.model, '--effort', this.effort], { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.pids && this.pids.add(p.pid, 'claude'); const h = { p, turns: 0, buf: '', err: '' }; p.stdin.on('error', () => {}); p.stderr.on('data', d => h.err = (h.err + d).slice(-300));
    p.stdout.on('data', d => { h.buf += d; let i; while ((i = h.buf.indexOf('\n')) >= 0) { const l = h.buf.slice(0, i); h.buf = h.buf.slice(i + 1); try { h.on && h.on(JSON.parse(l)); } catch (e) { if (!(e instanceof SyntaxError)) this.log('line: ' + e.message); } } });
    const gone = c => { if (h.gone) return; h.gone = true; h.dead && h.dead(`Claude process ended (${c}) ${h.err.slice(-120)}`); }; p.on('exit', gone); p.on('error', e => gone(e.message)); return h;
  }
  kill(h) { h.on = h.dead = null; try { h.p.kill('SIGKILL'); } catch {} }
  swap() { this.kill(this.cur); this.recycles++; if (!this.spare || this.spare.gone) { if (this.spare) this.kill(this.spare); this.spare = this.make(); } this.cur = this.spare; this.spare = this.make(); }
  get fresh() { return this.cur.gone || this.cur.turns === 0 || this.cur.turns >= this.maxTurns || this.wantRecycle; }
  // returns {ok, err, usage}
  async turn(text) {
    if (this.cur.gone || this.cur.turns >= this.maxTurns || (this.wantRecycle && this.cur.turns)) { this.wantRecycle = false; this.swap(); }
    this.wantRecycle = false; const h = this.cur; h.turns++; this.total++; this.busy = true; let lb = '', out = false, first = null; const t0 = Date.now();
    const r = await new Promise(res => {
      const to = setTimeout(() => res({ ok: false, err: 'turn over ' + this.timeout / 1000 + ' s' }), this.timeout); const end = x => { clearTimeout(to); res(x); };
      this.abort = () => end({ ok: false, err: 'aborted' });
      h.dead = m => end({ ok: false, err: m });
      const line = l => { l = l.trim(); if (!l.startsWith('{')) return; let o; try { o = JSON.parse(l); } catch { this.log('line dropped: ' + l.slice(0, 80)); return; } first ??= Date.now() - t0; this.onLine(o); };
      h.on = e => {
        if ((e.type === 'system' && e.subtype === 'api_retry') || (e.type === 'stream_event' && e.event.type === 'message_start')) { if (out) { this.log('answer restarted from scratch'); lb = ''; out = false; this.onRestart && this.onRestart(); } if (e.type === 'system') this.log('Claude is retrying (network?)'); }
        else if (e.type === 'stream_event' && e.event.delta?.type === 'text_delta') { out = true; lb += e.event.delta.text; let i; while ((i = lb.indexOf('\n')) >= 0) { const l = lb.slice(0, i); lb = lb.slice(i + 1); line(l); } }
        else if (e.type === 'result') { line(lb); end(e.is_error ? { ok: false, err: 'Claude error: ' + String(e.result || e.subtype).slice(0, 140) } : { ok: true, usage: e.usage, cost: e.total_cost_usd }); }
        else if (e.type === 'rate_limit_event' && e.rate_limit_info?.status !== 'allowed') this.log('LIMIT: ' + JSON.stringify(e.rate_limit_info));
      };
      if (h.gone) return end({ ok: false, err: 'no process' });
      h.p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
    });
    h.on = null; h.dead = null; this.abort = null; this.busy = false; if (!r.ok) this.swap(); return { ...r, first, ms: Date.now() - t0 };
  }
  stop() { this.kill(this.cur); this.kill(this.spare); }
}
module.exports = { Director };
