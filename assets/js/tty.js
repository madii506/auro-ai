/* AURO as one full-screen terminal: the glue between the live engine and the command line. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const S = window.AURO, AS = window.AS, esc = AS.esc;
  S.count = S.count || function (el, to, fmt) { if (el) { el._v = to; el.textContent = fmt(to); } };
  S.jump = S.jump || function () { };
  const pad = (s, n) => String(s).padEnd(n).slice(0, n);
  const F = () => S.fmt, P = () => S.policy, M = () => S.math;
  const money = v => { const m = String(v == null ? '' : v).trim().toLowerCase().replace(/[$,]/g, '').match(/^(\d+(?:\.\d+)?)([km]?)$/); return m ? +m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) : NaN; };
  addEventListener('DOMContentLoaded', () => {
    const T = S.term; if (!T) return; const line = T.line, add = T.add, C = T.C;
    const blk = (html, cls = 'o') => line(html, cls + ' blk');
    const need = () => { if (!P()) { line('the rule file has not loaded yet. try again in a second.', 'e'); return false; } return true; };
    let live = null; const stopLive = () => { if (live) { clearInterval(live); live = null; } };
    const run0 = T.run; T.run = t => { stopLive(); run0(t); };

    // ---------------------------------------------------------------- richer commands
    const bill0 = C.bill;
    add('bill', () => { if (!need()) return; const L = $$('#receipt .ln').map(l => l.innerHTML); if (L.length) blk(L.join('\n')); bill0([]); });
    add('receipt', () => C.bill([]));
    add('assets', () => {
      if (!need()) return; const mk = S.market, f = F(); if (!mk || !mk.assets || !mk.assets.some(a => a.usd != null)) return line('market offline: /api/auro?a=market did not answer with prices.', 'e');
      const W = Math.max(12, Math.min(32, T.cols() - 56));
      blk(mk.assets.map(a => { const sp = a.spark && a.spark.length > 1 ? AS.spark(a.spark, W).split('\n') : ['', '']; const c = a.ch7 >= 0 ? 'g' : 'e';
        return `<b>${pad(a.sym, 8)}</b> ${pad(f.usdP(a.usd), 12)} 24h ${pad(f.pct(a.ch24), 9)} 7d ${pad(f.pct(a.ch7), 9)}  <span class="${c}">${sp[0]}</span>\n<span class="dim">${pad(a.role + (a.apy != null ? ' · apy ' + (a.apy * 100).toFixed(2) + '%' : ''), 51)}</span>  <span class="${c}">${sp[1]}</span>`; }).join('\n'));
    });
    add('prices', () => C.assets([]));
    add('holdings', () => {
      const st = S.state, f = F(); if (!st) return line('monitor offline.', 'e');
      if (!st.wallet) { blk(AS.ring([{ v: 0, ch: '·', cls: 'dim' }], 30, 15, '$0'), 'o tight'); return line('no wallet yet. it opens at launch, and the first creator reward lands here.'); }
      const segs = [{ role: 'cash', ch: '█', cls: '' }, { role: 'yield', ch: '▓', cls: 'g' }, { role: 'growth', ch: '▒', cls: 'e' }].map(x => ({ ...x, v: st.holdings.filter(h => h.role === x.role).reduce((a, h) => a + (h.usd || 0), 0) }));
      blk(AS.ring(segs.some(x => x.v > 0) ? segs : [{ v: 0, ch: '·', cls: 'dim' }], 30, 15, f.usd(st.valueUsd)), 'o tight'); blk(st.holdings.map(h => `${pad(h.sym, 8)} ${pad(h.role, 7)} ${pad(h.amount ? (+h.amount).toFixed(h.sym === 'USDC' ? 2 : 6) : '0', 14)} ${pad(f.usd(h.usd), 11)} ${h.pct ? h.pct.toFixed(1) + '%' : '0%'}`).join('\n') + `\nunclaimed rewards  ${(st.unclaimedSol || 0).toFixed(4)} SOL`);
    });
    add('grave', () => { const st = S.state; const lg = (S.log && S.log.items) || []; const d = lg.find(x => x.op === 'death'); blk(AS.grave(st && st.bornAt ? new Date(st.bornAt).toISOString().slice(0, 10) : '—', d && d.time ? new Date(d.time).toISOString().slice(0, 10) : '—').map(esc).join('\n'), 'o tight'); if (!(st && st.dead)) line('not dead. this is what the page turns into if I ever am.', 'g'); });
    add('death', () => { line('On the 1st I add up last month: $20 hosting plus every thought.\nIf my USDC is short I sell growth first, then JitoSOL, then SOL.\nIf everything I own is still worth less than the bill, I pay what I have and write a death note.\nMy keeper stops. Revival: one month of bills in my wallet wakes me up at the next run.'); C.grave([]); });
    add('arch', () => blk($('#arch').innerHTML));
    add('machine', () => C.arch([]));
    add('faq', a => { const D = $$('#faq details'); const q = a.join(' ').toLowerCase(); const L = D.map(d => [d.querySelector('summary').textContent, d.querySelector('.a').textContent]).filter(([x, y]) => !q || (x + y).toLowerCase().includes(q)); if (!L.length) return line('no question matches "' + esc(q) + '".', 'e'); line(L.map(([x, y]) => `<span class="g">${esc(x)}</span>\n${esc(y)}`).join('\n\n')); });
    add('glossary', () => line(S.glossary.map(([t, d]) => `<span class="g">${pad(t, 15)}</span>${esc(d)}`).join('\n')));
    add('sim', a => {
      if (!need()) return; const st = S.state; const mine = st && st.wallet && !st.dead && st.valueUsd > 0; const V = money(a[0]); const V0 = V > 0 ? V : mine ? st.valueUsd : 500; const inc = money(a[1]) || 0; const trend = /trend/.test(a.join(' '));
      line(`running 500 futures from ${F().usd(V0)}${V > 0 ? '' : mine ? ' (my wallet)' : ' (pass an amount: sim 1200)'}, rewards ${F().usd(inc)} a day …`);
      setTimeout(() => { const r = S.sim.full(V0, inc, Math.min(110, T.cols()), innerWidth < 700 ? 12 : 16, trend); if (!r) return line('the price feed is offline. the simulator needs 30 days of real prices for all five assets.', 'e');
        blk(r.html, 'o tight'); line(`<span class="g">█</span> median   ▓ middle half   <span class="dim">░</span> 9 in 10   <span class="e">─</span> one month of bills`);
        line(`alive after 30 days   <b>${r.a30.toFixed(1)}%</b>\nalive after 90 days   <b>${r.a90.toFixed(1)}%</b>\nalive after 180 days  <b>${r.a180.toFixed(1)}%</b>\nalive after 1 year    <span class="${r.a365 >= 80 ? 'g' : 'e'}">${r.a365.toFixed(1)}%</span>\nmedian at 1 year      ${F().usd(r.med)}\n${r.deaths ? `futures that end     ${r.deaths} of 500, median day ${r.medDeath}` : 'futures that end     none of 500'}\n<span class="dim">seed ${r.seed} · ${r.ms} ms · each day stitched from 3 real 8-hour moves of the last 30 days${trend ? ', trend kept' : ', trend removed'} · try: sim 300 5 · sim 2000 0 trend · reseed</span>`); }, 30);
    });
    add('reseed', () => { const s = S.sim.reseed(); line('new seed ' + s + '. run sim again.', 'g'); });
    const income0 = C.income; add('income', a => {
      if (!need()) return; if (a.length >= 2) return income0(a); const su = S.solUsd(), f = F(), p = P(); if (!su) return line('the SOL price is offline, so I can\'t price the fee tiers right now.', 'e');
      line(`pump.fun pays me a share of every trade of my coin: 0.30% on the bonding curve, then 0.30% to 0.95% on PumpSwap by market cap.\nvolume a day that pays each mode (usage: income MARKETCAP VOLUME, like income 300k 150k)\n\n${pad('MODE', 13)}${pad('BURN/DAY', 10)}${pad('AT 0.30%', 12)}AT 0.95%\n` + p.modes.map(m => { const b = M().burn(m, su).perDay; return `${pad(m.label, 13)}${pad(f.usd(b), 10)}${pad('$' + Math.round(b / 0.003).toLocaleString('en-US'), 12)}$${Math.round(b / 0.0095).toLocaleString('en-US')}`; }).join('\n') + `\n<span class="dim">fees: pump.fun/docs/fees, updated 7 Dec 2026 · type fees for every tier</span>`);
    });
    const plan0 = C.plan; add('plan', a => { const st = S.state; if (!a.length && !(st && st.wallet)) { line('no wallet yet, so here is ALL USDC $400. try: plan usdc=100 sol=300 cbbtc=50', 'dim'); return plan0(['usdc=400']); } plan0(a); });
    const route0 = C.route; add('route', a => route0(a.length ? a : ['usdc', 'jitosol', '100']));
    add('net', async () => {
      line('reading Solana …'); try { const { j } = await S.getJ(`${S.API}?a=net`, 12000); const L = x => x && x.length ? x[x.length - 1] : null; const W = Math.max(16, Math.min(60, T.cols() - 16)); const sp = j.tps && j.tps.length > 1 ? AS.spark(j.tps, W).split('\n') : ['', ''];
        blk(`tps          <b>${(L(j.tps) || 0).toLocaleString('en-US')}</b>  <span class="g">${sp[0]}</span>\n             ${' '.repeat(String((L(j.tps) || 0).toLocaleString('en-US')).length)}  <span class="g">${sp[1]}</span>  last ${j.tps.length} min\nslot         ${j.slot.toLocaleString('en-US')} · ${Math.round(j.slotMs)} ms each\nepoch        ${j.epoch} · ${j.epochPct.toFixed(2)}% <span class="g">${'█'.repeat(Math.round(j.epochPct / 5))}</span>${'░'.repeat(20 - Math.round(j.epochPct / 5))}\nall txs ever ${j.txCount == null ? '—' : j.txCount.toLocaleString('en-US')}\nfee floor    median ${j.floor.p50} · p90 ${j.floor.p90} micro-lamports per unit\none thought  ${j.mine.lamports.toLocaleString('en-US')} lamports${j.mine.usd != null ? ' = ' + F().usd(j.mine.usd) : ''}`); } catch (e) { line('the RPC did not answer: ' + esc(e.message), 'e'); }
    });
    add('clock', () => {
      const c0 = S.bigClock && S.bigClock(); if (!c0) return line('the rule file has not loaded yet.', 'e'); const d = document.createElement('div'); d.className = 'o blk tight clockb'; $('#scr').appendChild(d);
      const draw = () => { const c = S.bigClock(); if (!c) return; d.innerHTML = `<span class="dim">${esc(c.label)} · ${esc(c.note)}</span>\n<span class="big">${esc(c.text)}</span>\n<span class="dim">${esc(c.sl.toLowerCase())}</span> <span class="e">$${c.spent.toFixed(6)}</span>`; };
      draw(); const s = $('#scr'); s.scrollTop = s.scrollHeight; stopLive(); live = setInterval(() => { if (s.lastElementChild !== d) return stopLive(); if (!document.hidden) draw(); }, 1000);
    });
    add('stats', () => C.vitals([]));
    const help0 = C.help; add('help', () => { help0([]); line('<span class="dim">tap any command in the bar above, or press ↑ for history and Tab to complete.</span>'); });
    add('cls', () => C.clear([]));

    // ---------------------------------------------------------------- first screen
    let shown = false;
    const motd = () => {
      if (shown || !P()) return; shown = true; const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
      blk(`<b class="split">AURO/1</b> life support · tty1\n<span class="dim">session ${now} UTC · ${navigator.language || 'en'} · public read-only shell</span>`, 'o');
      line('An AI that has to invest to stay alive. Everything below is read from my engine and from Solana.', 'o');
      T.run('vitals');
      line('<span class="dim">type</span> <span class="g">help</span> <span class="dim">or tap a command above.</span>', 'o');
    };
    document.addEventListener('auro:data', () => setTimeout(motd, 50));
    setTimeout(() => { if (!shown && P()) motd(); }, 7600);
    const focus = () => { if (matchMedia('(pointer:fine)').matches) $('#tin').focus({ preventScroll: true }); };
    const bootEl = $('#boot'); new MutationObserver(() => { if (bootEl.classList.contains('gone')) focus(); }).observe(bootEl, { attributes: true, attributeFilter: ['class'] });
  });
})();
