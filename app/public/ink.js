// Geometry shared by the server, the canvas page, the renderer and the exporter. Pure functions.
(function (g) {
  const NARG = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  // SVG path -> list of polylines [[x,y],...]; throws if malformed
  function parse(d) {
    const tk = []; const re = /([MLHVCSQTAZmlhvcsqtaz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|([\s,]+)|(.)/g; let m;
    let cmd = null, k = 0;
    while ((m = re.exec(d))) {
      if (m[4]) throw new Error('path: ' + m[4]);
      if (m[1]) { tk.push(m[1]); cmd = m[1].toUpperCase(); k = 0; }
      else if (m[2]) {
        // packed arc flags ("a5 5 0 014 4")
        if (cmd === 'A' && (k % 7 === 3 || k % 7 === 4) && m[2].length > 1) { tk.push(+m[2][0]); re.lastIndex = m.index + 1; } else tk.push(+m[2]);
        k++;
      }
    }
    const subs = []; let cur = null, x = 0, y = 0, sx = 0, sy = 0, lc = '', px = 0, py = 0, i = 0, c = null;
    const to = (X, Y) => { const n = Math.max(1, Math.ceil(Math.hypot(X - x, Y - y) / 6)); for (let j = 1; j <= n; j++) cur.push([x + (X - x) * j / n, y + (Y - y) * j / n]); x = X; y = Y; };
    const cub = (a, b, cc, dd, X, Y) => { const L = Math.hypot(a - x, b - y) + Math.hypot(cc - a, dd - b) + Math.hypot(X - cc, Y - dd), n = Math.min(400, Math.max(4, Math.ceil(L / 4))), x0 = x, y0 = y; for (let j = 1; j <= n; j++) { const t = j / n, u = 1 - t; cur.push([u * u * u * x0 + 3 * u * u * t * a + 3 * u * t * t * cc + t * t * t * X, u * u * u * y0 + 3 * u * u * t * b + 3 * u * t * t * dd + t * t * t * Y]); } x = X; y = Y; };
    while (i < tk.length) {
      if (typeof tk[i] === 'string') c = tk[i++]; else if (!c || c === 'Z' || c === 'z') throw new Error('path'); 
      const C = c.toUpperCase(), rel = c !== C, n = NARG[C], a = tk.slice(i, i + n);
      if (a.length < n || a.some(v => typeof v !== 'number' || !isFinite(v))) throw new Error('path args'); i += n;
      const bx = rel ? x : 0, by = rel ? y : 0;
      if (C === 'M') { x = a[0] + bx; y = a[1] + by; sx = x; sy = y; cur = [[x, y]]; subs.push(cur); c = rel ? 'l' : 'L'; lc = 'M'; continue; }
      if (!cur) throw new Error('path without M');
      if (C === 'Z') { to(sx, sy); lc = 'Z'; continue; }
      if (lc === 'Z') { cur = [[x, y]]; subs.push(cur); }
      if (C === 'L') to(a[0] + bx, a[1] + by);
      else if (C === 'H') to(a[0] + bx, y); else if (C === 'V') to(x, a[0] + by);
      else if (C === 'C') { px = a[2] + bx; py = a[3] + by; cub(a[0] + bx, a[1] + by, px, py, a[4] + bx, a[5] + by); }
      else if (C === 'S') { const r = 'CS'.includes(lc), qx = r ? 2 * x - px : x, qy = r ? 2 * y - py : y; px = a[0] + bx; py = a[1] + by; cub(qx, qy, px, py, a[2] + bx, a[3] + by); }
      else if (C === 'Q' || C === 'T') {
        if (C === 'T') { const r = 'QT'.includes(lc); px = r ? 2 * x - px : x; py = r ? 2 * y - py : y; } else { px = a[0] + bx; py = a[1] + by; }
        const X = a[n - 2] + bx, Y = a[n - 1] + by; cub(x + 2 / 3 * (px - x), y + 2 / 3 * (py - y), X + 2 / 3 * (px - X), Y + 2 / 3 * (py - Y), X, Y);
      } else if (C === 'A') arc(a, a[5] + bx, a[6] + by);
      lc = C;
    }
    function arc([rx, ry, ph, fa, fs], X, Y) {
      rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry) return to(X, Y); if (X === x && Y === y) return;
      ph *= Math.PI / 180; const co = Math.cos(ph), si = Math.sin(ph), dx = (x - X) / 2, dy = (y - Y) / 2, x1 = co * dx + si * dy, y1 = -si * dx + co * dy;
      const l = x1 * x1 / rx / rx + y1 * y1 / ry / ry; if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
      const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))) * (!!fa === !!fs ? -1 : 1);
      const cx1 = q * rx * y1 / ry, cy1 = -q * ry * x1 / rx, cx = co * cx1 - si * cy1 + (x + X) / 2, cy = si * cx1 + co * cy1 + (y + Y) / 2;
      const t1 = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx); let dt = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - t1;
      if (!fs && dt > 0) dt -= 2 * Math.PI; if (fs && dt < 0) dt += 2 * Math.PI;
      const N = Math.min(400, Math.max(6, Math.ceil(Math.abs(dt) * Math.max(rx, ry) / 4)));
      for (let j = 1; j <= N; j++) { const t = t1 + dt * j / N, ex = rx * Math.cos(t), ey = ry * Math.sin(t); cur.push([cx + co * ex - si * ey, cy + si * ex + co * ey]); }
      x = X; y = Y;
    }
    for (const s of subs) if (s.length === 1) s.push([s[0][0] + .6, s[0][1] + .6]); // a dot
    if (!subs.length) throw new Error('empty path');
    return subs;
  }
  const bbox = subs => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const s of subs) for (const p of s) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); } return [a, b, c, d]; };
  const len = subs => subs.reduce((L, s) => { for (let i = 1; i < s.length; i++) L += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); return L; }, 0);
  const rnd = n => { n = Math.imul(n ^ 0x9E3779B9, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16; return (n >>> 0) / 4294967296 * 2 - 1; };
  const noise = (seed, u) => { const i = Math.floor(u), f = u - i, w = f * f * (3 - 2 * f); return rnd(seed * 7919 + i) * (1 - w) + rnd(seed * 7919 + i + 1) * w; };
  function wobble(subs, seed, amp = 1.5, ox = 0, oy = 0) {
    return subs.map((s, k) => { let L = 0; return s.map((p, i) => { if (i) L += Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]); return [p[0] + ox + amp * noise(seed + k * 31, L / 26) + .35 * amp * noise(seed + k * 31 + 5, L / 9), p[1] + oy + amp * noise(seed + k * 31 + 9, L / 26) + .35 * amp * noise(seed + k * 31 + 13, L / 9)]; }); });
  }
  // marker hatching inside a closed shape (even-odd), oblique lines
  function hatch(subs, step = 11) {
    const co = Math.cos(.9), si = Math.sin(.9), R = subs.map(s => s.map(([x, y]) => [x * co + y * si, -x * si + y * co])), [a, b, c, d] = bbox(R), out = []; let flip = false;
    for (let v = b + step * .6; v < d; v += step) {
      const xs = []; for (const s of R) for (let i = 0; i < s.length; i++) { const p = s[i], q = s[(i + 1) % s.length]; if ((p[1] <= v) !== (q[1] <= v)) xs.push(p[0] + (v - p[1]) / (q[1] - p[1]) * (q[0] - p[0])); }
      xs.sort((m, n) => m - n);
      for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 8) { const u = [xs[i] + 3, xs[i + 1] - 3]; if (flip) u.reverse(); const pts = []; const n = Math.max(1, Math.ceil((xs[i + 1] - xs[i]) / 8)); for (let j = 0; j <= n; j++) { const X = u[0] + (u[1] - u[0]) * j / n; pts.push([X * co - v * si, X * si + v * co]); } out.push(pts); }
      flip = !flip;
    }
    return out.length > 80 ? [] : out;
  }
  const tf = (subs, t) => t ? subs.map(s => s.map(([x, y]) => [t.x + (t.fx ? (t.w - x) : x) * t.s, t.y + y * t.s])) : subs;
  // final geometry (world coordinates) of a path stroke event "s"
  function build(ev, o) {
    const base = tf(parse(ev.d), ev.tf), seed = ev.sid * 101 + 3;
    const w = wobble(base, seed, 1.5, o.x, o.y);
    const h = ev.hatch ? wobble(hatch(base), seed + 50, 1.2, o.x, o.y) : [];
    return { main: w, second: wobble(base, seed + 77, 1.7, o.x + .7, o.y + .5), hatch: h };
  }
  // world: pages of 3x2 boxes, laid out in square shells, snake order
  const PW = 1620, PH = 840, GX = 160, GY = 110, SW = 400, SH = 300;
  function pagePos(k) { const s = Math.floor(Math.sqrt(k)); let r = k - s * s; if (s % 2 === 0) r = 2 * s - r; const [c, w] = r <= s ? [s, r] : [2 * s - r, s]; return { x: c * (PW + GX), y: w * (PH + GY) }; }
  function slotRect(page, slot, span = 1) { const p = pagePos(page); return { x: p.x + 40 + (slot % 3) * 570, y: p.y + 40 + Math.floor(slot / 3) * 460, w: span === 2 ? 840 : 400, h: SH }; }
  const ease = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (u * (6 * u - 15) + 10);
  g.Ink = { parse, bbox, len, wobble, hatch, tf, build, pagePos, slotRect, ease, PW, PH, GX, GY, SW, SH, INK: '#1d1b19', ACC: '#e8503a', PAPER: '#faf5ea', LW: 5.2, FONT: '"Chalkboard SE","Marker Felt","Comic Sans MS",cursive' };
  if (typeof module !== 'undefined') module.exports = g.Ink;
})(typeof globalThis !== 'undefined' ? globalThis : this);
