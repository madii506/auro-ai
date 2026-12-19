/* AURO ascii engine. Everything visual on the page is characters, drawn by these functions. */
(function () {
  'use strict';
  const AS = {};
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  AS.esc = esc;

  // ---------- the mascot: a rounded head with two oval eyes, and a 3D halo (a torus) that spins above it
  const HEAD_RAMP = ' .:░▒▓█';
  const HALO_RAMP = '.,-~:;=!*#$@';
  function sdRoundRect(x, y, hw, hh, r) { const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; }
  AS.head = function (C, R, t, o = {}) {
    // units: head half-width = 1. x in [-1.3,1.3], y in [-1.95,1.2]
    const x0 = -1.3, x1 = 1.3, y0 = -1.9, y1 = 1.12; const sx = (x1 - x0) / C, sy = (y1 - y0) / R;
    const buf = new Array(C * R).fill(' '), zb = new Float32Array(C * R).fill(-1e9);
    const blink = o.blink || 0; const eyeRy = 0.326 * (1 - 0.9 * blink), eyeRx = 0.185;
    const dead = !!o.dead;
    for (let j = 0; j < R; j++) {
      const y = y0 + (j + 0.5) * sy;
      for (let i = 0; i < C; i++) {
        const x = x0 + (i + 0.5) * sx;
        const d = sdRoundRect(x, y - 0.0, 1.0, 1.0, 0.587);
        if (d > 0.02) continue;
        let inEye = false; let eyeEdge = 9;
        for (const ex of [-0.413, 0.413]) { const ux = (x - ex) / eyeRx, uy = (y - 0.065) / Math.max(eyeRy, 0.02); const q = ux * ux + uy * uy; if (q < 1) inEye = true; eyeEdge = Math.min(eyeEdge, Math.abs(Math.sqrt(q) - 1)); }
        if (dead && Math.abs(y - 0.065) < 0.05 && Math.abs(Math.abs(x) - 0.413) < 0.2) { buf[j * C + i] = '='; continue; }
        if (inEye && !(blink > 0.85)) { if (eyeEdge < 0.18) buf[j * C + i] = '.'; continue; }
        let lum = 1.02 - 0.22 * Math.max(0, (x + y) / 2) - (d > -0.1 ? 0.55 * (1 + d / 0.1) : 0) - (eyeEdge < 0.32 ? 0.35 * (1 - eyeEdge / 0.32) : 0);
        if ((j + Math.floor(t * 9)) % 23 === 0) lum -= 0.18; // a slow scan line rolling down the face
        buf[j * C + i] = HEAD_RAMP[clamp(Math.round(lum * (HEAD_RAMP.length - 1)), 1, HEAD_RAMP.length - 1)];
      }
    }
    // halo: torus centred above the head, tilted toward the viewer, bobbing, with bands that travel around it
    const Rm = 0.78, rm = 0.075, cy = -1.48 + 0.035 * Math.sin(t * 1.3), tilt = 0.26 + 0.04 * Math.sin(t * 0.7);
    const ct = Math.cos(tilt), st = Math.sin(tilt); const spin = t * 1.1; const L = [Math.cos(t * 0.9) * 0.6, -0.75, -0.35]; const Ln = Math.hypot(...L);
    for (let a = 0; a < 6.2832; a += 0.035) {
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let b = 0; b < 6.2832; b += 0.3) {
        const cb = Math.cos(b), sb = Math.sin(b);
        const px = (Rm + rm * cb) * ca, py = rm * sb, pz = (Rm + rm * cb) * sa; // ring in the xz plane
        const nx = cb * ca, ny = sb, nz = cb * sa;
        const y = py * ct - pz * st, z = py * st + pz * ct; const ny2 = ny * ct - nz * st, nz2 = ny * st + nz * ct;
        const X = px, Y = cy + y; const i = Math.floor((X - x0) / sx), j = Math.floor((Y - y0) / sy); if (i < 0 || i >= C || j < 0 || j >= R) continue;
        const k = j * C + i; if (z < zb[k]) continue; zb[k] = z;
        let lum = (nx * L[0] + ny2 * L[1] + nz2 * L[2]) / Ln; lum = 0.35 + 0.65 * Math.max(0, lum);
        lum *= 0.72 + 0.28 * Math.sin(8 * a - spin * 3);
        buf[k] = dead ? (lum > 0.5 ? '-' : '.') : HALO_RAMP[clamp(Math.round(lum * (HALO_RAMP.length - 1)), 0, HALO_RAMP.length - 1)];
      }
    }
    // a rare glitch: one row slides sideways for a frame
    const rows = []; for (let j = 0; j < R; j++) rows.push(buf.slice(j * C, j * C + C).join(''));
    if (o.glitch != null && o.glitch >= 0 && o.glitch < R) { const g = o.glitch, sh = o.shift || 2; rows[g] = (rows[g].slice(sh) + rows[g].slice(0, sh)); }
    return rows.join('\n');
  };

  // ---------- the heart monitor: a sweep line like a bedside monitor (the head writes left to right, a gap runs ahead of it)
  AS.Ecg = class {
    constructor(rows) { this.rows = rows; this.cols = 0; this.ys = []; this.head = 0; this.t = 0; this.last = 0; }
    resize(cols) { if (cols === this.cols) return; this.cols = cols; this.ys = new Array(cols).fill(null); this.head = 0; }
    wave(ph, kind) {
      if (kind === 'dead') return 0;
      if (kind === 'standby') return ph > 0.48 && ph < 0.52 ? 0.12 * Math.sin((ph - 0.48) / 0.04 * Math.PI) : 0;
      const g = (c, w, a) => a * Math.exp(-((ph - c) * (ph - c)) / (2 * w * w));
      return g(0.16, 0.025, 0.14) - g(0.285, 0.008, 0.16) + g(0.305, 0.009, 1.0) - g(0.33, 0.01, 0.32) + g(0.55, 0.045, 0.26);
    }
    step(dt, bpm, kind) {
      if (!this.cols) return; const speed = 34; // columns per second
      const period = kind === 'standby' ? 3 : 60 / Math.max(30, bpm);
      let adv = dt * speed; while (adv > 0) {
        const n = Math.min(1, adv); adv -= n; this.t += n / speed;
        const ph = (this.t % period) / period; const jitter = kind === 'irregular' ? 0.05 * Math.sin(this.t * 7.3) : 0;
        const v = this.wave(clamp(ph + jitter, 0, 1), kind);
        const y = Math.round((1 - (v + 0.4) / 1.5) * (this.rows - 1));
        this.head = (this.head + 1) % this.cols; this.ys[this.head] = clamp(y, 0, this.rows - 1);
      }
    }
    render() {
      const C = this.cols, Rr = this.rows; const g = Array.from({ length: Rr }, () => new Array(C).fill(' '));
      for (let i = 0; i < C; i++) {
        const ahead = (i - this.head + C) % C; if (ahead > 0 && ahead <= 4) continue; // the erase gap
        const y = this.ys[i]; if (y == null) continue; const yp = this.ys[(i - 1 + C) % C];
        if (yp != null && Math.abs(y - yp) > 1 && ((this.head - i + C) % C) < C - 5) { const a = Math.min(y, yp), b = Math.max(y, yp); for (let r = a + 1; r < b; r++) g[r][i] = '│'; }
        g[y][i] = i === this.head ? '█' : (yp == null || yp === y ? '─' : (yp > y ? '╱' : '╲'));
      }
      return g.map(r => r.join('')).join('\n');
    }
  };

  // ---------- sparklines: two rows of block characters, 16 levels
  const BL = ' ▁▂▃▄▅▆▇█';
  AS.spark = function (vals, w) {
    if (!vals || vals.length < 2) return '';
    const pts = Array.from({ length: w }, (_, i) => vals[Math.round(i * (vals.length - 1) / Math.max(1, w - 1))]);
    const lo = Math.min(...pts), hi = Math.max(...pts), sp = hi - lo || 1; let top = '', bot = '';
    for (const p of pts) { const lv = Math.round((p - lo) / sp * 15) + 1; bot += BL[Math.min(8, lv)]; top += lv > 8 ? BL[lv - 8] : ' '; }
    return top + '\n' + bot;
  };

  // ---------- stacked bar (cash / yield / growth) as coloured spans
  AS.bar = function (parts, w) {
    let out = '', used = 0; const cls = ['c', 'y', 'g'];
    parts.forEach((p, i) => { const n = i === parts.length - 1 ? Math.round(p / 100 * w) : Math.round(p / 100 * w); if (n > 0) out += `<span class="${cls[i]}">${'█'.repeat(n)}</span>`; used += n; });
    if (used < w) out += `<span class="dim">${'░'.repeat(w - used)}</span>`;
    return out;
  };
  AS.meter = function (frac, w, ch = '█', off = '░') { const n = Math.round(clamp(frac, 0, 1) * w); return ch.repeat(n) + off.repeat(w - n); };

  // ---------- ring chart of holdings
  AS.ring = function (parts, C, R, label) {
    const g = []; const total = parts.reduce((s, p) => s + p.v, 0) || 1; let acc = 0; const segs = parts.map(p => { const a0 = acc / total; acc += p.v; return { ...p, a0, a1: acc / total }; });
    const asp = 0.55; // cells are taller than wide
    for (let j = 0; j < R; j++) { let row = ''; for (let i = 0; i < C; i++) {
      const x = (i + 0.5 - C / 2) / (C / 2), y = (j + 0.5 - R / 2) / (R / 2); const r = Math.hypot(x, y);
      if (r > 0.98 || r < 0.6) { row += ' '; continue; }
      let a = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1; const s = segs.find(z => a >= z.a0 && a < z.a1) || segs[segs.length - 1];
      row += s && s.v > 0 ? `<span class="${s.cls}">${s.ch}</span>` : '<span class="dim">·</span>';
    } g.push(row); }
    if (label) { const j = Math.floor(R / 2); const L = label.slice(0, Math.floor(C * 0.5)); const st = Math.floor((C - L.length) / 2); const cells = []; let k = 0; const re = /<span[^>]*>.<\/span>|./g; let m; while ((m = re.exec(g[j])) !== null) cells.push(m[0]); for (let i = 0; i < L.length; i++) cells[st + i] = esc(L[i]); g[j] = cells.join(''); }
    void asp; return g.join('\n');
  };

  // ---------- the loop diagram, with a packet travelling round it
  AS.flow = function (W, t) {
    const boxes = ['1 EARN', '2 INVEST', '3 PAY', '4 THINK']; const bw = Math.max(10, Math.floor((W - 3 * 6) / 4)); const gap = Math.floor((W - 4 * bw) / 3);
    const L = Array.from({ length: 7 }, () => new Array(W).fill(' '));
    const put = (r, c, s) => { for (let i = 0; i < s.length; i++) if (c + i >= 0 && c + i < W) L[r][c + i] = s[i]; };
    const xs = boxes.map((_, i) => i * (bw + gap));
    boxes.forEach((b, i) => { const x = xs[i]; put(0, x, '┌' + '─'.repeat(bw - 2) + '┐'); const pad = bw - 2 - b.length; put(1, x, '│' + ' '.repeat(Math.floor(pad / 2)) + b + ' '.repeat(Math.ceil(pad / 2)) + '│'); put(2, x, '└' + '─'.repeat(Math.floor((bw - 2) / 2)) + (i === 0 || i === 3 ? '┬' : '─') + '─'.repeat(Math.ceil((bw - 2) / 2) - 1) + '┘'); if (i < 3 && gap > 0) { put(1, x + bw, '─'.repeat(Math.max(0, gap - 1)) + '▶'); } });
    const c0 = xs[0] + Math.floor(bw / 2), c3 = xs[3] + Math.floor(bw / 2);
    put(3, c0, '│'); put(3, c3, '│'); put(4, c0, '└' + '─'.repeat(c3 - c0 - 1) + '┘'); put(4, c0 + Math.floor((c3 - c0) / 2) - 9, ' every 30 minutes ');
    L[3][c0] = '▲';
    // the packet's path: along row 1 through the boxes, down on the right, back along row 4, up on the left
    const path = []; for (let c = xs[0] + 1; c < xs[3] + bw - 1; c++) path.push([1, c]); path.push([2, c3], [3, c3]); for (let c = c3; c >= c0; c--) path.push([4, c]); path.push([3, c0], [2, c0]);
    const p = path[Math.floor(t) % path.length]; const step = p[0] === 1 ? Math.max(0, xs.findIndex((x, i) => p[1] >= x && p[1] < (xs[i + 1] || W))) : -1;
    const rows = L.map(r => r.map(esc));
    rows[p[0]][p[1]] = '<b class="pk">●</b>';
    return { html: rows.slice(0, 5).map(r => r.join('')).join('\n'), step };
  };

  // ---------- the grave
  AS.grave = function (born, died) {
    const W = 29; const row = s => '    |' + s.padEnd(W).slice(0, W) + '|';
    const mid = s => ' '.repeat(Math.max(0, Math.floor((W - s.length) / 2))) + s;
    const halo = ['          .-~~~~~~~~~~~~~-.', '         (    .-------.    )', '          `~-._________.-~`', ''];
    return [
      ...halo,
      '     ' + '_'.repeat(W),
      '    /' + ' '.repeat(W) + '\\',
      row(''), row(mid('A  U  R  O')), row(''), row(mid('an AI that had to')), row(mid('invest to stay alive')), row(''),
      row('    born   ' + (born || '—')), row('    died   ' + (died || '—')), row(''),
      row(mid('ran out of runway.')), row(''), row(mid('revive me: send my')), row(mid('wallet one month')), row(mid('of bills.')), row(''),
      ',,,,|' + '_'.repeat(W) + '|,,,,',
      "'".repeat(W + 10),
    ];
  };

  // ---------- flatline for the death simulation
  AS.flat = function (W) { return '─'.repeat(W); };

  // ---------- text scramble (section titles type themselves in)
  const GL = '#%&@*+=-:;<>/\\|01';
  AS.scramble = function (el, ms = 620) {
    const final = el.dataset.final || el.textContent; el.dataset.final = final; const t0 = performance.now();
    const tick = now => { const k = clamp((now - t0) / ms, 0, 1); const n = Math.floor(final.length * k); let s = final.slice(0, n); for (let i = n; i < final.length; i++) s += final[i] === ' ' ? ' ' : GL[(Math.random() * GL.length) | 0]; el.textContent = s; if (k < 1) requestAnimationFrame(tick); else el.textContent = final; };
    requestAnimationFrame(tick);
  };

  // ---------- the air: characters drifting up like bubbles in a life-support tank, plus sparks that re-roll
  AS.air = function (cv) {
    const ctx = cv.getContext('2d'); let W = 0, H = 0, dpr = 1, P = [], S = [], run = true, last = 0, raf = 0, mx = -1e4, my = -1e4; const RAD = 120;
    const CH = ['.', '·', '°', 'o', '+', ':'];
    const size = () => { dpr = Math.min(1.5, window.devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); const n = Math.round(Math.min(90, W * H / 16000)); P = Array.from({ length: n }, () => mk(true)); S = Array.from({ length: Math.round(n / 3) }, () => ({ x: Math.random() * W, y: Math.random() * H, c: CH[(Math.random() * CH.length) | 0], life: (Math.random() * 40) | 0 })); };
    const mk = (any) => ({ x: Math.random() * W, y: any ? Math.random() * H : H + 10, v: 6 + Math.random() * 16, w: Math.random() * 6.28, a: 0.05 + Math.random() * 0.16, c: CH[(Math.random() * CH.length) | 0], cy: Math.random() < 0.08, len: 2 + ((Math.random() * 4) | 0) });
    const frame = now => {
      raf = requestAnimationFrame(frame); if (!run || now - last < 41) return; const dt = Math.min(0.1, (now - last) / 1000 || 0.04); last = now;
      ctx.clearRect(0, 0, W, H); ctx.font = '12px "Geist Mono", monospace'; ctx.textBaseline = 'middle';
      for (const p of P) { p.y -= p.v * dt; p.w += dt; p.x += Math.sin(p.w) * 0.25; if (p.y < -20) Object.assign(p, mk(false));
        const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy); let glow = 0; if (d < RAD && d > 0.1) { const k = 1 - d / RAD; p.x += dx / d * k * 3.2; p.y += dy / d * k * 2.4; glow = k; }
        for (let k = 0; k < p.len; k++) { const al = Math.min(0.9, p.a * (1 - k / p.len) * (1 + glow * 4)); ctx.fillStyle = (p.cy || glow > 0.25) && k === 0 ? `rgba(25,230,240,${Math.min(0.95, al * 2.2)})` : `rgba(242,242,239,${al})`; ctx.fillText(k === 0 ? p.c : '.', p.x, p.y + k * 11); } }
      for (const s of S) { s.life--; if (s.life <= 0) { s.x = Math.random() * W; s.y = Math.random() * H; s.life = 8 + ((Math.random() * 46) | 0); } if (Math.random() < 0.3) s.c = CH[(Math.random() * CH.length) | 0]; ctx.fillStyle = `rgba(160,43,242,${0.05 + 0.12 * Math.random()})`; ctx.fillText(s.c, s.x, s.y); }
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    size(); addEventListener('resize', size); document.addEventListener('visibilitychange', () => { run = !document.hidden; }); raf = requestAnimationFrame(frame);
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mx = e.clientX; my = e.clientY; } }, { passive: true }); document.addEventListener('mouseleave', () => { mx = my = -1e4; });
  };

  window.AS = AS;
})();
