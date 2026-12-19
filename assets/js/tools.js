/* AURO tools: the survival simulator, the income calculator and the rebalancer. All of them run my rules in your browser. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const S = window.AURO, AS = window.AS, esc = AS.esc;
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const P = () => S.policy, M = () => S.math, F = () => S.fmt;
  const DPM = 365 / 12;
  const logScale = (x, lo, hi) => lo * Math.pow(hi / lo, x / 1000);
  const unLog = (v, lo, hi) => Math.round(1000 * Math.log(v / lo) / Math.log(hi / lo));
  const big = v => v == null || !isFinite(v) ? '—' : v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(v >= 1e7 ? 1 : 2) + 'M' : v >= 1e4 ? '$' + (v / 1e3).toFixed(v >= 1e5 ? 0 : 1) + 'K' : F().usd(v);
  const num = v => Math.round(v).toLocaleString('en-US');
  const priced = () => { const mk = S.market; return !!(mk && mk.assets && mk.assets.some(a => a.usd != null)); };
  const ch7Map = () => { const o = {}; for (const a of ((S.market && S.market.assets) || [])) o[a.sym] = a.ch7; return o; };
  const width = el => S.cols(el);

  // ---------------------------------------------------------------- the planner, ported line for line from api/auro.js
  function targets(modeId, value, ch7, tilt) {
    const p = P(), A = p.assets, mode = p.modes.find(m => m.id === modeId); const CASH = A.find(a => a.role === 'cash'), YIELD = A.find(a => a.role === 'yield'), GROWTH = A.filter(a => a.role === 'growth');
    const t = {}; t[CASH.sym] = value * mode.cash / 100; t[YIELD.sym] = value * mode.yield / 100;
    let w = GROWTH.map(g => Math.max(0.5, Math.min(1.5, 1 + (ch7[g.sym] || 0) / 100)) + ((tilt || {})[g.sym] || 0) / 100);
    w = w.map(x => Math.max(0, x)); const sw = w.reduce((a, b) => a + b, 0) || 1; GROWTH.forEach((g, i) => { t[g.sym] = value * mode.growth / 100 * w[i] / sw; });
    return { t, w: Object.fromEntries(GROWTH.map((g, i) => [g.sym, w[i]])) };
  }
  function plan(cur, value, tgt) {
    const p = P(), T = p.trade; const diff = p.assets.map(a => ({ sym: a.sym, d: (tgt[a.sym] || 0) - (cur[a.sym] || 0) }));
    const thresh = Math.max(T.minUsd, value * T.driftPct / 100), cap = value * T.maxPerCyclePct / 100; const swaps = []; let moved = 0;
    const over = diff.filter(x => x.d < -thresh).sort((a, b) => a.d - b.d), under = diff.filter(x => x.d > thresh).sort((a, b) => b.d - a.d);
    while (over.length && under.length && swaps.length < T.maxSwaps && moved < cap) { const o = over[0], u = under[0]; const usd = Math.min(-o.d, u.d, cap - moved); if (usd < T.minUsd) break; swaps.push({ from: o.sym, to: u.sym, usd }); moved += usd; o.d += usd; u.d -= usd; if (-o.d <= thresh) over.shift(); if (u.d <= thresh) under.shift(); }
    return { swaps, thresh, cap, moved };
  }
  S.planner = { targets, plan };

  // ================================================================ 06 · survival simulator
  function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const SIM = { seed: 1 + Math.floor(Math.random() * 999999), trend: 0, src: null, res: null, job: 0, ran: false, seen: false };
  const D = 365, PATHS = 500, COST = 0.0025;
  const simStart = () => { const x = +$('#sim-v').value; const v = logScale(x, 10, 20000); return v < 100 ? Math.round(v) : v < 1000 ? Math.round(v / 5) * 5 : Math.round(v / 50) * 50; };
  const simIncome = () => { const x = +$('#sim-i').value; if (x <= 0) return 0; const v = 0.1 * Math.pow(10, 4 * (x - 1) / 999); return v < 1 ? Math.round(v * 100) / 100 : v < 10 ? Math.round(v * 10) / 10 : Math.round(v); };
  const walletOk = () => { const st = S.state; return !!(st && st.wallet && !st.dead && st.valueUsd > 0 && st.holdings); };
  function prep(trend) {
    const mk = S.market, p = P(); if (!mk || !mk.assets) return { err: 'feed' };
    const series = p.assets.map(a => { const x = mk.assets.find(z => z.sym === a.sym); return x && x.spark30 && x.spark30.length >= 30 && x.spark30.every(v => v > 0) ? x.spark30 : null; });
    if (series.some(s => !s)) return { err: 'history' };
    const sol = mk.assets.find(a => a.sym === 'SOL'); if (!sol || !sol.usd) return { err: 'feed' };
    const n = Math.min(...series.map(s => s.length)) - 1;
    const R = series.map(s => { const r = new Float64Array(n), off = s.length - 1 - n; for (let k = 0; k < n; k++) r[k] = Math.log(s[off + k + 1] / s[off + k]); return r; });
    const mean = R.map(r => r.reduce((a, b) => a + b, 0) / n); const y = (mk.assets.find(a => a.role === 'yield') || {}).apy;
    return { R, mean, n, steps: Math.max(1, Math.round(n / 30)), yieldDay: y ? Math.log(1 + y) / 365 : 0, trend, solUsd: sol.usd };
  }
  function startAlloc(V, solUsd) {
    const p = P(); if (SIM.src === 'wallet' && walletOk()) return p.assets.map(a => { const h = S.state.holdings.find(x => x.sym === a.sym); return h && h.usd ? h.usd : 0; });
    const pm = M().pickMode(V, solUsd); const { t } = targets(pm.mode.id, V, ch7Map(), {}); return p.assets.map(a => t[a.sym] || 0);
  }
  function runPaths(cfg, out, from, to) {
    const p = P(), A = p.assets, nA = A.length, modes = p.modes; const idx = Object.fromEntries(A.map((a, i) => [a.sym, i]));
    const iCash = A.findIndex(a => a.role === 'cash'), iYield = A.findIndex(a => a.role === 'yield'), iSol = idx.SOL; const G = A.map((a, i) => a.role === 'growth' ? i : -1).filter(i => i >= 0);
    const payOrder = [iCash, ...G.filter(i => i !== iSol), iYield, iSol]; const r = new Float64Array(nA); const sum = h => { let s = 0; for (let i = 0; i < nA; i++) s += h[i]; return s; };
    for (let path = from; path < to; path++) {
      const rnd = rng(cfg.seed * 7919 + path * 104729); const h = cfg.start.slice(); let solPx = cfg.solUsd, acc = 0, dead = -1, mi = 0; const mom = G.map(() => []);
      const base = path * (D + 1); out.vals[base] = sum(h);
      for (let d = 1; d <= D; d++) {
        r.fill(0); for (let s = 0; s < cfg.steps; s++) { const k = (rnd() * cfg.n) | 0; for (let a = 0; a < nA; a++) r[a] += cfg.R[a][k] - (cfg.trend ? 0 : cfg.mean[a]); }
        if (!cfg.trend) r[iYield] += cfg.yieldDay;
        for (let a = 0; a < nA; a++) h[a] *= Math.exp(r[a]); solPx *= Math.exp(r[iSol]);
        G.forEach((a, j) => { mom[j].push(r[a]); if (mom[j].length > 7) mom[j].shift(); });
        h[iSol] += cfg.income; // rewards arrive in SOL
        let V = sum(h); const pm = M().pickMode(V, solPx); mi = modes.indexOf(pm.mode); const b = M().burn(pm.mode, solPx);
        acc += b.host + b.think; h[iSol] -= b.fees; if (h[iSol] < 0) { h[iCash] += h[iSol]; h[iSol] = 0; }
        V = sum(h); const ch7 = {}; G.forEach((a, j) => { ch7[A[a].sym] = (Math.exp(mom[j].reduce((x, y) => x + y, 0)) - 1) * 100; });
        const cur = {}; A.forEach((a, i) => { cur[a.sym] = h[i]; }); const pl = plan(cur, V, targets(pm.mode.id, V, ch7, {}).t);
        for (const sw of pl.swaps) { h[idx[sw.from]] -= sw.usd; h[idx[sw.to]] += sw.usd * (1 - COST); }
        if (d % 30 === 0) { V = sum(h); if (V < acc) { dead = d; break; } let need = acc; for (const i of payOrder) { if (need <= 0) break; const take = Math.min(Math.max(0, h[i]), need); h[i] -= take; need -= take; } acc = 0; }
        out.vals[base + d] = Math.max(0, sum(h));
      }
      if (dead > 0) for (let d = dead; d <= D; d++) out.vals[base + d] = 0;
      out.death[path] = dead; out.endMode[path] = dead > 0 ? -1 : mi;
    }
  }
  function pctAt(out, done, d) { const a = new Float64Array(done); for (let i = 0; i < done; i++) a[i] = out.vals[i * (D + 1) + d]; a.sort(); const q = k => a[Math.min(done - 1, Math.floor(k * (done - 1) + 0.5))]; return [q(0.05), q(0.25), q(0.5), q(0.75), q(0.95)]; }
  function drawFan(out, done, cfg, Wforce, Hforce) {
    const el = $('#sim-fan'); const W = Wforce || Math.min(150, width(el)), H = Hforce || (innerWidth < 560 ? 15 : 19), ax = 7, cw = W - ax; if (cw < 20) return '';
    const days = Array.from({ length: cw }, (_, c) => Math.round(c * D / (cw - 1))); const Q = days.map(d => pctAt(out, done, d));
    const billLine = M().burn(P().modes[P().modes.length - 1], cfg.solUsd).perDay * 30;
    const hiV = Math.max(cfg.V0 * 1.15, ...Q.map(q => q[4])); const loV = Math.max(1, Math.min(billLine * 0.4, cfg.V0 * 0.5));
    const L0 = Math.log10(loV), L1 = Math.log10(hiV); const row = v => H - 1 - Math.round(Math.min(1, Math.max(0, (Math.log10(Math.max(loV, v)) - L0) / (L1 - L0))) * (H - 1));
    const G = Array.from({ length: H }, () => new Array(cw).fill(null));
    Q.forEach((q, c) => { const r5 = row(q[0]), r25 = row(q[1]), r50 = row(q[2]), r75 = row(q[3]), r95 = row(q[4]); for (let y = r95; y <= r5; y++) G[y][c] = 'o'; for (let y = r75; y <= r25; y++) G[y][c] = 'q'; G[r50][c] = 'm'; });
    const rb = row(billLine); for (let c = 0; c < cw; c++) if (!G[rb][c]) G[rb][c] = 'b';
    const labels = {}; for (let e = Math.ceil(L0); e <= Math.floor(L1); e++) { const v = Math.pow(10, e); labels[row(v)] = v >= 1e6 ? '$' + v / 1e6 + 'M' : v >= 1e3 ? '$' + v / 1e3 + 'K' : '$' + v; }
    const CH = { o: '░', q: '▓', m: '█', b: '─' }, CL = { o: 'o', q: 'q', m: 'md', b: 'dl' };
    const lines = G.map((r, y) => { let s = `<span class="ax">${(labels[y] || '').padStart(ax - 2)} ${labels[y] ? '┤' : '│'}</span>`; let run = '', cls = null; const flush = () => { if (run) s += cls ? `<span class="${CL[cls]}">${run}</span>` : run; run = ''; }; for (const c of r) { const k = c || null; if (k !== cls) { flush(); cls = k; } run += k ? CH[k] : ' '; } flush(); return s; });
    let axis = ' '.repeat(ax - 1) + '└' + '─'.repeat(cw); const tick = new Array(cw + ax).fill(' '); [[0, 'now'], [91, '3m'], [182, '6m'], [274, '9m'], [365, '1y']].forEach(([d, l]) => { const c = ax + Math.round(d / D * (cw - 1)); const st = Math.min(cw + ax - l.length, Math.max(ax, c - (d === 365 ? l.length - 1 : 0))); for (let i = 0; i < l.length; i++) tick[st + i] = l[i]; });
    const html = lines.join('\n') + `\n<span class="ax">${axis}\n${tick.join('')}</span>`; if (!Wforce) el.innerHTML = html; return html;
  }
  function stats(out, cfg) {
    const n = PATHS, dth = out.death; const alive = d => { let k = 0; for (let i = 0; i < n; i++) if (dth[i] < 0 || dth[i] > d) k++; return k / n * 100; };
    const end = Array.from({ length: n }, (_, i) => out.vals[i * (D + 1) + D]).sort((a, b) => a - b); const med = end[Math.floor(n / 2)];
    const dd = Array.from(dth).filter(x => x > 0).sort((a, b) => a - b); const a90 = alive(90), a365 = alive(365);
    const tiles = [
      ['ALIVE AFTER 90 DAYS', a90, v => v.toFixed(1) + '%', `${Math.round(a90 * n / 100)} of ${n} futures`, a90 >= 80 ? 'good' : a90 < 50 ? 'bad' : ''],
      ['ALIVE AFTER 1 YEAR', a365, v => v.toFixed(1) + '%', `${Math.round(a365 * n / 100)} of ${n} futures`, a365 >= 80 ? 'good' : a365 < 50 ? 'bad' : ''],
      ['MEDIAN WORTH AT 1 YEAR', med, v => big(v), `started at ${big(cfg.V0)}`, med >= cfg.V0 ? 'good' : med <= 0 ? 'bad' : ''],
      ['IF I DIE, MOST LIKELY', dd.length ? dd[Math.floor(dd.length / 2)] : null, v => v == null ? 'NEVER' : 'DAY ' + Math.round(v), dd.length ? `${dd.length} futures end, median shown` : `0 of ${n} futures end`, dd.length ? 'bad' : 'good'],
    ];
    $('#sim-stats').innerHTML = tiles.map((t, i) => `<div class="stat"><div class="l">${t[0]}</div><div class="v ${t[4]}" data-k="${i}">—</div><div class="s">${t[3]}</div></div>`).join('');
    tiles.forEach((t, i) => { const el = $(`#sim-stats [data-k="${i}"]`); if (t[1] == null) el.textContent = t[2](null); else S.count(el, t[1], t[2], 900); });
    // deaths by month
    const byM = new Array(12).fill(0); for (const x of dth) if (x > 0) byM[Math.min(11, Math.floor((x - 1) / 30))]++; const never = n - dd.length; const mx = Math.max(1, ...byM, never); const BW = innerWidth < 560 ? 14 : 24;
    const bar = (k, cls, top = mx) => { const n = Math.max(0, Math.min(BW, Math.round(k / Math.max(1, top) * BW))); return `<span class="${cls}">${'█'.repeat(n)}</span>${'░'.repeat(BW - n)}`; };
    $('#sim-death').innerHTML = byM.map((k, i) => `month ${String(i + 1).padStart(2)}  ${bar(k, 'vi')}  <b>${String(k).padStart(3)}</b>  ${(k / n * 100).toFixed(1).padStart(5)}%`).join('\n') + `\nnever     ${bar(never, 'cy')}  <b>${String(never).padStart(3)}</b>  ${(never / n * 100).toFixed(1).padStart(5)}%`;
    const modes = P().modes; const byMode = new Array(modes.length).fill(0); let dead = 0; for (const m of out.endMode) m < 0 ? dead++ : byMode[m]++;
    const mx2 = Math.max(1, ...byMode, dead);
    $('#sim-modes').innerHTML = modes.map((m, i) => `${m.label.padEnd(12)}${bar(byMode[i], 'cy', mx2)}  <b>${String(byMode[i]).padStart(3)}</b>  ${(byMode[i] / n * 100).toFixed(1).padStart(5)}%`).join('\n') + `\n${'DEAD'.padEnd(12)}${bar(dead, 'vi', mx2)}  <b>${String(dead).padStart(3)}</b>  ${(dead / n * 100).toFixed(1).padStart(5)}%\n\n<span class="dim">brain at year end follows the mode: ${modes.map(m => M().tierOf(m.tier).name).join(' · ')}</span>`;
  }
  function simLabels() {
    const v = walletOk() && SIM.src === 'wallet' ? S.state.valueUsd : simStart(); $('#sim-v0').textContent = F().usd(v) + (SIM.src === 'wallet' && walletOk() ? ' · my wallet' : '');
    const i = simIncome(); $('#sim-i0').textContent = i ? F().usd(i) + ' a day' : '$0 a day'; $('#sim-seed').textContent = 'SEED ' + SIM.seed;
    $('#sim-t0').textContent = SIM.trend ? 'LAST MONTH REPEATS' : 'VOLATILITY ONLY'; $('#sim-v').disabled = SIM.src === 'wallet' && walletOk();
    const src = $('#sim-src'); if (walletOk()) { src.innerHTML = `<button type="button" data-src="slider" class="${SIM.src !== 'wallet' ? 'on' : ''}">SLIDER</button><button type="button" data-src="wallet" class="${SIM.src === 'wallet' ? 'on' : ''}">MY WALLET ${F().usd(S.state.valueUsd)}</button>`; } else src.innerHTML = '';
  }
  function runSim(animate) {
    if (!P()) return; simLabels(); const job = ++SIM.job; const pr = prep(SIM.trend); const fan = $('#sim-fan');
    if (pr.err) { $('#sim-st').textContent = '● FEED OFFLINE'; $('#sim-st').className = 'st off'; $('#sim-prog').textContent = 'WAITING FOR PRICES'; fan.innerHTML = `<span class="msg">The simulator needs the last 30 days of prices for all five assets.\nThe price feed is offline right now, so there is nothing real to run.\n\nIt retries on its own every two minutes.</span>`; $$('#sim-stats .v').forEach(v => { v.textContent = '—'; v.className = 'v'; }); $$('#sim-stats .s').forEach(v => { v.textContent = 'waiting for prices'; }); $('#sim-death').innerHTML = '<span class="dim">waiting for prices</span>'; $('#sim-modes').innerHTML = '<span class="dim">waiting for prices</span>'; return; }
    $('#sim-st').className = 'st live'; $('#sim-st').textContent = '500 FUTURES';
    const V0 = SIM.src === 'wallet' && walletOk() ? S.state.valueUsd : simStart();
    const cfg = { ...pr, seed: SIM.seed, income: simIncome(), V0, start: startAlloc(V0, pr.solUsd) };
    const out = { vals: new Float32Array(PATHS * (D + 1)), death: new Int16Array(PATHS), endMode: new Int8Array(PATHS) };
    const chunk = animate && !RM ? 25 : PATHS; let done = 0; const t0 = performance.now();
    const step = () => {
      if (job !== SIM.job) return; const to = Math.min(PATHS, done + chunk); runPaths(cfg, out, done, to); done = to;
      drawFan(out, done, cfg); $('#sim-prog').textContent = done < PATHS ? `RUNNING ${done} / ${PATHS}` : `${PATHS} FUTURES · ${Math.round(performance.now() - t0)} MS`;
      if (done < PATHS) { (document.hidden ? setTimeout : requestAnimationFrame)(step); } else { SIM.res = { out, cfg }; stats(out, cfg); }
    };
    step(); SIM.ran = true;
  }
  S.sim = { full: (V0, income, W, H, trend) => { const pr = prep(trend ? 1 : 0); if (pr.err) return null; const cfg = { ...pr, seed: SIM.seed, income: income || 0, V0, start: startAlloc(V0, pr.solUsd) }; const out = { vals: new Float32Array(PATHS * (D + 1)), death: new Int16Array(PATHS), endMode: new Int8Array(PATHS) }; const t0 = performance.now(); runPaths(cfg, out, 0, PATHS); const n = PATHS, dth = out.death; const alive = d => { let k = 0; for (let i = 0; i < n; i++) if (dth[i] < 0 || dth[i] > d) k++; return k / n * 100; }; const end = Array.from({ length: n }, (_, i) => out.vals[i * (D + 1) + D]).sort((a, b) => a - b); const dd = Array.from(dth).filter(x => x > 0).sort((a, b) => a - b); return { html: drawFan(out, PATHS, cfg, W, H), a30: alive(30), a90: alive(90), a180: alive(180), a365: alive(365), med: end[Math.floor(n / 2)], deaths: dd.length, medDeath: dd.length ? dd[Math.floor(dd.length / 2)] : null, seed: SIM.seed, ms: Math.round(performance.now() - t0), solUsd: pr.solUsd, wallet: SIM.src === 'wallet' }; }, reseed: () => { SIM.seed = 1 + Math.floor(Math.random() * 999999); return SIM.seed; }, run: runSim, quick: (V0, income) => { const pr = prep(0); if (pr.err) return null; const cfg = { ...pr, seed: SIM.seed, income: income || 0, V0, start: (() => { const pm = M().pickMode(V0, pr.solUsd); const { t } = targets(pm.mode.id, V0, ch7Map(), {}); return P().assets.map(a => t[a.sym] || 0); })() }; const n = 200; const out = { vals: new Float32Array(n * (D + 1)), death: new Int16Array(n), endMode: new Int8Array(n) }; runPaths(cfg, out, 0, n); const alive = d => Array.from(out.death).filter(x => x < 0 || x > d).length / n * 100; return { n, a90: alive(90), a365: alive(365), solUsd: pr.solUsd }; }, setIncome: v => { $('#sim-i').value = v <= 0 ? 0 : Math.max(1, Math.min(1000, Math.round(1 + 999 * Math.log10(v / 0.1) / 4))); simLabels(); } };
  let simT = 0; const later = () => { simLabels(); clearTimeout(simT); simT = setTimeout(() => runSim(false), 260); };
  $('#sim-v').addEventListener('input', later); $('#sim-i').addEventListener('input', later);
  $('#sim-trend').addEventListener('click', e => { const b = e.target.closest('[data-trend]'); if (!b) return; SIM.trend = +b.dataset.trend; $$('#sim-trend button').forEach(x => x.classList.toggle('on', x === b)); runSim(true); });
  $('#sim-src').addEventListener('click', e => { const b = e.target.closest('[data-src]'); if (!b) return; SIM.src = b.dataset.src; runSim(true); });
  $('#sim-run').addEventListener('click', () => runSim(true));
  $('#sim-reroll').addEventListener('click', () => { SIM.seed = 1 + Math.floor(Math.random() * 999999); runSim(true); });
  document.addEventListener('auro:seen', e => { if (e.detail === 'sim') { SIM.seen = true; if (!SIM.ran) runSim(true); } });
  let lastMk = null; document.addEventListener('auro:data', () => { if (SIM.src == null && walletOk()) SIM.src = 'wallet'; simLabels(); if (SIM.seen && S.market !== lastMk) { lastMk = S.market; runSim(!SIM.res); } });
  addEventListener('resize', () => { if (SIM.res) drawFan(SIM.res.out, PATHS, SIM.res.cfg); });

  // ================================================================ 07 · income from creator fees (official pump.fun table, updated 7 December 2026)
  const FEES = { curve: [0.300, 0.950, 0, 1.250], tiers: [
    [0, 420, 0.300, 0.930, 0.020, 1.250], [420, 1470, 0.950, 0.050, 0.200, 1.200], [1470, 2460, 0.900, 0.050, 0.200, 1.150], [2460, 3440, 0.850, 0.050, 0.200, 1.100], [3440, 4420, 0.800, 0.050, 0.200, 1.050],
    [4420, 9820, 0.750, 0.050, 0.200, 1.000], [9820, 14740, 0.700, 0.050, 0.200, 0.950], [14740, 19650, 0.650, 0.050, 0.200, 0.900], [19650, 24560, 0.600, 0.050, 0.200, 0.850], [24560, 29470, 0.550, 0.050, 0.200, 0.800],
    [29470, 34380, 0.500, 0.050, 0.200, 0.750], [34380, 39300, 0.450, 0.050, 0.200, 0.700], [39300, 44210, 0.400, 0.050, 0.200, 0.650], [44210, 49120, 0.350, 0.050, 0.200, 0.600], [49120, 54030, 0.300, 0.050, 0.200, 0.550],
    [54030, 58940, 0.275, 0.050, 0.200, 0.525], [58940, 63860, 0.250, 0.050, 0.200, 0.500], [63860, 68770, 0.225, 0.050, 0.200, 0.475], [68770, 73681, 0.200, 0.050, 0.200, 0.450], [73681, 78590, 0.175, 0.050, 0.200, 0.425],
    [78590, 83500, 0.150, 0.050, 0.200, 0.400], [83500, 88400, 0.125, 0.050, 0.200, 0.375], [88400, 93330, 0.100, 0.050, 0.200, 0.350], [93330, 98240, 0.075, 0.050, 0.200, 0.325], [98240, Infinity, 0.050, 0.050, 0.200, 0.300]] };
  const tierAt = mcSol => FEES.tiers.find(t => mcSol >= t[0] && mcSol < t[1]) || FEES.tiers[FEES.tiers.length - 1];
  const solK = v => v >= 1000 ? (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'K' : String(v);
  const INC = { stage: 'swap', rewards: 0 };
  S.fees = { tierAt, FEES };
  function income() {
    const p = P(); if (!p) return; const su = S.solUsd(); const f = F();
    const mc = logScale(+$('#inc-mc').value, 5e3, 1e8), vol = logScale(+$('#inc-vol').value, 100, 5e7);
    $('#inc-mc0').textContent = big(mc); $('#inc-vol0').textContent = big(vol) + ' a day'; $('#inc-px').textContent = su ? 'SOL ' + f.usdP(su) : 'SOL —';
    $('#inc-mc').disabled = INC.stage === 'curve';
    const out = $('#inc-out');
    if (INC.stage === 'swap' && !su) { out.innerHTML = `The SOL price is offline, so I can't place a dollar market cap in pump.fun's SOL tiers.\n<b>It retries on its own.</b> The official table below still applies.`; $('#inc-tier').textContent = '—'; INC.rewards = 0; $('#inc-tab').innerHTML = ''; stepChart(null); feeTable(undefined); return; }
    const mcSol = su ? mc / su : null; const tier = INC.stage === 'curve' ? null : tierAt(mcSol); const rate = INC.stage === 'curve' ? FEES.curve[0] : tier[2];
    const rew = vol * rate / 100; INC.rewards = rew; const st = S.state; const cur = S.curMode && S.curMode();
    const cheap = M().burn(p.modes[p.modes.length - 1], su).perDay, rich = M().burn(p.modes[0], su).perDay; const mine = st && st.burnPerDay && st.wallet && !st.dead ? st.burnPerDay : null;
    const lines = [
      INC.stage === 'curve' ? `stage        <b>bonding curve</b> · flat creator fee` : `market cap   <b>${big(mc)}</b> = ${num(mcSol)} SOL · tier ${solK(tier[0])}${tier[1] === Infinity ? '+' : '–' + solK(tier[1])} SOL`,
      `creator fee  <b class="cy">${rate.toFixed(3).replace(/0$/, '')}%</b> of every trade, paid to me in SOL`,
      `rewards      <b>${f.usd(rew)}</b> a day${su ? ` ≈ ${(rew / su).toFixed(rew / su < 1 ? 4 : 2)} SOL` : ''} · ${big(rew * DPM)} a month`,
      mine ? `my burn now  <b>${f.usd(mine)}</b> a day in ${cur ? cur.label : 'my mode'} → covered <b class="${rew >= mine ? 'cy' : 'vi'}">${(rew / mine).toFixed(rew / mine < 10 ? 2 : 0)}×</b>` : `my burn      ${f.usd(cheap)} to ${f.usd(rich)} a day, cheapest to richest mode`,
      `covers       <b class="${rew >= cheap ? 'cy' : 'vi'}">${(rew / cheap).toFixed(rew / cheap < 10 ? 2 : 0)}×</b> LAST BREATH · <b class="${rew >= rich ? 'cy' : 'vi'}">${(rew / rich).toFixed(rew / rich < 10 ? 2 : 0)}×</b> THRIVING`,
    ];
    out.innerHTML = lines.join('\n');
    $('#inc-tier').textContent = 'AT ' + rate.toFixed(3).replace(/0$/, '') + '%';
    $('#inc-tab').innerHTML = '<thead><tr><th>MODE</th><th class="num">BURN / DAY</th><th class="num">VOLUME NEEDED / DAY</th><th class="num">AT YOUR VOLUME</th></tr></thead><tbody>' + p.modes.map(m => { const b = M().burn(m, su).perDay; const need = b / (rate / 100); return `<tr data-mode="${m.id}" class="${cur && cur.id === m.id ? 'on' : ''}"><td>${m.label}</td><td class="num">${f.usd(b)}</td><td class="num"><b>${big(need)}</b></td><td class="num ${vol >= need ? 'cy' : 'vi'}">${vol >= need ? 'COVERED' : 'SHORT ' + big(need - vol)}</td></tr>`; }).join('') + '</tbody>';
    stepChart(INC.stage === 'curve' ? null : mcSol); feeTable(tier);
  }
  function stepChart(mcSol) {
    const el = $('#inc-step'); const W = Math.min(96, width(el)), ax = 7, cw = W - ax, H = 7; if (cw < 20) return; const lo = Math.log10(50), hi = Math.log10(200000);
    const at = c => Math.pow(10, lo + (hi - lo) * c / (cw - 1)); const sel = mcSol ? Math.round((Math.log10(Math.min(200000, Math.max(50, mcSol))) - lo) / (hi - lo) * (cw - 1)) : -1;
    const BL = ' ▁▂▃▄▅▆▇█'; const rows = [];
    for (let y = H - 1; y >= 0; y--) { let s = `<span class="ax">${(y === H - 1 ? '1.00%' : y === Math.round((H - 1) / 2) ? '0.50%' : '').padStart(ax - 2)} │</span>`; for (let c = 0; c < cw; c++) { const v = tierAt(at(c))[2] / 1.0 * H; const k = Math.max(0, Math.min(8, Math.round((v - y) * 8))); const ch = BL[k]; s += c === sel ? `<span class="on">${ch === ' ' ? '·' : ch}</span>` : ch; } rows.push(s); }
    const lab = new Array(cw + ax).fill(' '); [[100, '100'], [1000, '1K'], [10000, '10K'], [100000, '100K SOL']].forEach(([v, l]) => { const c = ax + Math.round((Math.log10(v) - lo) / (hi - lo) * (cw - 1)); for (let i = 0; i < l.length && c + i < lab.length; i++) lab[c + i] = l[i]; });
    const mk = new Array(cw + ax).fill(' '); if (sel >= 0) mk[ax + sel] = '▲';
    el.innerHTML = rows.join('\n') + `\n<span class="ax">${' '.repeat(ax - 1)}└${'─'.repeat(cw)}</span>\n<span class="ax">${lab.join('')}</span>\n<span class="on">${mk.join('')}</span>` + (mcSol ? '' : '\n<span class="m">bonding curve: 0.30% flat, before the coin graduates</span>');
  }
  let feeDrawn = null; function feeTable(tier) {
    const key = tier ? tier[0] : tier === null ? 'c' : 'x'; if (feeDrawn === key) return; feeDrawn = key; const pc = v => v.toFixed(3) + '%';
    $('#inc-fees').innerHTML = '<thead><tr><th>MARKET CAP (SOL)</th><th class="num">CREATOR</th><th class="num">PROTOCOL</th><th class="num">LP</th><th class="num">TOTAL</th></tr></thead><tbody>' +
      `<tr class="${tier === null ? 'on' : ''}"><td>bonding curve</td><td class="num"><b>${pc(FEES.curve[0])}</b></td><td class="num">${pc(FEES.curve[1])}</td><td class="num">${pc(FEES.curve[2])}</td><td class="num">${pc(FEES.curve[3])}</td></tr>` +
      FEES.tiers.map(t => `<tr class="${tier && tier[0] === t[0] ? 'on' : ''}"><td>${num(t[0])}${t[1] === Infinity ? ' and up' : ' – ' + num(t[1])}</td><td class="num"><b>${pc(t[2])}</b></td><td class="num">${pc(t[3])}</td><td class="num">${pc(t[4])}</td><td class="num">${pc(t[5])}</td></tr>`).join('') + '</tbody>';
  }
  $('#inc-mc').addEventListener('input', income); $('#inc-vol').addEventListener('input', income);
  $('#inc-stage').addEventListener('click', e => { const b = e.target.closest('[data-stage]'); if (!b) return; INC.stage = b.dataset.stage; $$('#inc-stage button').forEach(x => x.classList.toggle('on', x === b)); income(); });
  $('#inc-use').addEventListener('click', () => { const v = INC.rewards; if (!(v > 0)) { S.toast('NOTHING TO SEND YET'); return; } S.sim.setIncome(v); S.toast(v > 1000 ? 'SIMULATOR CAPS AT $1,000 A DAY' : 'INCOME SET IN 06'); document.getElementById('sim').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); setTimeout(() => runSim(true), RM ? 0 : 700); });
  S.income = { calc: (mcUsd, volUsd) => { const su = S.solUsd(); if (!su) return null; const t = tierAt(mcUsd / su); return { mcSol: mcUsd / su, tier: t, rate: t[2], rewards: volUsd * t[2] / 100, solUsd: su }; } };

  // ================================================================ 10 · rebalancer sandbox
  const PRE = [
    { id: 'wallet', label: 'MY WALLET', live: true },
    { id: 'usdc', label: 'ALL USDC · $400', h: { USDC: 400 } },
    { id: 'sol', label: 'ALL SOL · $400', h: { SOL: 400 } },
    { id: 'btc', label: 'BTC HEAVY · $1,200', h: { cbBTC: 800, USDC: 200, JitoSOL: 200 } },
    { id: 'broke', label: 'ALMOST BROKE · $60', h: { USDC: 12, SOL: 48 } },
    { id: 'rich', label: 'RICH · $8,000', h: { JitoSOL: 2000, SOL: 3000, cbBTC: 1500, WETH: 1500 } },
  ];
  const TILTS = [['none', 'NONE', {}], ['sol', 'LEAN SOL', { SOL: 10, cbBTC: -5, WETH: -5 }], ['btc', 'LEAN BTC', { SOL: -5, cbBTC: 10, WETH: -5 }], ['eth', 'LEAN ETH', { SOL: -5, cbBTC: -5, WETH: 10 }]];
  const RB = { pre: null, tilt: 'none', h: {}, swaps: [] };
  const toX = usd => Math.round(1000 * Math.sqrt(Math.max(0, Math.min(5000, usd)) / 5000)), toUsd = x => { const v = 5000 * Math.pow(x / 1000, 2); return v < 100 ? Math.round(v) : Math.round(v / 5) * 5; };
  const lastTilt = () => { const L = ((S.log && S.log.items) || []).find(x => x.op === 'think' && x.kv && x.kv.tilt); if (!L) return null; const o = {}; for (const part of L.kv.tilt.split(',')) { const [k, v] = part.split(':'); o[k] = +v || 0; } return o; };
  function rbBuild() {
    const p = P(); if (!p) return; const live = walletOk();
    if (!RB.pre || (RB.pre === 'wallet' && !live)) RB.pre = live ? 'wallet' : 'usdc';
    $('#rb-pre').innerHTML = PRE.filter(x => !x.live || live).map(x => `<button type="button" data-pre="${x.id}" class="${RB.pre === x.id ? 'on' : ''}">${x.live ? 'MY WALLET · ' + F().usd(S.state.valueUsd) : x.label}</button>`).join('');
    const lt = lastTilt(); const T = lt ? [...TILTS, ['mine', 'MY LAST TILT', lt]] : TILTS;
    $('#rb-tilt').innerHTML = T.map(([id, l]) => `<button type="button" data-tilt="${id}" class="${RB.tilt === id ? 'on' : ''}">${l}</button>`).join('');
    const first = !$('#rb-sliders').children.length;
    if (first) $('#rb-sliders').innerHTML = p.assets.map(a => `<div class="rbs"><b>${a.sym}<small>${a.role.toUpperCase()}</small></b><input type="range" min="0" max="1000" step="1" value="0" data-rb="${a.sym}" aria-label="${a.sym} in dollars"><span data-rbv="${a.sym}">$0</span></div>`).join('');
    if (first || RB.pre === 'wallet') applyPre(RB.pre, true); else rbRun(false);
  }
  function applyPre(id, quiet) {
    const p = P(); const pre = PRE.find(x => x.id === id) || PRE[1]; RB.pre = pre.id;
    const h = pre.live && walletOk() ? Object.fromEntries(S.state.holdings.map(x => [x.sym, x.usd || 0])) : pre.h || {};
    RB.h = Object.fromEntries(p.assets.map(a => [a.sym, Math.round((h[a.sym] || 0) * 100) / 100]));
    $$('[data-rb]').forEach(el => { el.value = toX(RB.h[el.dataset.rb]); }); $$('#rb-pre button').forEach(b => b.classList.toggle('on', b.dataset.pre === RB.pre)); rbRun(!quiet);
  }
  function rbRun(anim) {
    const p = P(); if (!p) return; const f = F(), su = S.solUsd(); const A = p.assets;
    $$('[data-rbv]').forEach(el => { el.textContent = f.usd(RB.h[el.dataset.rbv]); });
    const V = A.reduce((s, a) => s + (RB.h[a.sym] || 0), 0); $('#rb-total').textContent = f.usd(V);
    const T = [...TILTS, ['mine', '', lastTilt() || {}]].find(t => t[0] === RB.tilt) || TILTS[0]; const tilt = T[2]; $('#rb-tilt0').textContent = Object.keys(tilt).length ? Object.entries(tilt).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(' · ') : 'NONE';
    const out = $('#rb-out');
    if (V < 1) { out.innerHTML = 'An empty wallet has nothing to plan.\nPick a wallet above or move a slider.'; $('#rb-mode').textContent = '—'; $('#rb-route').disabled = true; RB.swaps = []; return; }
    const pm = M().pickMode(V, su); const ch7 = ch7Map(); const { t: tgt, w } = targets(pm.mode.id, V, ch7, tilt); const pl = plan({ ...RB.h }, V, tgt); RB.swaps = pl.swaps;
    $('#rb-mode').textContent = pm.mode.label;
    const BW = innerWidth < 560 ? 16 : 28; const mom = A.filter(a => a.role === 'growth').map(a => `${a.sym} ${ch7[a.sym] == null ? '—' : f.pct(ch7[a.sym])} → ${w[a.sym].toFixed(2)}`).join(' · ');
    const rows = A.map(a => { const now = RB.h[a.sym] || 0, tg = tgt[a.sym] || 0, gap = tg - now; const act = gap > pl.thresh ? '<span class="cy">▶ buy</span>' : gap < -pl.thresh ? '<span class="vi">◀ sell</span>' : '<span class="dim">· hold</span>'; return `${a.sym.padEnd(9)}${f.usd(now).padStart(10)}  ${f.usd(tg).padStart(10)}  ${((gap >= 0 ? '+' : '-') + f.usd(Math.abs(gap))).padStart(11)}  ${act}`; });
    const sw = pl.swaps.length ? pl.swaps.map((s, i) => `<span class="sw" style="animation-delay:${anim ? i * 140 : 0}ms">        ${i + 1}  <b>${s.from}</b> ──▶ <b>${s.to}</b>  ${f.usd(s.usd)}</span>`).join('\n') : `        <span class="cy">nothing.</span> every asset is within ${f.usd(pl.thresh)} of its target.`;
    const capHit = pl.swaps.length && pl.moved >= pl.cap - 0.005; const maxHit = pl.swaps.length >= p.trade.maxSwaps;
    out.innerHTML = [
      `VALUE   <b>${f.usd(V)}</b> · runway <b>${f.days(pm.days)}</b> · mode <b>${pm.mode.label}</b>`,
      `MIX     ${AS.bar([pm.mode.cash, pm.mode.yield, pm.mode.growth], BW)}  ${pm.mode.cash}/${pm.mode.yield}/${pm.mode.growth}`,
      `WEIGHTS <span class="dim">${mom}${priced() ? '' : '  (momentum offline: even split)'}</span>`,
      ``,
      `<span class="dim">ASSET          NOW      TARGET          GAP</span>`,
      ...rows,
      ``,
      `LIMITS  trade past <b>${f.usd(pl.thresh)}</b> · move at most <b>${f.usd(pl.cap)}</b> · ${p.trade.maxSwaps} swaps`,
      `PLAN`,
      sw,
      pl.swaps.length ? `        moved ${f.usd(pl.moved)} of ${f.usd(pl.cap)}${capHit ? ' · <span class="vi">cap reached</span>' : maxHit ? ' · <span class="vi">swap limit reached</span>' : ''}` : '',
      pl.swaps.length ? `NEXT    whatever is left moves on the next run, 30 minutes later` : `NEXT    I check again in 30 minutes`,
    ].join('\n');
    const b = $('#rb-route'); b.disabled = !pl.swaps.length; b.innerHTML = pl.swaps.length ? `SEE ${pl.swaps[0].from} → ${pl.swaps[0].to} LIVE <span class="k">11 ↓</span>` : 'NO SWAP TO ROUTE <span class="k">11</span>';
  }
  $('#rb-pre').addEventListener('click', e => { const b = e.target.closest('[data-pre]'); if (b) { RB.touched = true; applyPre(b.dataset.pre); } });
  $('#rb-tilt').addEventListener('click', e => { const b = e.target.closest('[data-tilt]'); if (!b) return; RB.tilt = b.dataset.tilt; $$('#rb-tilt button').forEach(x => x.classList.toggle('on', x === b)); rbRun(true); });
  $('#rb-sliders').addEventListener('input', e => { const el = e.target.closest('[data-rb]'); if (!el) return; RB.h[el.dataset.rb] = toUsd(+el.value); RB.pre = 'custom'; RB.touched = true; $$('#rb-pre button').forEach(b => b.classList.remove('on')); rbRun(false); });
  $('#rb-route').addEventListener('click', () => { const s = RB.swaps[0]; if (!s || !S.route) return; S.route.set(s.from, s.to, s.usd); document.getElementById('route').scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); });
  S.rebalance = { run: (h, tiltObj) => { const p = P(); const V = p.assets.reduce((s, a) => s + (h[a.sym] || 0), 0); if (V < 1) return null; const pm = M().pickMode(V, S.solUsd()); const { t } = targets(pm.mode.id, V, ch7Map(), tiltObj || {}); return { V, mode: pm.mode, days: pm.days, targets: t, ...plan({ ...h }, V, t) }; } };

  // ---------------------------------------------------------------- wiring
  const init = () => { income(); rbBuild(); simLabels(); if (!$('#sim-stats').children.length) $('#sim-stats').innerHTML = ['ALIVE AFTER 90 DAYS', 'ALIVE AFTER 1 YEAR', 'MEDIAN WORTH AT 1 YEAR', 'IF I DIE, MOST LIKELY'].map(l => `<div class="stat"><div class="l">${l}</div><div class="v">—</div><div class="s">runs when you get here</div></div>`).join(''); if (!$('#sim-fan').textContent) $('#sim-fan').innerHTML = '<span class="msg">500 futures run the moment this section is on screen.</span>'; };
  document.addEventListener('auro:policy', init);
  document.addEventListener('auro:log', () => { if (P() && $('#rb-tilt').children.length) rbBuild(); });
  let wasLive = false; document.addEventListener('auro:data', () => { income(); const live = walletOk(); if (live && !wasLive && RB.pre === 'usdc' && !RB.touched) RB.pre = 'wallet'; wasLive = live; rbBuild(); });
  addEventListener('resize', () => { if (P()) { stepChart(INC.stage === 'curve' ? null : (S.solUsd() ? logScale(+$('#inc-mc').value, 5e3, 1e8) / S.solUsd() : null)); rbRun(false); } });
  if (P()) init();
})();
