// Registry of the processes we start (run/pids-PORT.json): at start-up only those orphaned by a crash are closed.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const look = pid => { try { return execFileSync('ps', ['-o', 'lstart=,command=', '-p', String(pid)], { env: { ...process.env, LC_ALL: 'C' } }).toString().trim(); } catch { return ''; } };
module.exports = (port, log) => {
  const d = path.join(__dirname, '../../run'), f = path.join(d, `pids-${port}.json`); fs.mkdirSync(d, { recursive: true }); let L = [];
  try { for (const x of JSON.parse(fs.readFileSync(f, 'utf8'))) { const s = look(x.pid); if (x.start && s.slice(0, 24) === x.start && s.includes(x.name)) { try { process.kill(x.pid, 'SIGKILL'); log(`closed orphan process ${x.name} ${x.pid}`); } catch {} } } } catch {}
  const save = () => { try { fs.writeFileSync(f, JSON.stringify(L)); } catch {} }; save();
  // identity = pid + start time, so a pid reused by someone else is never touched
  return { add(pid, name) { if (!pid) return; L.push({ pid, name, start: look(pid).slice(0, 24) }); if (L.length > 12) L = L.filter(x => { try { process.kill(x.pid, 0); return true; } catch { return false; } }); save(); }, clear() { L = []; save(); } };
};
