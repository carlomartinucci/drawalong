// Canvas state as a pure function of (events, t): used by the live page and by the renderer.
(function () {
  const I = Ink;
  class View {
    constructor(cv) { this.cv = cv; this.g = cv.getContext('2d', { alpha: false }); this.reset(); }
    reset() { this.draws = new Map(); this.cams = []; this.busy = []; this.n = 0; }
    add(e) {
      if (e.e === 'draw') this.draws.set(e.id, { ...e, s: [], undo: Infinity, box: [e.x - 40, e.y - 40, e.x + e.w + 40, e.y + e.h + 40] });
      else if (e.e === 's') {
        const d = this.draws.get(e.draw); if (!d) return; const s = { ...e, undo: Infinity };
        try { if (e.txt == null) { const b = I.build(e, e.abs ? { x: 0, y: 0 } : d); s.len = I.len(b.main); s.hlen = I.len(b.hatch); s.geo = b; s.P = [p2(b.main), p2(b.second)]; s.H = b.hatch.length ? p2(b.hatch) : null; if (e.abs) { const q = I.bbox(b.main); d.box = [Math.min(d.box[0], q[0]), Math.min(d.box[1], q[1]), Math.max(d.box[2], q[2]), Math.max(d.box[3], q[3])]; } } } catch { return; }
        s.ox = d.x; s.oy = d.y; d.s.push(s); this.busy.push([e.t0, e.t0 + e.dur]);
      } else if (e.e === 'cam') { const f = this.camAt(e.t); this.cams.push({ ...e, from: f }); this.busy.push([e.t, e.t + e.dur]); }
      else if (e.e === 'undo') { const d = this.draws.get(e.draw); if (!d) return; if (e.batch != null) { for (const s of d.s) if (s.batch === e.batch) s.undo = Math.min(s.undo, e.t); } else d.undo = Math.min(d.undo, e.t); this.busy.push([e.t, e.t + 450]); }
      else return; this.n++;
    }
    camAt(t) { const a = this.cams; let i = a.length - 1; while (i >= 0 && a[i].t > t) i--; if (i < 0) { const r = I.slotRect(0, 0); return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: 690 }; } const c = a[i], k = I.ease((t - c.t) / c.dur), f = c.from; return { cx: f.cx + (c.cx - f.cx) * k, cy: f.cy + (c.cy - f.cy) * k, w: f.w * Math.pow(c.w / f.w, k) }; }
    // is anything moving at time t (or did it move after t0)?
    active(t0, t) { for (let i = this.busy.length - 1; i >= 0 && i > this.busy.length - 400; i--) { const b = this.busy[i]; if (b[0] <= t && b[1] >= t0) return true; } return false; }
    draw(t) {
      const { g, cv } = this, W = cv.width, H = cv.height, c = this.camAt(t), k = Math.min(W / c.w, H / (c.w * 9 / 16));
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = I.PAPER; g.fillRect(0, 0, W, H);
      g.setTransform(k, 0, 0, k, W / 2 - c.cx * k, H / 2 - c.cy * k); g.lineCap = g.lineJoin = 'round';
      const vx = W / 2 / k, vy = H / 2 / k, lw = Math.max(I.LW, 1.5 / k);
      for (const d of this.draws.values()) {
        if (t >= d.undo + 400) continue; const b = d.box; if (b[0] > c.cx + vx || b[2] < c.cx - vx || b[1] > c.cy + vy || b[3] < c.cy - vy) continue;
        for (const s of d.s) {
          if (t < s.t0) continue; const u = Math.min(d.undo, s.undo); if (t >= u + 400) continue; g.globalAlpha = t < u ? 1 : 1 - (t - u) / 400;
          const p = Math.min(1, (t - s.t0) / s.dur); g.strokeStyle = g.fillStyle = s.c === 'a' ? I.ACC : I.INK;
          if (s.txt != null) { const n = Math.ceil(p * s.txt.length); g.font = `${s.size}px ${I.FONT}`; g.fillText(s.txt.slice(0, n), s.ox + s.x, s.oy + s.y); continue; }
          const full = p >= 1, L = s.len + s.hlen, at = p * L;
          g.lineWidth = lw; if (full) { g.stroke(s.P[0]); if (k > .5) { g.lineWidth = lw * .72; g.stroke(s.P[1]); } } else { part(g, s.geo.main, at); g.lineWidth = lw * .72; part(g, s.geo.second, at); }
          if (s.H && at > s.len) { g.lineWidth = lw * .62; const a = g.globalAlpha; g.globalAlpha = a * .8; full ? g.stroke(s.H) : part(g, s.geo.hatch, at - s.len); g.globalAlpha = a; }
        }
      }
      g.globalAlpha = 1;
    }
  }
  function p2(subs) { const p = new Path2D(); for (const s of subs) s.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); return p; }
  function part(g, subs, L) { g.beginPath(); for (const s of subs) { if (L <= 0) break; g.moveTo(...s[0]); for (let i = 1; i < s.length; i++) { const d = Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); if (d >= L) { const f = L / d; g.lineTo(s[i - 1][0] + (s[i][0] - s[i - 1][0]) * f, s[i - 1][1] + (s[i][1] - s[i - 1][1]) * f); L = 0; break; } g.lineTo(...s[i]); L -= d; } } g.stroke(); }
  globalThis.View = View;
})();
