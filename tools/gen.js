#!/usr/bin/env node
// node tools/gen.js <name> "<request>" [--ref file.jsonl|dir] [--effort medium]
// Asks Claude Code (claude -p, Opus) for ready-made elements; writes talk/gen/raw/<name>.jsonl. Then: node tools/finalize.js
const { execFile } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os'), C = require('../app/lib/config');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
function system(ref) {
  const cfg = C.load(), t = C.TEXT[cfg.text] || C.TEXT.symbols;
  let s = fs.readFileSync(path.join(__dirname, 'style.md'), 'utf8').replace('{{TONE}}', C.TONE[cfg.tone] || cfg.tone).replace('{{NOTEXT}}', t.no.replace(' (except the rare handwriting above)', '').replace('; at most the one handwritten word above', ''));
  if (ref) s += '\n\nRECURRING CHARACTERS: keep exactly these designs (same head shape, proportions, features) whenever they appear, in any pose:\n' + ref;
  return s;
}
// reference designs: a .jsonl file, or the *-stand elements of a folder
function readRef(r) {
  if (!r || !fs.existsSync(r)) return '';
  if (fs.statSync(r).isDirectory()) return fs.readdirSync(r).filter(f => /-stand\.json$/.test(f)).map(f => fs.readFileSync(path.join(r, f), 'utf8').trim()).join('\n');
  return fs.readFileSync(r, 'utf8');
}
function gen(name, request, ref, effort = 'medium') {
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^CLAUDE(_CODE|CODE)/.test(k)) delete env[k];
  const t = Date.now(), args = ['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--model', C.load().model || 'opus', '--effort', effort, '--system-prompt', system(readRef(ref)), request];
  return new Promise((res, rej) => execFile('claude', args, { env, cwd: os.tmpdir(), maxBuffer: 1e8, timeout: 900000 }, (e, out, err) => {
    if (e) return rej(new Error(`${name}: claude failed: ${String(err || e.message).slice(0, 300)}`));
    const d = path.join(C.TALK, 'gen/raw'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, name + '.jsonl'), out);
    const n = out.split('\n').filter(l => l.trim().startsWith('{')).length; console.log(`${name}: ${n} elements in ${Math.round((Date.now() - t) / 1000)} s`); res(n);
  }));
}
module.exports = { gen };
if (require.main === module) {
  const [name, request] = process.argv.slice(2); if (!name || !request) { console.error('usage: node tools/gen.js <name> "<request>" [--ref file|dir]'); process.exit(1); }
  gen(name, request, arg('ref'), arg('effort', 'medium')).catch(e => { console.error(e.message); process.exit(1); });
}
