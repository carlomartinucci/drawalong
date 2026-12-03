// Wall-clock time of the session -> position in the continuous recorded audio.
// The audio segments (one per microphone opening) are laid end to end, with the real gaps between them kept as silence.
// Inside a segment the sync points (bytes written at a given time) are interpolated, so that if a microphone lost pieces
// of audio (2 Dec 2026: the built-in MacBook microphone via ffmpeg wrote ~8.9 s every 10 s) the drawings are moved
// onto the audio they belong to, instead of inserting silences into the voice.
function timeMap(evs, sizeOf) {
  const anch = [], layout = []; let A = null, endWall = null, endA = null;
  for (const s of evs.filter(e => e.e === 'seg')) {
    const bytes = sizeOf(s.file); if (bytes == null) continue; const size = bytes / 32; // ms of audio (16 kHz, 16 bit)
    A = A === null ? s.t : endA + Math.max(0, s.t - endWall);
    const pts = [[s.t, A]];
    for (const y of evs) if (y.e === 'sync' && y.file === s.file && y.t > pts[pts.length - 1][0]) pts.push([y.t, A + Math.min(y.bytes, bytes) / 32]);
    const last = pts[pts.length - 1]; endA = A + size; endWall = last[0] + Math.max(0, endA - last[1]); pts.push([endWall, endA]);
    for (const p of pts) if (!anch.length || (p[0] > anch[anch.length - 1][0] && p[1] >= anch[anch.length - 1][1])) anch.push(p);
    layout.push({ file: s.file, at: A, size });
  }
  const M = t => {
    if (!anch.length) return t; let lo = 0, hi = anch.length - 1;
    if (t <= anch[0][0]) return t - anch[0][0] + anch[0][1]; if (t >= anch[hi][0]) return anch[hi][1] + (t - anch[hi][0]);
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (anch[m][0] <= t) lo = m; else hi = m; }
    const [w0, a0] = anch[lo], [w1, a1] = anch[hi]; return a0 + (t - w0) * (a1 - a0) / (w1 - w0);
  };
  // worst ratio audio/wall over the segments: < 0.97 means audio was lost
  let worst = 1; for (let i = 1; i < anch.length; i++) { const dw = anch[i][0] - anch[i - 1][0]; if (dw > 5000) worst = Math.min(worst, (anch[i][1] - anch[i - 1][1]) / dw); }
  return { M, layout, worst };
}
// the same events with their times moved onto the continuous audio
function remap(evs, M) {
  return evs.map(e => { if (e.e === 'start') return e; const o = { ...e }; for (const k of ['t', 't0', 'a0', 'a1']) if (typeof o[k] === 'number') o[k] = Math.round(M(o[k])); return o; });
}
module.exports = { timeMap, remap };
