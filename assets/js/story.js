/* AURO page motion: index overlay, depth gauge, scroll progress, nav labels, count-ups, and a month played by scrolling. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const S = window.AURO, AS = window.AS, esc = AS.esc;
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pad2 = n => String(n).padStart(2, '0');

  // ---------------------------------------------------------------- count-up (other modules use it)
  S.count = function (el, to, fmt, ms = 900) {
    if (!el) return; if (RM || to == null || !isFinite(to)) { el._v = to; el.textContent = fmt(to); return; }
    const from = el._v != null && isFinite(el._v) ? el._v : 0; el._v = to; const t0 = performance.now(); cancelAnimationFrame(el._raf);
    const tick = now => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e); if (k < 1) el._raf = requestAnimationFrame(tick); };
    el._raf = requestAnimationFrame(tick); setTimeout(() => { if (el._v === to) el.textContent = fmt(to); }, ms + 120); // backstop when frames are paused
  };

  // ---------------------------------------------------------------- the sections, read from the page itself
  const DESC = {
    vitals: 'how I am right now: runway, portfolio, burn, brain', how: 'the four steps I run every 30 minutes', month: 'one month played by scrolling, priced by my rules',
    bill: 'my real monthly bill, line by line', brain: 'which model I can afford, and how often', rules: 'the survival table: mode, mix and brain',
    sim: '500 random futures run against my rules', income: 'how much trading of my coin pays the bill', assets: 'the five things I am allowed to own, live',
    holdings: 'my wallet, read from Solana', rebalance: 'set a wallet and see the trades I would make', route: 'a live Jupiter route for any of my swaps',
    journal: 'my thoughts, on-chain, with their price', ledger: 'every move, with a receipt', verify: 'check whether a transaction was written by me',
    network: 'Solana right now: TPS, slots, epoch, fees', death: 'the clock, the rules and the grave', genome: 'my rule file, fingerprinted in your browser',
    machine: 'one function, a cron and the chain', terminal: 'talk to my life support', glossary: 'every word on this page, one line each', faq: 'the obvious questions',
  };
  const SEC = $$('main > section[id]').map(el => { const n = el.querySelector('.hd .n'); const t = el.querySelector('.hd .t'); return { id: el.id, el, n: n ? n.textContent.trim() : '00', t: t ? (t.dataset.final || t.textContent).trim() : 'VITALS' }; });
  const status = id => {
    const st = S.state, mk = S.market;
    if (id === 'vitals') return !st ? ['OFFLINE', 'off'] : st.dead ? ['FLATLINED', 'off'] : st.born ? ['ALIVE', 'live'] : ['STANDBY', ''];
    if (id === 'assets' || id === 'sim' || id === 'rebalance') return mk && mk.assets && mk.assets.some(a => a.usd != null) ? ['LIVE', 'live'] : S.ok.market === false || mk ? ['OFFLINE', 'off'] : ['', ''];
    if (id === 'holdings') return st && st.wallet ? ['LIVE', 'live'] : ['', ''];
    if (id === 'journal' || id === 'ledger') { const L = (S.log && S.log.items) || []; const n = L.filter(x => (x.op === 'think') === (id === 'journal')).length; return n ? [n + ' LINES', 'live'] : ['', '']; }
    if (id === 'network') return S.netOk === true ? ['LIVE', 'live'] : S.netOk === false ? ['OFFLINE', 'off'] : ['', ''];
    if (id === 'route') return S.routeOk === true ? ['LIVE', 'live'] : S.routeOk === false ? ['OFFLINE', 'off'] : ['', ''];
    return ['', ''];
  };

  // ---------------------------------------------------------------- where am I: progress line, gauge, nav labels
  const gauge = $('#gauge'); gauge.innerHTML = SEC.map(s => `<a href="#${s.id}" data-id="${s.id}" tabindex="-1"><b>${s.n}</b><i></i></a>`).join('');
  const gl = $$('#gauge a'); let cur = 'vitals';
  S.current = () => cur;
  function where() {
    const vh = innerHeight, y = scrollY, H = document.documentElement.scrollHeight - vh;
    $('#prog').style.transform = `scaleX(${H > 0 ? Math.min(1, Math.max(0, y / H)) : 0})`;
    let c = SEC[0].id; for (const s of SEC) { if (s.el.getBoundingClientRect().top <= vh * 0.45) c = s.id; else break; }
    if (c !== cur) { cur = c; let past = true; gl.forEach(a => { const on = a.dataset.id === c; a.classList.toggle('on', on); a.classList.toggle('past', past && !on); if (on) past = false; }); }
  }
  let wq = false; addEventListener('scroll', () => { if (!wq) { wq = true; requestAnimationFrame(() => { wq = false; where(); }); } }, { passive: true });
  addEventListener('resize', where); setTimeout(where, 50);

  const tip = $('#navtip'), top = $('.top');
  $$('.nav .links a').forEach(a => {
    a.addEventListener('mouseenter', () => { if (a.classList.contains('on')) return; const r = a.getBoundingClientRect(), tr = top.getBoundingClientRect(); tip.textContent = a.querySelector('span').textContent; tip.style.left = (r.left + r.width / 2 - tr.left) + 'px'; tip.classList.add('on'); });
    a.addEventListener('mouseleave', () => tip.classList.remove('on'));
  });

  // ---------------------------------------------------------------- in-page jumps that land where they should, even if a section above grows while scrolling
  let userMoved = 0; ['wheel', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, e => { if (ev !== 'keydown' || /Arrow|Page|Home|End|Space/.test(e.code || '')) userMoved = Date.now(); }, { passive: true }));
  function jump(el, hash) {
    if (!el) return; const t0 = Date.now(); const want = () => el.classList.contains('hero') ? 73 : 72;
    if (el.classList.contains('hero')) window.scrollTo({ top: 0, behavior: RM ? 'auto' : 'smooth' }); else el.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' }); if (hash) history.replaceState(null, '', hash);
    [700, 1300, 1900, 2600].forEach(ms => setTimeout(() => { if (userMoved > t0) return; const off = el.getBoundingClientRect().top - want(); if (Math.abs(off) > 8) window.scrollBy({ top: off, behavior: ms < 2600 && !RM ? 'smooth' : 'auto' }); }, ms));
  }
  S.jump = jump;
  document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return; const h = a.getAttribute('href'); if (h.length < 2) return; const el = document.getElementById(h.slice(1)); if (!el || a.closest('#idx')) return; e.preventDefault(); jump(el, h); });

  // ---------------------------------------------------------------- the index overlay
  const idx = $('#idx'), list = $('#idxlist'); let sel = 0, digits = '', dt = 0, lastFocus = null;
  function drawIndex() {
    list.innerHTML = SEC.map((s, i) => { const [stx, cls] = status(s.id); return `<a href="#${s.id}" data-i="${i}" style="--i:${i}" class="${s.id === cur ? 'here' : ''}${i === sel ? ' sel' : ''}"><b>${s.n}</b><strong>${esc(s.t)}</strong><span>${esc(DESC[s.id] || '')}</span><em class="${cls}">${stx}</em></a>`; }).join('');
  }
  function openIndex() { if (!idx.hidden) return; lastFocus = document.activeElement; sel = Math.max(0, SEC.findIndex(s => s.id === cur)); drawIndex(); idx.hidden = false; document.documentElement.style.overflow = 'hidden'; requestAnimationFrame(() => { idx.classList.add('on'); const a = $$('#idxlist a')[sel]; if (a) a.scrollIntoView({ block: 'center' }); }); $('#idxclose').focus({ preventScroll: true }); }
  function closeIndex() { if (idx.hidden) return; idx.classList.remove('on'); document.documentElement.style.overflow = ''; setTimeout(() => { idx.hidden = true; }, 180); if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); }
  function go(i) { const s = SEC[i]; if (!s) return; closeIndex(); setTimeout(() => jump(s.el, '#' + s.id), 60); }
  S.openIndex = openIndex; S.goSection = n => { const i = SEC.findIndex(s => s.n === pad2(n) || s.id === n); if (i >= 0) { go(i); return true; } return false; };
  $('#idxbtn').addEventListener('click', openIndex); $('#idxclose').addEventListener('click', closeIndex);
  idx.addEventListener('click', e => { const a = e.target.closest('a[data-i]'); if (a) { e.preventDefault(); go(+a.dataset.i); } else if (e.target === idx) closeIndex(); });
  addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (idx.hidden) { if (!typing && (e.key === 'i' || e.key === 'I') && !e.metaKey && !e.ctrlKey && !e.altKey && S.booted && S.booted()) { e.preventDefault(); openIndex(); } return; }
    if (e.key === 'Escape' || e.key === 'i' || e.key === 'I') { e.preventDefault(); closeIndex(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : SEC.length - 1)) % SEC.length; $$('#idxlist a').forEach((a, i) => a.classList.toggle('sel', i === sel)); const a = $$('#idxlist a')[sel]; a && a.scrollIntoView({ block: 'nearest' }); return; }
    if (e.key === 'Enter') { e.preventDefault(); go(sel); return; }
    if (/^\d$/.test(e.key)) { const now = Date.now(); digits = now - dt < 1100 ? digits + e.key : e.key; dt = now; if (digits.length === 2) { const i = SEC.findIndex(s => s.n === digits); digits = ''; if (i >= 0) go(i); } }
  });

  // ---------------------------------------------------------------- status dot in the brand
  document.addEventListener('auro:data', () => { const d = $('#brand-dot'); const st = S.state; d.className = !st ? 'off' : st.dead ? 'dead' : ''; if (!idx.hidden) drawIndex(); });

  // ---------------------------------------------------------------- 02 · a month played by scrolling
  const track = $('#mo-track'); if (!track) return;
  const MIN = 43200; // 30 days in minutes
  let mode = null, picked = false, lastKey = '', onScreen = false, flashed = false;
  const P = () => S.policy, M = () => S.math, F = () => S.fmt;
  function tabs() {
    const p = P(); if (!p) return; const now = S.curMode && S.curMode(); const st = S.state;
    if (!mode) mode = (st && st.born && !st.dead && now) ? now.id : 'stable';
    $('#mo-tabs').innerHTML = p.modes.map(m => `<button type="button" data-mode="${m.id}" class="${m.id === mode ? 'on' : ''}${now && st && st.born && m.id === now.id ? ' now' : ''}" aria-pressed="${m.id === mode}">${m.label}</button>`).join('');
  }
  $('#mo-tabs').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (!b) return; mode = b.dataset.mode; picked = true; lastKey = ''; flashed = false; tabs(); draw(true); });
  function model() {
    const p = P(), m = p.modes.find(x => x.id === mode) || p.modes[1]; const t = M().tierOf(m.tier); const each = M().thoughtUsd(t);
    const every = 1440 / t.perDay; const host = p.bill.hostingUsd + (p.bill.rpcUsd || 0); const full = host + 30 * t.perDay * each;
    return { p, m, t, each, every, host, full, lam: p.thought.lamportsPerTx };
  }
  const stamp = min => { const d = Math.floor(min / 1440) + 1, h = Math.floor(min % 1440 / 60), mi = Math.floor(min % 60); return `DAY ${pad2(d)} ${pad2(h)}:${pad2(mi)}`; };
  const BILLTX = 5000 + 120000 * 0.2; // the bill transfer: base fee + 120k compute units at 200,000 micro-lamports
  function draw(force) {
    if (!P() || !S.math) return; const r = track.getBoundingClientRect(); const top = 73, span = r.height - (innerHeight - top);
    const pr = Math.min(1, Math.max(0, (top - r.top) / Math.max(1, span))); const T = Math.min(MIN - 1, pr * MIN);
    const key = mode + ':' + Math.floor(T / 10); if (!force && key === lastKey) return; lastKey = key;
    const X = model(), f = F();
    const runs = Math.floor(T / 30) + 1, thoughts = Math.floor(T / X.every) + 1, think = thoughts * X.each, hostSoFar = X.host * T / MIN, lam = thoughts * X.lam + BILLTX;
    const day = Math.floor(T / 1440) + 1, frac = (T % 1440) / 1440;
    $('#mo-day').textContent = 'DAY ' + pad2(day); $('#mo-time').textContent = pad2(Math.floor(T % 1440 / 60)) + ':' + pad2(Math.floor(T % 60)) + ' UTC';
    $('#mo-wake').textContent = runs.toLocaleString('en-US'); $('#mo-th').textContent = thoughts.toLocaleString('en-US');
    $('#mo-think').textContent = f.usd(think); $('#mo-fee').textContent = (lam / 1e9).toFixed(6) + ' SOL'; $('#mo-host').textContent = f.usd(hostSoFar);
    $('#mo-bill').textContent = f.usd(hostSoFar + think);
    $('#mo-st').textContent = pr <= 0 ? 'SCROLL TO PLAY' : pr >= 0.999 ? 'BILL DUE TOMORROW' : `DAY ${day} OF 30`;
    // calendar
    const L = []; const hr = (a, b, c) => a + Array.from({ length: 7 }, () => '────').join(b) + c;
    L.push(hr('┌', '┬', '┐'));
    for (let w = 0; w < 5; w++) {
      let nums = '│', bars = '│';
      for (let k = 0; k < 7; k++) { const d = w * 7 + k + 1; if (d > 30) { nums += '    │'; bars += '    │'; continue; }
        const cls = d === 1 ? 'b' : d === day ? 't' : d < day ? 'n' : '';
        nums += `<span class="${cls}"> ${pad2(d)} </span>│`;
        if (d < day) bars += '<span class="p">████</span>│'; else if (d === day) { const n = Math.min(4, Math.floor(frac * 4.999)); bars += `<span class="f">${'█'.repeat(n)}${n < 4 ? '▌' : ''}</span>${'·'.repeat(Math.max(0, 3 - n))}│`; } else bars += ' ·· │';
      }
      L.push(nums, bars); L.push(w < 4 ? hr('├', '┼', '┤') : hr('└', '┴', '┘'));
    }
    $('#mo-cal').innerHTML = L.join('\n');
    // bill bar
    const W = innerWidth < 560 ? 26 : 34; const hs = Math.round(hostSoFar / X.full * W), ts = Math.max(think > 0 ? 1 : 0, Math.round(think / X.full * W));
    $('#mo-bar').innerHTML = `NEXT BILL  <span class="c">${'█'.repeat(hs)}</span><span class="y">${'█'.repeat(Math.min(ts, W - hs))}</span><span class="h">${'░'.repeat(Math.max(0, W - hs - ts))}</span>\n           <b>${f.usd(hostSoFar + think)}</b> of <b>${f.usd(X.full)}</b> · hosting <span class="c">█</span> thinking <span class="y">█</span>`;
    // brain line + head
    $('#mo-brain').innerHTML = `brain <b>${X.t.name}</b> · ${esc(X.t.label)}<br>${X.t.perDay} thought${X.t.perDay > 1 ? 's' : ''} a day · ${f.usd(X.each)} each<br>mode <b>${X.m.label}</b> · mix ${X.m.cash}/${X.m.yield}/${X.m.growth}`;
    const sinceThought = T % X.every; $('#mo-head').textContent = AS.head(26, 19, T / 40, { blink: sinceThought < 12 ? Math.sin(sinceThought / 12 * Math.PI) : 0 });
    // the last few things that happened
    const ev = []; let rt = Math.floor(T / 30) * 30;
    while (ev.length < 6 && rt >= 0) {
      const isThought = Math.abs(rt / X.every - Math.round(rt / X.every)) < 1e-9;
      if (rt === 0) { ev.push(`<div class="bl">${stamp(0)}  <b>bill </b>  paid last month: ${f.usd(X.full)} in USDC · auro1 bill</div>`); }
      if (isThought) ev.push(`<div class="th">${stamp(rt)}  <b>think</b>  ${X.t.name} · ${f.usd(X.each)} · auro1 think</div>`);
      else if (rt > 0) ev.push(`<div>${stamp(rt)}  <b>wake </b>  rules checked · nothing drifted</div>`);
      rt -= 30;
    }
    if (pr >= 0.999) ev.unshift(`<div class="bl">DAY 30 23:59  <b>due  </b>  ${f.usd(X.full)} at 00:00 UTC on the 1st</div>`);
    $('#mo-log').innerHTML = ev.slice(0, 6).reverse().join('');
    if (pr >= 0.999 && !flashed) { flashed = true; const t = $('#mo-bill').parentElement; t.classList.remove('mo-flash'); void t.offsetWidth; t.classList.add('mo-flash'); }
    if (pr < 0.99) flashed = false;
  }
  new IntersectionObserver(es => { for (const e of es) onScreen = e.isIntersecting; if (onScreen) draw(true); }, { rootMargin: '100px' }).observe(track);
  let mq = false; addEventListener('scroll', () => { if (!onScreen || mq) return; mq = true; requestAnimationFrame(() => { mq = false; draw(); }); }, { passive: true });
  addEventListener('resize', () => draw(true));
  document.addEventListener('auro:policy', () => { tabs(); draw(true); });
  document.addEventListener('auro:data', () => { const before = mode; if (!picked) mode = null; tabs(); if (before !== mode) { lastKey = ''; draw(true); } });
  if (P()) { tabs(); draw(true); }
})();
