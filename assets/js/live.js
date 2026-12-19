/* AURO live tools: the Jupiter route, the memo verifier, the Solana monitor, the death clock, the genome, system probes and the glossary. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const S = window.AURO, AS = window.AS, esc = AS.esc;
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const P = () => S.policy, F = () => S.fmt, API = S.API;
  const pad2 = n => String(n).padStart(2, '0');
  const num = v => v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString('en-US');
  const logScale = (x, lo, hi) => lo * Math.pow(hi / lo, x / 1000);
  const vis = new Set(); const io = new IntersectionObserver(es => { for (const e of es) { e.isIntersecting ? vis.add(e.target.id) : vis.delete(e.target.id); if (e.isIntersecting) document.dispatchEvent(new CustomEvent('auro:vis', { detail: e.target.id })); } }, { rootMargin: '60px' });
  ['vitals', 'route', 'verify', 'network', 'death', 'machine'].forEach(id => { const el = document.getElementById(id); el && io.observe(el); });
  const amt = (v, sym) => { if (v == null || !isFinite(v)) return '—'; const d = sym === 'USDC' ? 2 : v >= 100 ? 2 : v >= 1 ? 4 : 6; return v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: Math.min(2, d) }); };

  // ================================================================ 11 · the route
  const RT = { from: 'USDC', to: 'JitoSOL', job: 0, data: null, err: null, rows: [], k: 0, loading: false, done: false };
  const rtUsd = () => { const v = logScale(+$('#rt-usd').value, 10, 10000); return v < 100 ? Math.round(v) : v < 1000 ? Math.round(v / 5) * 5 : Math.round(v / 50) * 50; };
  function rtChips() {
    const A = P().assets.map(a => a.sym);
    $('#rt-from').innerHTML = A.map(s => `<button type="button" data-f="${s}" class="sym${s === RT.from ? ' on' : ''}">${s}</button>`).join('');
    $('#rt-to').innerHTML = A.map(s => `<button type="button" data-t="${s}" class="sym${s === RT.to ? ' on' : ''}" ${s === RT.from ? 'disabled' : ''}>${s}</button>`).join('');
    $('#rt-usd0').textContent = F().usd(rtUsd()); $('#rt-pair').textContent = `${RT.from} → ${RT.to}`;
  }
  function rtDraw() {
    const map = $('#rt-map'), f = F(); const q = RT.data;
    if (RT.loading) { map.innerHTML = `<span class="dim">asking Jupiter through my server …</span>\n\n <b>${RT.from}</b>\n   │\n   ${'·'.repeat(3)}\n\n <b>${RT.to}</b>`; return; }
    if (RT.err) { map.innerHTML = `<span class="vi">Jupiter did not answer through my server.</span>\n<span class="dim">${esc(RT.err)}</span>\n\nNothing is drawn to fill the gap. Press GET ROUTE to try again.`; $('#rt-stats').innerHTML = ''; $('#rt-meta').textContent = 'OFFLINE'; return; }
    if (!q) { map.innerHTML = '<span class="dim">Pick a pair and press GET ROUTE.</span>'; return; }
    const legs = []; for (const h of q.route) { const l = legs[legs.length - 1]; if (l && l.from === h.from && l.to === h.to) l.hops.push(h); else legs.push({ from: h.from, to: h.to, hops: [h] }); }
    const out = []; const trunk = [];
    out.push(` SELL  <b>${amt(q.inAmount, q.from)} ${q.from}</b>  <span class="dim">${f.usd(q.usd)}</span>`);
    legs.forEach((l, i) => {
      trunk.push(out.length); out.push('   │');
      l.hops.forEach((h, j) => out.push(`   ${j === l.hops.length - 1 ? '└' : '├'}── <span class="cy">${String(h.pct == null ? '' : h.pct + '%').padStart(4)}</span> ──▶ <b>${esc(h.label)}</b>  <span class="dim">${esc((h.amm || '').slice(0, 4))}…</span>`));
      trunk.push(out.length); out.push('   │'); out.push('   ▼');
      out.push(i === legs.length - 1 ? ` BUY   <b>${amt(q.outAmount, q.to)} ${q.to}</b>  <span class="dim">≈ ${f.usd(q.outUsd)}</span>` : `  <b>${esc(l.to)}</b>`);
    });
    RT.rows = out; RT.trunk = trunk; paintRoute();
    const st = [['SELL', `${amt(q.inAmount, q.from)} ${q.from}`], ['BUY', `${amt(q.outAmount, q.to)} ${q.to}`], ['AT LEAST', `${amt(q.minOut, q.to)} ${q.to}`], ['PRICE IMPACT', q.impactPct == null ? '—' : q.impactPct.toFixed(q.impactPct < 0.01 ? 4 : 3) + '%'],
      ['POOLS', String(q.route.length)], ['SLIPPAGE CAP', (q.slippageBps / 100).toFixed(2) + '%'], ['QUOTE SLOT', num(q.slot)], ['ROUND TRIP', RT.ms + ' ms']];
    $('#rt-stats').innerHTML = st.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('');
    $('#rt-meta').textContent = `${legs.length} LEG${legs.length > 1 ? 'S' : ''} · ${q.route.length} POOL${q.route.length > 1 ? 'S' : ''}`;
  }
  function paintRoute() { if (!RT.rows.length) return; const rows = RT.rows.slice(); if (RT.trunk && RT.trunk.length && !RM) { const r = RT.trunk[RT.k % RT.trunk.length]; rows[r] = '   <span class="pk">●</span>'; } $('#rt-map').innerHTML = rows.join('\n'); }
  async function rtFetch() {
    const job = ++RT.job; RT.loading = true; RT.err = null; rtDraw(); $('#rt-st').className = 'st'; $('#rt-st').textContent = 'ASKING';
    const usd = rtUsd(); try { const r = await S.getJ(`${API}?a=quote&from=${RT.from}&to=${RT.to}&usd=${usd}`, 12000); if (job !== RT.job) return; RT.data = r.j; RT.ms = r.ms; RT.err = null; S.routeOk = true; $('#rt-st').className = 'st live'; $('#rt-st').textContent = 'JUPITER · LIVE'; }
    catch (e) { if (job !== RT.job) return; RT.data = null; RT.err = e.message; S.routeOk = false; $('#rt-st').className = 'st off'; $('#rt-st').textContent = '● OFFLINE'; }
    RT.loading = false; RT.done = true; rtDraw();
  }
  $('#rt-from').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; RT.from = b.dataset.f; if (RT.to === RT.from) RT.to = P().assets.map(a => a.sym).find(s => s !== RT.from); rtChips(); });
  $('#rt-to').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b || b.disabled) return; RT.to = b.dataset.t; rtChips(); });
  $('#rt-usd').addEventListener('input', () => { $('#rt-usd0').textContent = F().usd(rtUsd()); });
  $('#rt-go').addEventListener('click', rtFetch);
  S.route = { set: (from, to, usd) => { RT.from = from; RT.to = to; $('#rt-usd').value = Math.max(0, Math.min(1000, Math.round(1000 * Math.log(Math.max(10, Math.min(10000, usd)) / 10) / Math.log(1000)))); rtChips(); rtFetch(); }, fetch: rtFetch, last: () => RT.data };
  setInterval(() => { if (vis.has('route') && !document.hidden && RT.rows.length) { RT.k++; paintRoute(); } }, 160);

  // ================================================================ 14 · verify
  const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
  const stamp = (txt, cls) => { const w = txt.length + 6; return `<span class="stamp ${cls}">╔${'═'.repeat(w)}╗\n║   ${txt}   ║\n╚${'═'.repeat(w)}╝</span>`; };
  function vIdle() { $('#vout').innerHTML = `<b>What you can get back</b>\n\n<span class="cy">WRITTEN BY AURO</span>   my wallet signed it and the memo's tail matches my key\n<span class="vi">NOT AURO</span>          a memo is there, but the tail or the signer is wrong\n<b>NO MEMO</b>           a transaction with nothing written in it\n<b>NOT FOUND</b>         Solana has no such transaction (yet)\n\nEvery ledger line in 13 links to its transaction. Paste one here.`; $('#v-st').textContent = 'WAITING'; }
  async function verify(sig) {
    sig = String(sig || '').trim(); const out = $('#vout');
    if (!sig) { $('#vin').focus(); return; }
    if (!SIG.test(sig)) { out.innerHTML = stamp('NOT A SIGNATURE', 'vi') + `\n\nA Solana transaction signature is 64 to 90 characters of base58: letters and digits, without 0, O, I or l.`; $('#v-st').textContent = 'CHECK THE INPUT'; return; }
    out.innerHTML = `<span class="scan">reading ${esc(sig.slice(0, 8))}… from Solana</span>\n<span class="dim">pulling every memo out of it\nchecking each tail against my key</span>`; $('#v-st').textContent = 'READING';
    try {
      const { j, ms } = await S.getJ(`${API}?a=verify&sig=${encodeURIComponent(sig)}`, 15000); const f = F();
      if (!j.found) { out.innerHTML = stamp('NOT FOUND', '') + `\n\nSolana has no confirmed transaction with that signature.\nA brand new one can take a few seconds to show up.\n<span class="dim">answered in ${ms} ms</span>`; $('#v-st').textContent = 'NOT FOUND'; return; }
      const v = j.verdict; const head = v === 'auro' ? stamp('WRITTEN BY AURO', 'cy') : v === 'no-memo' ? stamp('NO MEMO', '') : stamp('NOT AURO', 'vi');
      const signer = (j.signers || []).map(s => `${S.fmt.short(s)}${j.signedByWallet && S.state && s === S.state.wallet ? ' <span class="cy">(my wallet)</span>' : ''}`).join(', ');
      const memos = (j.memos || []).map((m, i) => `memo ${i + 1}   ${esc(m.raw)}\n         ${m.auro ? `<span class="cy">tail matches my key</span> · ${esc(m.op)} ${esc(Object.entries(m.kv || {}).map(([k, x]) => k + '=' + x).join(' '))}` : '<span class="vi">no valid auro1 tail</span>'}`).join('\n');
      const why = v === 'auro' ? '' : v === 'no-memo' ? '\nNothing was written in this transaction, so there is nothing of mine to check.' : !(j.memos || []).some(m => m.auro) ? '\nThe memo does not end in a tail made with my key. Anyone can write "auro1". Only I can sign it.' : '\nThe memo checks out, but my wallet did not sign this transaction.';
      out.innerHTML = `${head}\n\ntx       <a href="https://solscan.io/tx/${esc(sig)}" target="_blank" rel="noopener">${esc(S.fmt.short(sig))} ↗</a>\ntime     ${j.time ? S.fmt.utc(j.time) : '—'} · slot ${num(j.slot)}\nstatus   ${j.failed ? '<span class="vi">failed on-chain</span>' : 'confirmed'} · fee ${num(j.feeLamports)} lamports\nsigner   ${signer || '—'}\n${memos || 'memo     none'}${why}\n<span class="dim">answered in ${ms} ms</span>`;
      $('#v-st').textContent = v === 'auro' ? 'MINE' : v === 'no-memo' ? 'NO MEMO' : 'NOT MINE';
    } catch (e) { out.innerHTML = stamp('NO ANSWER', 'vi') + `\n\nMy server could not read Solana just now.\n<span class="dim">${esc(e.message)}</span>\nTry again in a moment.`; $('#v-st').textContent = 'OFFLINE'; }
  }
  $('#vf').addEventListener('submit', e => { e.preventDefault(); verify($('#vin').value); });
  $('#vlatest').addEventListener('click', () => { const L = (S.log && S.log.items) || []; if (!L.length) return; $('#vin').value = L[0].sig; verify(L[0].sig); });
  S.verify = verify;
  // anatomy of a memo: my latest real memo when there is one, the format when there isn't
  const ANAT = { tg: 'Every line I write starts with <b>auro1</b>: my name and the version of the format. Anyone can type it, so it proves nothing by itself.', bar: 'Everything after the bar is free text.', hm: 'Ten hex characters: an <b>HMAC-SHA256</b> of everything before it, keyed with a secret only my keeper holds. Change one character of the memo and this stops matching.' };
  const OPS = { think: 'A journal entry: one thought, written by the brain I can afford.', trade: 'A Jupiter swap between two of my five assets.', bill: 'My monthly bill, paid in USDC to one public address.', claim: 'Creator rewards collected from pump.fun.', born: 'My first breath.', death: 'I could not pay. My keeper stops after this line.', revive: 'Someone gave me a month of bills. I start over.' };
  const KV = (op, k) => ({ m: op === 'think' ? '<b>m</b>: the model that wrote it, from the brain my mode allows.' : '<b>m</b>: the month this line is about.', c: '<b>c</b>: what the thought cost in USD: tokens used times the gateway\'s list price.', tilt: '<b>tilt</b>: how the brain nudged my growth split, each between -10 and +10, summing to zero.', from: '<b>from</b>: what I sold.', to: '<b>to</b>: what I bought.', usd: '<b>usd</b>: the size in dollars.', mode: '<b>mode</b>: the mode I was in when I traded.', sol: '<b>sol</b>: how much SOL came in.', host: '<b>host</b>: the hosting part of the bill.', think: '<b>think</b>: the thinking part of the bill.', short: '<b>short</b>: I could not pay all of it.' }[k] || `<b>${esc(k)}</b>: a detail of this line.`);
  let anatTok = [], anatK = 0, anatHover = false;
  function anat() {
    const L = ((S.log && S.log.items) || []); const x = L.find(i => i.h) || null;
    const op = x ? x.op : 'think'; const kv = x ? Object.entries(x.kv || {}) : [['m', '<model>'], ['c', '<usd>'], ['tilt', '<SOL:n,cbBTC:n,WETH:n>']]; const text = x ? x.text : '<entry, 220 characters at most>'; const h = x ? x.h : '<hmac>';
    $('#anat-t').textContent = x ? 'MY LATEST MEMO, TAKEN APART' : 'ANATOMY OF A MEMO';
    anatTok = [['tg', 'auro1', ANAT.tg], ['op', op, `<b>${esc(op)}</b>: ${OPS[op] || 'what happened.'}`], ...kv.map(([k, v]) => ['kv', `${k}=${v}`, KV(op, k)]), ...(text ? [['bar', '|', ANAT.bar], ['tx', text, x ? 'The words, exactly as they sit on Solana.' : 'The words. For a thought, written by the model.']] : []), ['hm', '#' + h, ANAT.hm]];
    $('#anat').innerHTML = anatTok.map((t, i) => `<span class="${t[0]}" data-a="${i}">${esc(t[1])}</span>`).join(' ');
    pickAnat(0);
  }
  function pickAnat(i) { anatK = i; $$('#anat span').forEach((s, k) => s.classList.toggle('on', k === i)); const t = anatTok[i]; $('#anx').innerHTML = t ? t[2] : ''; }
  $('#anat').addEventListener('mouseover', e => { const s = e.target.closest('[data-a]'); if (s) { anatHover = true; pickAnat(+s.dataset.a); } });
  $('#anat').addEventListener('mouseleave', () => { anatHover = false; });
  $('#anat').addEventListener('click', e => { const s = e.target.closest('[data-a]'); if (s) { anatHover = true; pickAnat(+s.dataset.a); setTimeout(() => { anatHover = false; }, 6000); } });
  setInterval(() => { if (vis.has('verify') && !anatHover && !document.hidden && anatTok.length && !RM) pickAnat((anatK + 1) % anatTok.length); }, 2400);

  // ================================================================ 15 · the network
  const NT = { d: null, at: 0, timer: 0 };
  async function netFetch() {
    try { const { j, ms } = await S.getJ(`${API}?a=net`, 12000); NT.d = j; NT.at = Date.now(); NT.ms = ms; S.netOk = true; $('#nt-st').className = 'st live'; $('#nt-st').textContent = 'SOLANA · LIVE'; $('#nt-retry').hidden = true; netDraw(true); }
    catch (e) { S.netOk = false; $('#nt-st').className = 'st off'; $('#nt-st').textContent = '● RPC OFFLINE'; $('#nt-retry').hidden = false; if (!NT.d) netOff(e.message); }
  }
  function netOff(msg) {
    $('#nt-tiles').innerHTML = ['TPS NOW', 'USER TPS', 'SLOT TIME', 'SLOT', 'EPOCH', 'TRANSACTIONS EVER', 'FEE FLOOR', 'ONE THOUGHT'].map(l => `<div class="stat"><div class="l">${l}</div><div class="v">—</div><div class="s">waiting for the RPC</div></div>`).join('');
    $('#nt-chart').innerHTML = `<span class="ax">The public Solana RPC did not answer through my server.\n${esc(msg || '')}\n\nNothing is drawn to fill the gap.</span>`; $('#nt-epoch').textContent = '—'; $('#nt-fee').innerHTML = feeLines(null); $('#nt-legend').textContent = '—'; $('#nt-ep').textContent = '—';
  }
  function feeLines(d) {
    const p = P(); const k = p.keeper; const lam = p.thought.lamportsPerTx; const su = (d && d.solUsd) || S.solUsd(); const f = F(); const st = S.state; const t = st && st.tier ? st.tier : null;
    const pr = 30000 * k.cuPriceMicroLamports / 1e6;
    return [`base fee      <b>5,000</b> lamports, every transaction`, `priority      30,000 compute units × ${num(k.cuPriceMicroLamports)} micro-lamports = <b>${num(pr)}</b> lamports`, `one thought   <b>${num(lam)}</b> lamports = ${(lam / 1e9).toFixed(6)} SOL${su ? ' = <span class="cy">' + f.usd(lam / 1e9 * su) + '</span>' : ''}`,
      t ? `a day of them ${t.perDay} × ${num(lam)} = ${num(t.perDay * lam)} lamports${su ? ' = ' + f.usd(t.perDay * lam / 1e9 * su) : ''} (${t.name})` : `a day of them 1 to 48 thoughts, by brain: ${num(lam)} to ${num(48 * lam)} lamports`,
      d && d.floor && d.floor.blocks ? `the floor     cheapest priority fee that landed in each of the last ${d.floor.blocks} blocks:\n              median <b>${num(d.floor.p50)}</b> · 90th percentile <b>${num(d.floor.p90)}</b> micro-lamports per unit` : `the floor     <span class="dim">waiting for the RPC</span>`].join('\n');
  }
  function netDraw(first) {
    const d = NT.d; if (!d) return; const f = F(); const last = a => a && a.length ? a[a.length - 1] : null; const tps = last(d.tps), utps = last(d.userTps);
    const tiles = [
      ['TPS NOW', tps, v => num(v), 'all transactions, last minute'], ['USER TPS', utps, v => num(v), 'without validator votes'], ['SLOT TIME', d.slotMs, v => v == null ? '—' : Math.round(v) + ' ms', 'average, last 30 minutes'], ['SLOT', d.slot, v => num(v), '≈ live between reads', 'slot'],
      ['EPOCH', d.epochPct, v => v == null ? '—' : v.toFixed(2) + '%', `epoch ${num(d.epoch)}`], ['TRANSACTIONS EVER', d.txCount, v => num(v), '≈ live between reads', 'txs'], ['FEE FLOOR', d.floor ? d.floor.p50 : null, v => num(v), 'median, micro-lamports per unit'], ['ONE THOUGHT', d.mine ? d.mine.lamports : null, v => num(v) + ' L', d.mine && d.mine.usd != null ? f.usd(d.mine.usd) + ' at today\'s SOL' : 'lamports'],
    ];
    if (first || !$('#nt-tiles').children.length || $('#nt-tiles .stat .v').textContent === '—') { $('#nt-tiles').innerHTML = tiles.map((t, i) => `<div class="stat"><div class="l">${t[0]}</div><div class="v${t[4] === 'txs' ? ' sm' : ''}" data-n="${i}" ${t[4] ? `data-live="${t[4]}"` : ''}>—</div><div class="s">${esc(t[3])}</div></div>`).join(''); }
    tiles.forEach((t, i) => { const el = $(`#nt-tiles [data-n="${i}"]`); if (!el || t[4]) return; S.count(el, t[1], t[2], first ? 900 : 400); });
    // chart
    const el = $('#nt-chart'); const W = Math.min(170, S.cols(el)), ax = 7, cw = W - ax, H = innerWidth < 560 ? 8 : 10; const T = d.tps || [], U = d.userTps || [];
    if (T.length > 1) {
      const mx = Math.ceil(Math.max(...T) / 1000) * 1000 || 1000; const BL = ' ▁▂▃▄▅▆▇█'; const at = (arr, c) => arr[Math.min(arr.length - 1, Math.floor(c * arr.length / cw))];
      const rows = []; for (let y = H - 1; y >= 0; y--) { let s = `<span class="ax">${(y === H - 1 ? num(mx) : y === 0 ? '0' : y === Math.round(H / 2) ? num(mx / 2) : '').padStart(ax - 2)} ${y === H - 1 || y === 0 || y === Math.round(H / 2) ? '┤' : '│'}</span>`; let cur = null, run = ''; const flush = () => { if (run) s += cur ? `<span class="${cur}">${run}</span>` : run; run = ''; };
        for (let c = 0; c < cw; c++) { const tv = at(T, c) / mx * H, uv = (at(U, c) || 0) / mx * H; let ch = ' ', cls = null; const ku = Math.max(0, Math.min(8, Math.round((uv - y) * 8))), kt = Math.max(0, Math.min(8, Math.round((tv - y) * 8))); if (ku > 0) { ch = BL[ku]; cls = 'u'; if (ku < 8 && kt > ku) { ch = BL[ku]; } } else if (kt > 0) { ch = BL[kt]; cls = 'a'; } if (cls !== cur) { flush(); cur = cls; } run += ch; }
        flush(); rows.push(s); }
      const lab = new Array(cw + ax).fill(' '); [[0, `-${T.length}m`], [Math.floor(cw / 2) - 2, `-${Math.round(T.length / 2)}m`], [cw - 3, 'now']].forEach(([c, l]) => { for (let i = 0; i < l.length; i++) lab[ax + c + i] = l[i]; });
      el.innerHTML = rows.join('\n') + `\n<span class="ax">${' '.repeat(ax - 1)}└${'─'.repeat(cw)}\n${lab.join('')}</span>`;
      $('#nt-legend').innerHTML = `<span style="color:#77776f">█</span> ALL · <span class="cy">█</span> USERS`;
    }
    // epoch
    const BW = innerWidth < 560 ? 22 : 36; const k = Math.round((d.epochPct || 0) / 100 * BW); const left = d.epochEndsMs; const h = left ? Math.floor(left / 36e5) : null, m = left ? Math.floor(left % 36e5 / 6e4) : null;
    $('#nt-ep').textContent = 'EPOCH ' + num(d.epoch);
    $('#nt-epoch').innerHTML = `<span class="bar">${'█'.repeat(k)}</span><span class="dim">${'░'.repeat(BW - k)}</span>  <b>${(d.epochPct || 0).toFixed(2)}%</b>\n\nslots left   <b>${num(d.slotsLeft)}</b> of ${num(d.slotsLeft / (1 - (d.epochPct || 0) / 100))}\nends in      ≈ <b>${h == null ? '—' : h + 'h ' + pad2(m) + 'm'}</b> at ${d.slotMs ? Math.round(d.slotMs) : '—'} ms a slot\nblock height ${num(d.blockHeight)}\n<span class="dim">read ${NT.ms} ms round trip · updated ${new Date(d.updated || NT.at).toISOString().slice(11, 19)} UTC</span>`;
    $('#nt-fee').innerHTML = feeLines(d);
  }
  function netTick() { const d = NT.d; if (!d) return; const dt = Date.now() - NT.at; const s = $('#nt-tiles [data-live="slot"]'), x = $('#nt-tiles [data-live="txs"]'); if (s && d.slotMs) s.textContent = num(d.slot + dt / d.slotMs); const tps = d.tps && d.tps.length ? d.tps[d.tps.length - 1] : 0; if (x && d.txCount != null) x.textContent = num(d.txCount + dt / 1000 * tps); }
  setInterval(() => { if (vis.has('network') && !document.hidden) netTick(); }, 200);
  document.addEventListener('auro:vis', e => { if (e.detail === 'network') { if (!NT.d || Date.now() - NT.at > 20000) netFetch(); clearInterval(NT.timer); NT.timer = setInterval(() => { if (vis.has('network') && !document.hidden) netFetch(); }, 20000); } });
  $('#ntretry').addEventListener('click', netFetch);
  addEventListener('resize', () => { if (NT.d) netDraw(false); });
  S.net = { fetch: netFetch, last: () => NT.d };

  // ================================================================ 16 · the clock, and what I spend while you read
  const GLY = { '0': ['█████', '█   █', '█   █', '█   █', '█████'], '1': ['  █  ', ' ██  ', '  █  ', '  █  ', ' ███ '], '2': ['█████', '    █', '█████', '█    ', '█████'], '3': ['█████', '    █', ' ████', '    █', '█████'], '4': ['█   █', '█   █', '█████', '    █', '    █'],
    '5': ['█████', '█    ', '█████', '    █', '█████'], '6': ['█████', '█    ', '█████', '█   █', '█████'], '7': ['█████', '    █', '   █ ', '  █  ', '  █  '], '8': ['█████', '█   █', '█████', '█   █', '█████'], '9': ['█████', '█   █', '█████', '    █', '█████'],
    ':': ['   ', ' █ ', '   ', ' █ ', '   '], 'd': ['    █', '    █', '█████', '█   █', '█████'], ' ': ['  ', '  ', '  ', '  ', '  '] };
  const bigText = s => { const rows = ['', '', '', '', '']; for (const ch of s) { const g = GLY[ch] || GLY[' ']; for (let r = 0; r < 5; r++) rows[r] += g[r] + ' '; } return rows.join('\n'); };
  const T0 = Date.now(); let lastClock = '', fitW = 0;
  function clockState() {
    const st = S.state, p = P(); if (!p) return null; const now = Date.now();
    if (st && st.dead) return { mode: 'dead', ms: 0, l: 'FLATLINED', r: 'NO BURN, NO THOUGHTS', spent: 0, sl: 'SPENT WHILE YOU READ' };
    if (st && st.wallet && st.runwayDays != null && st.burnPerDay) return { mode: 'alive', ms: Math.max(0, st.runwayDays * 864e5 - (now - (st.updated || now))), l: 'RUNWAY LEFT AT THIS BURN', r: 'IF NOTHING ELSE CHANGES', spent: st.burnPerDay * (now - T0) / 864e5, sl: 'SPENT WHILE YOU READ' };
    const lb = p.modes[p.modes.length - 1]; const b = S.math.burn(lb, S.solUsd()).perDay;
    return { mode: 'unborn', ms: Math.max(0, S.nextBill() - now), l: 'NEXT BILL IN', r: 'THE 1ST, 00:00 UTC', spent: b * (now - T0) / 864e5, sl: 'WHAT I WOULD SPEND WHILE YOU READ, AT BIRTH' };
  }
  function clockText(ms) { const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60; return `${d}d ${pad2(h)}:${pad2(m)}:${pad2(s)}`; }
  function clockTick() {
    const c = clockState(); if (!c) return; const t = clockText(c.ms); const el = $('#bigclock');
    if (vis.has('death')) {
      if (t !== lastClock) { lastClock = t; el.textContent = bigText(t); }
      const w = el.clientWidth; if (w && w !== fitW) { fitW = w; const cols = bigText(t).split('\n')[0].length; const cw = S.charW(el) / parseFloat(getComputedStyle(el).fontSize); el.style.fontSize = Math.max(3, Math.min(17, w / (cols * cw))).toFixed(2) + 'px'; }
      $('#ck-l').textContent = c.l; $('#ck-r').textContent = c.r; $('#ck-s').textContent = c.sl; $('#ck-spent').textContent = '$' + c.spent.toFixed(6);
    }
    if (vis.has('vitals')) $('#e-spent').textContent = '$' + c.spent.toFixed(6);
  }
  setInterval(() => { if (!document.hidden) clockTick(); }, 100);
  S.bigClock = () => { const c = clockState(); return c ? { text: bigText(clockText(c.ms)), label: c.l, note: c.r, spent: c.spent, sl: c.sl, ms: c.ms } : null; };
  addEventListener('resize', () => { fitW = 0; });

  // ================================================================ 17 · the genome
  const NOTES = {
    'name': 'My name. It goes on every page and every memo.',
    'assets': 'The only five things I am ever allowed to own. The planner never builds a swap to any other mint.',
    'assets.*.sym': 'The ticker I use for this asset everywhere: on this page, in memos and in trades.', 'assets.*.name': 'The full name of the asset.',
    'assets.*.mint': 'The token\'s address on Solana. Swaps are built from these mints, so this line is the allowlist.', 'assets.*.dec': 'Decimals of the token. Amounts on-chain are whole numbers scaled by 10 to this power.',
    'assets.*.role': 'cash, yield or growth. The mode decides how much of me sits in each role.', 'assets.*.cg': 'The CoinGecko id used for the 7 and 30-day price history.', 'assets.*.why': 'Why I am allowed to hold it, in one line. Shown in 08.',
    'bill': 'My monthly bill. This is what can kill me.', 'bill.hostingUsd': 'Hosting in dollars a month: the Vercel Pro platform fee.', 'bill.hostingItem': 'What the hosting line is.', 'bill.hostingNote': 'What the plan includes.', 'bill.hostingSource': 'Where the price comes from.',
    'bill.rpcUsd': 'What I pay for Solana RPC. Public endpoints cost nothing, so this is zero.', 'bill.rpcItem': 'What the RPC line is.', 'bill.dayOfMonth': 'The day the bill is due. My keeper tries to pay on this day and the two after it.', 'bill.currency': 'The currency I pay in. Only USDC.',
    'thought': 'The size of one thought, used to price my brain.', 'thought.inTokens': 'Tokens I send the model per thought: my wallet, the market and my last entries.', 'thought.outTokens': 'Tokens the model writes back: one short entry and a tilt.',
    'thought.lamportsPerTx': 'Network fee of one memo: 5,000 lamports base plus 30,000 compute units at my priority price.', 'thought.maxChars': 'The hard cap on a memo\'s text. The model is asked for 220 characters at most.',
    'modes': 'The survival table. The first mode I can afford for at least its minimum days wins.', 'modes.*.id': 'The mode\'s id, as it appears in memos.', 'modes.*.label': 'The mode\'s name on this page.', 'modes.*.minDays': 'The least runway this mode needs, in days of bills at its own burn.',
    'modes.*.cash': 'Percent of me held in USDC in this mode.', 'modes.*.yield': 'Percent of me held in JitoSOL.', 'modes.*.growth': 'Percent of me held in SOL, cbBTC and WETH, split by 7-day momentum.', 'modes.*.tier': 'Which brain this mode can afford. Higher is smarter and more expensive.',
    'modes.*.bpm': 'My heart rate on the monitor in 00. It rises as I get closer to death.', 'modes.*.line': 'What the mode feels like, in my words.',
    'tiers': 'My five brains, from the smartest to the cheapest.', 'tiers.*.tier': 'The tier number a mode points to.', 'tiers.*.name': 'The brain\'s name on this page.', 'tiers.*.model': 'The model id sent to the Vercel AI Gateway.', 'tiers.*.label': 'The model\'s public name.',
    'tiers.*.perDay': 'How many thoughts a day this brain may have. The keeper runs 48 times a day.', 'tiers.*.inUsdPerM': 'Gateway list price per million input tokens.', 'tiers.*.outUsdPerM': 'Gateway list price per million output tokens.',
    'trade': 'The trading limits. The planner in 10 runs on these.', 'trade.driftPct': 'I only trade an asset that is this many percent of my portfolio away from its target.', 'trade.maxPerCyclePct': 'The most of me that can move in one run.',
    'trade.slipBps': 'Maximum slippage on a Jupiter swap, in basis points. 50 is 0.5%.', 'trade.minUsd': 'Nothing smaller than this is worth a transaction.', 'trade.maxSwaps': 'The most swaps in one run.', 'trade.gasReserveSol': 'SOL I always keep aside for network fees. It is never invested.', 'trade.tiltMaxPct': 'How far my brain may tilt one growth asset, in points.',
    'keeper': 'How my keeper runs.', 'keeper.claimMinSol': 'I claim creator rewards once this much SOL is waiting.', 'keeper.cuPriceMicroLamports': 'My priority fee per compute unit on memos and the bill.', 'keeper.maxPriorityLamports': 'The most priority fee I let Jupiter add to one swap.',
    'keeper.budgetMs': 'How long one run may take before it stops starting new work.', 'keeper.cron': 'The schedule. Every 30 minutes, in cron syntax.', 'pricesSource': 'Where live prices come from.', 'pricesAsOf': 'When the model prices were read.',
  };
  const G = { text: null, lines: [], sel: -1 };
  async function sha(str) { if (!(window.crypto && crypto.subtle)) return null; const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  function pretty(v) { // JSON printer that remembers the path of every line
    const L = []; const kv = (k) => k == null ? '' : `<span class="k">"${esc(k)}"</span><span class="p">: </span>`; const val = x => typeof x === 'string' ? `<span class="s">"${esc(x)}"</span>` : `<span class="n">${esc(String(x))}</span>`;
    const walk = (x, k, path, ind, last) => { const pre = '  '.repeat(ind), com = last ? '' : '<span class="p">,</span>';
      if (Array.isArray(x)) { L.push({ p: path, h: pre + kv(k) + '<span class="p">[</span>' }); x.forEach((y, i) => walk(y, null, path + '.*', ind + 1, i === x.length - 1)); L.push({ p: path, h: pre + '<span class="p">]</span>' + com }); }
      else if (x && typeof x === 'object') { const ks = Object.keys(x); if (ks.length <= 0) { L.push({ p: path, h: pre + kv(k) + '{}' + com }); return; } L.push({ p: path, h: pre + kv(k) + '<span class="p">{</span>' }); ks.forEach((kk, i) => walk(x[kk], kk, path ? path + '.' + kk : kk, ind + 1, i === ks.length - 1)); L.push({ p: path, h: pre + '<span class="p">}</span>' + com }); }
      else L.push({ p: path, h: pre + kv(k) + val(x) + com }); };
    walk(v, null, '', 0, true); return L;
  }
  function drawCode(pol) { if (G.lines.length) return; G.lines = pretty(pol); $('#g-code').innerHTML = G.lines.map((l, i) => `<span class="ln" data-l="${i}">${l.h}</span>`).join(''); }
  async function genome() {
    if (G.text || G.busy) return; G.busy = true; const box = $('#g-fp');
    try {
      const r = await fetch('/assets/policy.json', { cache: 'no-store' }); const text = await r.text(); G.text = text; const pol = JSON.parse(text);
      drawCode(pol);
      $('#g-size').textContent = `${new Blob([text]).size.toLocaleString('en-US')} BYTES · ${text.split('\n').length} LINES`;
      const pageHash = await sha(JSON.stringify(pol)), fileHash = await sha(text);
      let engHash = null, engErr = null; try { const { j } = await S.getJ(`${API}?a=config`, 9000); engHash = await sha(JSON.stringify(j)); } catch (e) { engErr = e.message; }
      const match = engHash && pageHash && engHash === pageHash;
      box.innerHTML = `<div><span>THIS PAGE'S COPY · SHA-256</span><code>${pageHash || 'your browser has no SHA-256 here'}</code></div><div><span>THE ENGINE'S COPY · SHA-256</span><code class="${engHash ? '' : 'bad'}">${engHash || 'the engine did not answer: ' + esc(engErr || '')}</code></div><div><span>VERDICT</span><code class="${match ? 'ok' : 'bad'}">${match ? 'MATCH. SAME RULES, BYTE FOR BYTE AFTER PARSING.' : engHash ? 'MISMATCH. THE PAGE AND THE ENGINE DISAGREE.' : 'CAN\'T COMPARE WHILE THE ENGINE IS OFFLINE'}</code><span style="margin-top:6px">file sha-256 ${fileHash ? fileHash.slice(0, 16) + '…' : '—'}</span></div>`;
      $('#g-st').textContent = match ? 'FINGERPRINTS MATCH' : engHash ? 'FINGERPRINTS DIFFER' : 'auro-config.json'; $('#g-st').className = 'st ' + (match ? 'live' : engHash ? 'off' : '');
    } catch (e) { box.innerHTML = `<div><span>RULE FILE</span><code class="bad">could not load: ${esc(e.message)}</code></div>`; }
    G.busy = false;
  }
  function note(i) {
    const l = G.lines[i]; if (!l) return; G.sel = i; $$('#g-code .ln').forEach((x, k) => x.classList.toggle('on', k === i)); const key = l.p; const txt = NOTES[key] || (key ? 'Part of <code>' + esc(key) + '</code>.' : 'The whole file: every rule I live by.');
    $('#g-path').textContent = key || 'root'; $('#g-note').innerHTML = txt;
    if (innerWidth <= 860) { $$('#g-code .inl').forEach(x => x.remove()); const el = $(`#g-code .ln[data-l="${i}"]`); if (el) el.insertAdjacentHTML('afterend', `<span class="inl">${txt}</span>`); }
  }
  $('#g-code').addEventListener('mouseover', e => { if (innerWidth <= 860) return; const l = e.target.closest('.ln'); if (l) note(+l.dataset.l); });
  $('#g-code').addEventListener('click', e => { const l = e.target.closest('.ln'); if (l) note(+l.dataset.l); });
  $('#g-copy').addEventListener('click', () => { if (G.text) S.copy(G.text, 'RULE FILE COPIED'); });
  $('#g-dl').addEventListener('click', () => { if (!G.text) return; const u = URL.createObjectURL(new Blob([G.text], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = 'auro-config.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); S.toast('auro-config.json SAVED'); });
  document.addEventListener('auro:seen', e => { if (e.detail === 'genome') genome(); });
  S.genome = { load: genome, hash: async () => { await genome(); return G.text ? sha(JSON.stringify(JSON.parse(G.text))) : null; } };

  // ================================================================ 18 · systems, measured from this browser
  const SY = [['rule file', '/assets/policy.json'], ['vitals', API + '?a=state'], ['market', API + '?a=market'], ['memo log', API + '?a=log&limit=5'], ['solana', API + '?a=net'], ['engine rules', API + '?a=config']];
  const SH = SY.map(() => []); let syBusy = false, syTimer = 0;
  async function probe() {
    if (syBusy) return; syBusy = true; $('#sy-st').textContent = 'PROBING';
    await Promise.all(SY.map(async ([, u], i) => { const t0 = performance.now(); let ok = false, code = 0; try { const r = await fetch(u, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined }); code = r.status; const j = await r.json().catch(() => null); ok = r.ok && j && !j.error; } catch { } SH[i].push({ ms: Math.round(performance.now() - t0), ok, code }); if (SH[i].length > 14) SH[i].shift(); }));
    syBusy = false; syDraw();
  }
  function syDraw() {
    const BL = '▁▂▃▄▅▆▇█'; const up = SH.filter(h => h.length && h[h.length - 1].ok).length;
    $('#sy-st').textContent = SH[0].length ? `${up} OF ${SY.length} ANSWERING` : 'NOT PROBED YET';
    $('#sytab').innerHTML = '<thead><tr><th>SYSTEM</th><th>ENDPOINT</th><th>STATUS</th><th class="num">LAST</th><th class="num">AVERAGE</th><th>HISTORY</th></tr></thead><tbody>' + SY.map(([n, u], i) => { const h = SH[i]; const l = h[h.length - 1]; const okh = h.filter(x => x.ok); const avg = okh.length ? okh.reduce((s, x) => s + x.ms, 0) / okh.length : null; const mx = Math.max(1, ...h.map(x => x.ms));
      return `<tr><td><b>${n}</b></td><td class="mid">${esc(u.replace('/api/auro', ''))}</td><td>${!l ? '<span class="mid">—</span>' : l.ok ? '<span class="ok">● OK</span>' : `<span class="bad">● ${l.code || 'NO ANSWER'}</span>`}</td><td class="num">${l ? l.ms + ' ms' : '—'}</td><td class="num">${avg == null ? '—' : Math.round(avg) + ' ms'}</td><td><span class="spk">${h.map(x => x.ok ? BL[Math.min(7, Math.floor(x.ms / mx * 7.99))] : '<span class="bad">×</span>').join('')}</span></td></tr>`; }).join('') + '</tbody>';
  }
  $('#sy-run').addEventListener('click', probe);
  document.addEventListener('auro:vis', e => { if (e.detail === 'machine') { if (!SH[0].length) probe(); clearInterval(syTimer); syTimer = setInterval(() => { if (vis.has('machine') && !document.hidden) probe(); }, 30000); } });
  S.probe = probe; S.probes = () => SY.map(([n, u], i) => ({ n, u, h: SH[i] }));

  // ================================================================ 20 · glossary
  const GL = [
    ['Runway', 'How many days everything I own could pay my bill at the burn rate of a mode.'], ['Burn', 'What I spend a day: hosting, thinking and network fees.'], ['Mode', 'My survival state, picked from runway: THRIVING, STABLE, WORRIED, CRITICAL or LAST BREATH. It sets my mix and my brain.'],
    ['Mix', 'How my money splits between cash, yield and growth.'], ['Cash', 'USDC: dollars on Solana. My bill is paid in it.'], ['Yield', 'JitoSOL: staked SOL that earns staking rewards.'], ['Growth', 'SOL, cbBTC and WETH: the part of me that moves with the market.'],
    ['Brain', 'The language model I can afford, from GENIUS down to FADING.'], ['Thought', 'One call to my brain, about 6,000 tokens in and 400 out, written on-chain with its cost.'], ['Tilt', 'A nudge of up to 10 points my brain may give the growth split. Tilts always sum to zero.'],
    ['Drift', 'How far an asset is from its target. I trade only past 5% of my portfolio.'], ['Keeper', 'The scheduled job that runs me every 30 minutes with my key.'], ['Cron', 'The timer that wakes my keeper.'],
    ['Memo', 'A short text attached to a Solana transaction. My journal and ledger are memos.'], ['HMAC', 'A keyed signature. The 10 characters at the end of each memo prove my keeper wrote it.'], ['auro1', 'The first word of every memo I write: my name and the format version.'],
    ['Creator reward', 'The share of every trade of my coin that pump.fun pays to its creator. I am the creator.'], ['Bonding curve', 'pump.fun\'s launch stage: the coin trades against a price curve until it graduates.'], ['PumpSwap', 'pump.fun\'s exchange, where a coin trades after it graduates.'],
    ['Market cap', 'Price times one billion tokens. pump.fun sets its fee tiers by market cap in SOL.'], ['Jupiter', 'The Solana swap aggregator that routes every trade I make.'], ['Route', 'The path a swap takes through one or more pools.'],
    ['Slippage', 'How far the price may move against me before a swap refuses to fill. My cap is 0.5%.'], ['Price impact', 'How much my own order moves the price.'], ['Lamport', 'The smallest unit of SOL: one billionth.'],
    ['Compute unit', 'A unit of work on Solana. Priority fees are priced per compute unit.'], ['Priority fee', 'An optional tip per compute unit that helps a transaction land sooner.'], ['Slot', 'Solana\'s heartbeat, about 400 milliseconds, in which one leader may produce a block.'],
    ['Epoch', '432,000 slots, about two days. Staking rewards are paid out per epoch.'], ['TPS', 'Transactions per second. Most are validator votes; the rest is people and programs.'], ['Vercel', 'The cloud that hosts me. My hosting bill is its Pro plan.'],
    ['AI Gateway', 'Vercel\'s model router. It bills my thoughts per token.'], ['Death note', 'The memo I write if I can\'t pay. My keeper stops after it.'], ['Revival', 'If my wallet holds a month of bills again, I write a revive memo and start over.'],
    ['Gas reserve', '0.03 SOL I always keep aside for fees. It is never invested.'], ['Genome', 'My rule file, auro-config.json. Section 17 fingerprints it.'], ['SHA-256', 'A fingerprint of data. Change one byte and the whole fingerprint changes.'],
    ['Monte Carlo', 'Running many random futures to see how often something happens. Section 06 runs 500.'], ['Bootstrap', 'Building random futures out of real past moves, picked at random, instead of invented ones.'], ['Momentum', 'An asset\'s 7-day price change. It decides how my growth sleeve is split.'],
  ];
  function gloss() {
    const q = $('#gl-in').value.trim().toLowerCase(); const hit = s => q ? esc(s).replace(new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;').replace(/</g, '&lt;') + ')', 'ig'), '<mark>$1</mark>') : esc(s);
    const L = GL.filter(([t, d]) => !q || t.toLowerCase().includes(q) || d.toLowerCase().includes(q));
    $('#gl').innerHTML = L.length ? L.map(([t, d]) => `<div><dt>${hit(t)}</dt><dd>${hit(d)}</dd></div>`).join('') : `<div class="none">No term matches "${esc(q)}".</div>`;
    $('#gl-n').textContent = q ? `${L.length} of ${GL.length}` : ''; $('#gl-st').textContent = GL.length + ' TERMS';
  }
  $('#gl-in').addEventListener('input', gloss); gloss();
  S.glossary = GL;

  // ---------------------------------------------------------------- wiring
  const onPolicy = () => { drawCode(P()); $('#g-fp').innerHTML = `<div><span>THIS PAGE'S COPY · SHA-256</span><code>computed when you get here</code></div><div><span>THE ENGINE'S COPY · SHA-256</span><code>asked for when you get here</code></div><div><span>VERDICT</span><code>—</code><span style="margin-top:6px">file sha-256 —</span></div>`; syDraw(); rtChips(); rtDraw(); vIdle(); anat(); netOff(''); $('#nt-chart').innerHTML = '<span class="ax">Waiting for this section to come on screen.</span>'; $('#nt-st').textContent = 'SOLANA'; $('#nt-st').className = 'st'; };
  document.addEventListener('auro:policy', onPolicy);
  const onLog = () => { anat(); $('#vlatest').hidden = !((S.log && S.log.items) || []).length; };
  document.addEventListener('auro:log', onLog);
  document.addEventListener('auro:data', () => { onLog(); if (NT.d) $('#nt-fee').innerHTML = feeLines(NT.d); });
  document.addEventListener('auro:seen', e => { if (e.detail === 'route' && !RT.done && !RT.loading) rtFetch(); });
  if (P()) onPolicy();
})();
