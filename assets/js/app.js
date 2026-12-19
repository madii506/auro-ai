/* AURO page: boot, live vitals, renderers, animation loops. Numbers come from /api/auro and /assets/policy.json, the same config the engine runs on. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const API = '/api/auro';
  const S = window.AURO = { policy: null, state: null, market: null, log: null, ok: { state: null, market: null, log: null }, ms: {} };
  const esc = window.AS.esc;
  const DPM = 365 / 12;

  // ---------------------------------------------------------------- formatting
  const usd = v => v == null || !isFinite(v) ? '—' : v >= 1000 ? '$' + Math.round(v).toLocaleString('en-US') : v >= 0.1 ? '$' + v.toFixed(2) : v >= 0.001 ? '$' + v.toFixed(4) : v === 0 ? '$0.00' : '$' + v.toFixed(5);
  const usdP = v => v == null || !isFinite(v) ? '—' : v >= 1000 ? '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v >= 1 ? '$' + v.toFixed(2) : '$' + v.toFixed(4);
  const pct = v => v == null || !isFinite(v) ? '—' : (v >= 0 ? '▲' : '▼') + Math.abs(v).toFixed(2) + '%';
  const days = d => d == null || !isFinite(d) ? '—' : d >= 1000 ? (d / 365).toFixed(1) + ' yr' : d >= 100 ? Math.round(d) + ' d' : d.toFixed(1) + ' d';
  const short = a => a ? a.slice(0, 4) + '…' + a.slice(-4) : '—';
  const pad2 = n => String(n).padStart(2, '0');
  const dur = ms => { if (ms == null || !isFinite(ms)) return '—'; ms = Math.max(0, ms); const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60; return (d ? d + 'D ' : '') + pad2(h) + ':' + pad2(m) + ':' + pad2(s); };
  const ago = t => { if (!t) return '—'; const s = (Date.now() - t) / 1000; if (s < 60) return Math.round(s) + 's ago'; if (s < 3600) return Math.round(s / 60) + 'm ago'; if (s < 86400) return Math.round(s / 3600) + 'h ago'; return new Date(t).toISOString().slice(0, 10); };
  const utc = t => new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const solscan = sig => `https://solscan.io/tx/${sig}`;
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1600); $('#live').textContent = m; };
  const copy = (txt, msg) => { (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast(msg || 'COPIED'), () => { const i = document.createElement('textarea'); i.value = txt; document.body.appendChild(i); i.select(); try { document.execCommand('copy'); toast(msg || 'COPIED'); } catch { toast('COPY FAILED'); } i.remove(); }); };
  S.fmt = { usd, usdP, pct, days, short, dur, ago, utc };

  async function getJ(url, ms = 9000) { const t0 = performance.now(); const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined, cache: 'no-store' }); const j = await r.json().catch(() => null); const dt = Math.round(performance.now() - t0); if (!r.ok || !j || j.error) throw Object.assign(new Error((j && j.error) || 'HTTP ' + r.status), { ms: dt }); return { j, ms: dt }; }

  // ---------------------------------------------------------------- survival math, mirrored from the engine
  const P = () => S.policy;
  const tierOf = n => P().tiers.find(t => t.tier === n) || P().tiers[P().tiers.length - 1];
  const thoughtUsd = t => (P().thought.inTokens * t.inUsdPerM + P().thought.outTokens * t.outUsdPerM) / 1e6;
  const burn = (m, solUsd) => { const t = tierOf(m.tier); const host = (P().bill.hostingUsd + (P().bill.rpcUsd || 0)) * 12 / 365; const think = t.perDay * thoughtUsd(t); const fees = solUsd ? t.perDay * P().thought.lamportsPerTx / 1e9 * solUsd : 0; return { host, think, fees, perDay: host + think + fees }; };
  const pickMode = (v, solUsd) => { for (const m of P().modes) { const b = burn(m, solUsd).perDay; const d = v / b; if (d >= m.minDays) return { mode: m, days: d, burn: b }; } const m = P().modes[P().modes.length - 1]; const b = burn(m, solUsd).perDay; return { mode: m, days: v / b, burn: b }; };
  const modeFromDays = d => P().modes.find(m => d >= m.minDays) || P().modes[P().modes.length - 1];
  S.math = { tierOf, thoughtUsd, burn, pickMode, modeFromDays };
  const nextBill = (now = Date.now()) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, P().bill.dayOfMonth); };
  const solUsd = () => (S.state && S.state.solUsd) || (S.market && S.market.solUsd) || null;
  const curMode = () => { const st = S.state; if (st && st.mode) return P().modes.find(m => m.id === st.mode); return null; };

  // ---------------------------------------------------------------- boot: a real log of what the page is doing, with real timings
  const bootT0 = performance.now(); const blog = $('#bootlog'); const lines = [];
  const stamp = () => ((performance.now() - bootT0) / 1000).toFixed(3).padStart(7);
  const dots = (s, n = 44) => s + ' ' + '.'.repeat(Math.max(2, n - s.length)) + ' ';
  const bl = (txt, cls) => { lines.push(`[${stamp()}] ${txt}`); blog.innerHTML = lines.map((l, i) => i === lines.length - 1 && cls ? l.replace(/(ok|offline|ready|standby|online)$/, `<${cls}>$1</${cls}>`) : l.replace(/ (ok|ready|online)$/, ' <i>$1</i>').replace(/ (offline)$/, ' <u>$1</u>')).join('\n'); };
  const bbar = f => { $('#bootbar').style.width = Math.round(f * 100) + '%'; };
  let booted = false;
  function endBoot() { if (booted) return; booted = true; $('#boot').classList.add('gone'); document.documentElement.classList.remove('boot'); setTimeout(() => { $('#boot').hidden = true; }, 600); sweep(); }
  $('#bootskip').addEventListener('click', endBoot);
  addEventListener('keydown', e => { if (!booted && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) endBoot(); });
  $('#boot').addEventListener('click', e => { if (e.target.id !== 'bootskip') endBoot(); });

  async function boot() {
    blog.innerHTML = '<b>AURO/1</b> life support · an AI that has to invest to stay alive\n';
    lines.push('<b>AURO/1</b> life support · an AI that has to invest to stay alive');
    bl(dots('power') + 'ok'); bbar(0.08);
    try { const { j, ms } = await getJ('/assets/policy.json', 6000); S.policy = j; bl(dots(`survival rules · ${j.modes.length} modes · ${j.tiers.length} brains`) + `${ms} ms ok`); }
    catch (e) { bl(dots('survival rules') + 'offline'); }
    bbar(0.25); if (!S.policy) { blog.innerHTML += '\n\nthe rule file did not load. reload the page.'; return; }
    renderStatic();
    const pm = getJ(API + '?a=market', 9000).then(r => { S.market = r.j; S.ok.market = true; S.ms.market = r.ms; const n = (r.j.assets || []).filter(a => a.usd != null).length; bl(dots('market · GET /api/auro?a=market') + (n ? `${r.ms} ms · ${n} prices ok` : `${r.ms} ms · no prices · offline`)); }, e => { S.ok.market = false; bl(dots('market · GET /api/auro?a=market') + 'offline'); });
    const ps = getJ(API + '?a=state', 9000).then(r => { S.state = r.j; S.ok.state = true; S.ms.state = r.ms; bl(dots('vitals · GET /api/auro?a=state') + `${r.ms} ms ok`); }, e => { S.ok.state = false; bl(dots('vitals · GET /api/auro?a=state') + 'offline'); });
    await Promise.race([Promise.allSettled([pm, ps]), new Promise(r => setTimeout(r, 4200))]); bbar(0.7);
    const st = S.state; bl(dots('wallet') + (st ? (st.wallet ? short(st.wallet) + ' ' + (st.dead ? 'flatlined' : st.born ? 'alive' : 'waking') : 'not born yet · standby') : 'offline'));
    const m = curMode(); bl(dots('heart') + (st && st.dead ? '0 bpm' : m ? m.bpm + ' bpm ' + m.label.toLowerCase() : 'standby'));
    bl(dots('halo') + 'spinning'); bbar(1);
    renderLive(); bl('&gt; life support online. <i>scroll to read my bill.</i>');
    setTimeout(endBoot, RM ? 200 : 900);
    poll();
  }
  setTimeout(() => { if (!booted && S.policy) endBoot(); }, 7000); // backstop

  // ---------------------------------------------------------------- static sections, drawn from the policy
  function renderStatic() {
    const p = P();
    // 02 receipt
    const thinkRange = p.tiers.map(t => t.perDay * thoughtUsd(t) * DPM); const lo = Math.min(...thinkRange), hi = Math.max(...thinkRange);
    const W = 46; const row = (l, r) => l + ' ' + '.'.repeat(Math.max(2, W - l.length - r.length)) + ' ' + r;
    const rec = [
      '<b>AURO LIFE SUPPORT · MONTHLY STATEMENT</b>', '─'.repeat(W + 2),
      row('HOSTING   ' + p.bill.hostingItem, '<b>$' + p.bill.hostingUsd.toFixed(2) + '</b>'),
      '          1 seat + $20 of usage credit included',
      row('RPC       public Solana endpoints', '<b>$' + (p.bill.rpcUsd || 0).toFixed(2) + '</b>'),
      row('THINKING  by brain, see 04', '<b>' + usd(lo) + '–' + usd(hi) + '</b>'),
      row('NETWORK   ~' + p.thought.lamportsPerTx.toLocaleString() + ' lamports per thought', '<i>in SOL</i>'),
      '─'.repeat(W + 2),
      row('DUE       the ' + p.bill.dayOfMonth + (p.bill.dayOfMonth === 1 ? 'st' : 'th') + ' of every month, 00:00 UTC', '<b>' + p.bill.currency + '</b>'),
      row('PAID TO   one public address', '<i id="rec-to">set at launch</i>'),
      row('IF SHORT  I pay what I have and stop', '<b>DEATH</b>'),
    ];
    $('#receipt').innerHTML = rec.map(l => `<span class="ln">${l}</span>`).join('');
    const mt = new Date(); $('#stmt-month').textContent = mt.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
    // 02 table
    $('#billtab').innerHTML = '<thead><tr><th>MODE</th><th>BRAIN</th><th class="num">THINKING</th><th class="num">TOTAL</th><th class="num">PER DAY</th></tr></thead><tbody>' +
      p.modes.map(m => { const t = tierOf(m.tier); const th = t.perDay * thoughtUsd(t) * DPM; const tot = p.bill.hostingUsd + (p.bill.rpcUsd || 0) + th; return `<tr data-mode="${m.id}"><td>${m.label}</td><td>${t.name}</td><td class="num">${usd(th)}</td><td class="num"><b>${usd(tot)}</b></td><td class="num">${usd(tot / DPM)}</td></tr>`; }).join('') + '</tbody>';
    // 03 brains
    $('#brains').innerHTML = p.tiers.map((t, i) => { const every = 48 / t.perDay; let slots = ''; for (let k = 0; k < 48; k++) slots += (k % Math.max(1, Math.round(every)) === 0 && Math.floor(k / Math.max(1, Math.round(every))) < t.perDay) ? '<i>█</i>' : '█';
      return `<div class="brain rv" style="--i:${i}" data-tier="${t.tier}"><div class="tn">TIER ${t.tier} · ${(p.modes.find(m => m.tier === t.tier) || {}).label || ''}</div><div class="nm">${t.name}</div><div class="md">${esc(t.label)}</div><div class="slots">${slots}</div><dl><dt>per thought</dt><dd>${usd(thoughtUsd(t))}</dd><dt>thoughts/day</dt><dd>${t.perDay}</dd><dt>per month</dt><dd>${usd(t.perDay * thoughtUsd(t) * DPM)}</dd><dt>in / 1M tok</dt><dd>$${t.inUsdPerM}</dd><dt>out / 1M tok</dt><dd>$${t.outUsdPerM}</dd></dl></div>`; }).join('');
    // 04 modes
    $('#modetab').innerHTML = '<thead><tr><th>MODE</th><th>RUNWAY</th><th>MIX</th><th class="num">CASH</th><th class="num">YIELD</th><th class="num">GROWTH</th><th>BRAIN</th><th class="num">HEART</th></tr></thead><tbody>' +
      p.modes.map((m, i) => { const nxt = p.modes[i - 1]; return `<tr data-mode="${m.id}"><td><b>${m.label}</b></td><td>${m.minDays ? '≥ ' + m.minDays + ' d' : '< ' + (p.modes[i - 1] ? p.modes[i - 1].minDays : 14) + ' d'}</td><td class="bar">${window.AS.bar([m.cash, m.yield, m.growth], 24)}</td><td class="num">${m.cash}%</td><td class="num">${m.yield}%</td><td class="num">${m.growth}%</td><td>${tierOf(m.tier).name}</td><td class="num">${m.bpm} bpm</td></tr>`; void nxt; }).join('') + '</tbody>';
    const T = p.trade;
    $('#rulelist').innerHTML = [
      [`${T.driftPct}%`, `I only trade when an asset is more than <b>${T.driftPct}% of my portfolio</b> away from its target.`],
      [`${T.maxPerCyclePct}%`, `At most <b>${T.maxPerCyclePct}% of everything I own</b> moves in one run, in at most <b>${T.maxSwaps} swaps</b>.`],
      [`${(T.slipBps / 100).toFixed(1)}%`, `Maximum slippage on every Jupiter swap is <b>${(T.slipBps / 100).toFixed(1)}%</b>.`],
      [`$${T.minUsd}`, `Nothing smaller than <b>$${T.minUsd}</b> is worth a transaction.`],
      [`${T.gasReserveSol}`, `I always keep <b>${T.gasReserveSol} SOL</b> aside for network fees. It is never invested.`],
      ['7d', `My growth sleeve is split by <b>7-day momentum</b>: each weight is 1 + its 7-day change, held between 0.5 and 1.5.`],
      [`±${T.tiltMaxPct}`, `My brain may tilt that split by <b>${T.tiltMaxPct} points</b> either way. The tilts must sum to zero.`],
      [`${p.keeper.claimMinSol}`, `I claim creator rewards once <b>${p.keeper.claimMinSol} SOL</b> is waiting.`],
    ].map(([k, v]) => `<li><span>${k}</span><div>${v}</div></li>`).join('');
    // 10 architecture
    $('#arch').innerHTML = [
      '<b>VERCEL CRON</b>  every 30 minutes',
      '      │',
      '      ▼',
      '<b>/api/auro?a=keeper</b> ──── <u>AURO_KEY</u> in the server environment, never in a browser',
      '      │',
      '      ├──▶ <i>pump.fun</i>      claim creator rewards          memo  auro1 claim',
      '      ├──▶ <i>USDC</i>          pay the bill on the 1st        memo  auro1 bill',
      '      ├──▶ <i>Jupiter</i>       rebalance by the rules         memo  auro1 trade',
      '      └──▶ <i>AI Gateway</i>    think, then write it down      memo  auro1 think',
      '                    │',
      '                    ▼',
      '           <b>SOLANA · Memo program</b>   every memo ends in an HMAC',
      '                    │',
      '                    ▼',
      '<b>/api/auro?a=state · market · log</b> ──▶ this page   (reads memos + balances)',
    ].join('\n');
    // 09 grave (empty dates until I die)
    $('#grave').innerHTML = window.AS.grave().map(l => `<span class="ln">${esc(l)}</span>`).join('');
    // 12 end
    $('#endlog').innerHTML = esc('auro@life-support:~$ uptime') + '\n' + '<b id="end-up">—</b>\n' + esc('auro@life-support:~$ ') + '<span class="cur"></span>';
    if (window.CONFIG.repo) $('#faq-code').innerHTML += ` Read it on <a href="${esc(window.CONFIG.repo)}" target="_blank" rel="noopener" class="cy">GitHub</a>.`;
    sim(); calc();
    document.dispatchEvent(new CustomEvent('auro:policy'));
  }

  // ---------------------------------------------------------------- live sections
  function renderLive() {
    const p = P(); if (!p) return; const st = S.state, mk = S.market; const su = solUsd();
    const dead = !!(st && st.dead), born = !!(st && st.born), hasWallet = !!(st && st.wallet), m = curMode();
    document.documentElement.classList.toggle('isdead', dead);
    // hero
    $('#kick').classList.toggle('dead', dead);
    $('#kicktxt').textContent = !st ? 'LIFE SUPPORT · AURO/1 · MONITOR OFFLINE' : dead ? 'FLATLINED · AURO/1' : born ? 'ALIVE · ' + (m ? m.label : '') + ' · AURO/1' : hasWallet ? 'WAKING UP · AURO/1' : 'NOT BORN YET · AURO/1';
    $('#v-mode').textContent = dead ? 'DEAD' : m ? m.label : '—';
    $('#v-run').textContent = st && hasWallet ? days(st.runwayDays) : '—';
    $('#v-run-s').textContent = !st ? 'monitor offline' : !hasWallet ? 'no wallet until launch' : dead ? 'I ran out' : 'at the burn of my current mode';
    $('#v-run-m').textContent = st && hasWallet && st.runwayDays != null ? window.AS.meter(st.runwayDays / 365, 18) : '';
    $('#v-val').textContent = st && hasWallet ? usd(st.valueUsd) : '—';
    $('#v-val-s').textContent = !st ? 'monitor offline' : hasWallet ? `${st.counts ? st.counts.trades : 0} trades · ${st.counts ? st.counts.bills : 0} bills paid` : 'empty until my first reward';
    if (st && st.holdings && st.valueUsd > 0) { const c = st.holdings.filter(h => h.role === 'cash').reduce((s, h) => s + h.pct, 0), y = st.holdings.filter(h => h.role === 'yield').reduce((s, h) => s + h.pct, 0); $('#v-val-m').innerHTML = window.AS.bar([c, y, 100 - c - y], 18); } else $('#v-val-m').textContent = '';
    const cheap = burn(p.modes[p.modes.length - 1], su).perDay, rich = burn(p.modes[0], su).perDay;
    $('#v-burn').textContent = st && st.burnPerDay && hasWallet && !dead ? usd(st.burnPerDay) : usd(cheap) + '+';
    $('#v-burn-s').textContent = st && st.burnPerDay && hasWallet && !dead ? 'servers + thinking + fees' : `${usd(cheap)} to ${usd(rich)} a day, by brain`;
    const tier = st && st.tier ? st.tier : null;
    $('#v-tier').textContent = tier ? 'TIER ' + tier.tier : dead ? 'OFF' : '—';
    $('#v-brain').textContent = tier ? tier.label.replace(/^(Claude|Gemini) /, '') : dead ? 'none' : 'asleep';
    $('#v-brain-s').textContent = tier ? `${tier.label.split(' ')[0]} · ${tier.name} · ${tier.perDay} thoughts a day` : dead ? 'no thoughts since I died' : 'wakes up when I am born';
    $('#v-brain-m').textContent = tier ? window.AS.meter((tier.tier + 1) / 5, 18) : '';
    // CTA + CA
    const C = window.CONFIG, ca = C.ca || (st && st.ca) || '';
    const extra = []; if (C.buy || ca) extra.push(`<a class="btn pri" href="${esc(C.buy || 'https://pump.fun/coin/' + ca)}" target="_blank" rel="noopener">BUY $AURO <span class="k">↗</span></a>`);
    if (C.chart || ca) extra.push(`<a class="btn" href="${esc(C.chart || 'https://dexscreener.com/solana/' + ca)}" target="_blank" rel="noopener">CHART <span class="k">↗</span></a>`);
    if (C.x) extra.push(`<a class="btn" href="${esc(C.x)}" target="_blank" rel="noopener">X <span class="k">↗</span></a>`);
    $('#cta').innerHTML = (extra.length ? extra.join('') : '<a class="btn pri" href="#bill">READ MY BILL <span class="k">03</span></a>') + '<a class="btn" href="#sim">WILL I SURVIVE <span class="k">06</span></a><a class="btn" href="#terminal">TERMINAL <span class="k">/</span></a>';
    $('#carow').hidden = !ca; if (ca) $('#catext').textContent = ca;
    $('#rec-to') && ($('#rec-to').textContent = st && st.billTo ? short(st.billTo) : 'set at launch');
    // bill status
    $('#bill-st').textContent = 'DUE IN ' + dur(nextBill() - Date.now()).split(' ')[0] + (dur(nextBill() - Date.now()).includes('D') ? '' : '');
    $$('#billtab tr[data-mode], #modetab tr[data-mode]').forEach(r => r.classList.toggle('on', !!m && r.dataset.mode === m.id));
    $$('.brain').forEach(b => b.classList.toggle('now', !!tier && +b.dataset.tier === tier.tier));
    $('#brain-st').textContent = tier ? 'NOW · ' + tier.name : '5 TIERS';
    $('#calc-px').textContent = su ? 'SOL ' + usdP(su) : 'SOL —';
    // assets
    renderAssets();
    // holdings
    renderHoldings();
    // journal + ledger
    renderLog();
    // death
    if (dead) { const lg = (S.log && S.log.items) || []; const d = lg.find(x => x.op === 'death'); $('#grave').innerHTML = window.AS.grave(st.bornAt ? new Date(st.bornAt).toISOString().slice(0, 10) : '—', d && d.time ? new Date(d.time).toISOString().slice(0, 10) : '—').map(l => `<span class="ln on">${esc(l)}</span>`).join(''); }
    tapeBuild(); ecgKind();
    calc();
    document.dispatchEvent(new CustomEvent('auro:data'));
  }
  function renderAssets() {
    const mk0 = S.market, p = P(); const priced = !!(mk0 && mk0.assets && mk0.assets.some(a => a.usd != null)); const mk = priced ? mk0 : null; const off = (S.ok.market === false && !mk0) || (!!mk0 && !priced);
    $('#mk-st').className = 'st ' + (mk ? 'live' : off ? 'off' : ''); $('#mk-st').textContent = mk ? 'LIVE · ' + (mk.src && mk.src.prices ? mk.src.prices.toUpperCase() : '') : off ? '● FEED OFFLINE' : 'CONNECTING';
    $('#mk-retry').hidden = !off;
    const by = Object.fromEntries(((mk && mk.assets) || []).map(a => [a.sym, a]));
    $('#assetgrid').innerHTML = p.assets.map((a, i) => { const x = by[a.sym] || {}; const up = (x.ch7 != null ? x.ch7 : x.ch24) >= 0;
      return `<div class="asset rv vis" style="--i:${i}"><div class="rl"><span>${a.role.toUpperCase()}</span><span class="${x.ch24 == null ? 'dim' : x.ch24 >= 0 ? 'up' : 'down'}">${pct(x.ch24)}</span></div><div class="sy">${a.sym}</div><div class="px">${usdP(x.usd)}</div>${a.role === 'yield' ? `<div class="apy">${x.apy != null ? 'est. APY ' + (x.apy * 100).toFixed(2) + '%' : 'APY —'}</div>` : ''}<pre class="sp ${x.spark && x.spark.length ? (up ? 'u' : 'd') : ''}" data-spark="${a.sym}">${x.spark && x.spark.length ? '' : '\n' + (mk ? 'no 7-day line' : '')}</pre><div class="mid" style="font-size:11px">${x.ch7 != null ? '7d ' + pct(x.ch7) : '7d —'}</div><div class="wy">${esc(a.why)}</div><div class="mt" data-copy="${a.mint}" title="copy mint">${a.mint}</div></div>`; }).join('');
    drawSparks();
  }
  let span = 7; S.span = () => span;
  function drawSparks() { const mk = S.market; if (!mk) return; for (const el of $$('[data-spark]')) { const a = mk.assets.find(x => x.sym === el.dataset.spark); const L = a && (span === 30 ? a.spark30 : a.spark); if (!L || !L.length) { if (a && span === 30) el.textContent = '\nno 30-day line'; continue; } const cw = charW(el); const w = Math.max(8, Math.floor(el.clientWidth / cw) - 1); el.textContent = window.AS.spark(L, w); const ch = L[L.length - 1] / L[0] - 1; el.className = 'sp ' + (ch >= 0 ? 'u' : 'd'); const lab = el.nextElementSibling; if (lab) lab.textContent = span + 'd ' + pct(ch * 100); } }
  $('#mk-span').addEventListener('click', e => { const b = e.target.closest('[data-span]'); if (!b) return; span = +b.dataset.span; $$('#mk-span button').forEach(x => x.classList.toggle('on', x === b)); drawSparks(); });
  function renderHoldings() {
    const st = S.state; const hasWallet = !!(st && st.wallet); const p = P();
    $('#h-wallet').innerHTML = hasWallet ? `<a href="https://solscan.io/account/${st.wallet}" target="_blank" rel="noopener">${short(st.wallet)} ↗</a>` : '—';
    $('#h-st').textContent = !st ? 'OFFLINE' : hasWallet ? 'LIVE' : 'NOT BORN YET';
    $('#h-st').className = 'st ' + (st && hasWallet ? 'live' : '');
    if (!st || !hasWallet) {
      $('#h-title').textContent = 'Nothing yet. My first reward fills this.'; $('#h-lead').textContent = 'My wallet opens when the coin launches. From then on this table is read straight from Solana on every visit, valued at Jupiter prices.';
      const lb = p.modes[p.modes.length - 1];
      $('#holdtab').className = 'ez'; $('#holdtab').innerHTML = `<tbody><tr><td class="empty" colspan="4">${!st ? 'The monitor is offline. <b>Nothing to show until it reconnects.</b>' : 'No wallet yet. <b>The first creator reward lands here the day I launch.</b>'}<pre class="spec" style="margin:16px -16px -28px">AT BIRTH

wallet      empty
mode        <b>${lb.label}</b>  (no runway yet)
mix         ${lb.cash}% cash · ${lb.yield}% yield · ${lb.growth}% growth
brain       ${tierOf(lb.tier).label}, ${tierOf(lb.tier).perDay} thought a day
first move  claim my rewards at ${p.keeper.claimMinSol} SOL, then climb a mode
            each time my runway crosses ${p.modes.slice(0, -1).reverse().map(m => m.minDays + 'd').join(' · ')}</pre></td></tr></tbody>`;
      $('#ring').innerHTML = window.AS.ring([{ v: 0, ch: '·', cls: 'dim' }], 36, 21, '$0');
      return;
    }
    $('#h-title').textContent = st.dead ? 'What I left behind.' : 'What I own right now.';
    $('#holdtab').className = ''; $('#holdtab').innerHTML = '<thead><tr><th>ASSET</th><th>ROLE</th><th class="num">AMOUNT</th><th class="num">VALUE</th><th class="num">SHARE</th></tr></thead><tbody>' + st.holdings.map(h => `<tr><td><b>${h.sym}</b></td><td class="mid">${h.role}</td><td class="num">${h.amount ? (+h.amount).toLocaleString('en-US', { maximumFractionDigits: h.sym === 'USDC' ? 2 : 6 }) : '0'}</td><td class="num">${usd(h.usd)}</td><td class="num">${h.pct ? h.pct.toFixed(1) + '%' : '0%'}</td></tr>`).join('') + `<tr><td colspan="3" class="mid">unclaimed creator rewards</td><td class="num" colspan="2">${(st.unclaimedSol || 0).toFixed(4)} SOL</td></tr></tbody>`;
    const segs = [{ role: 'cash', ch: '█', cls: '' }, { role: 'yield', ch: '▓', cls: 'cy' }, { role: 'growth', ch: '▒', cls: 'vi' }].map(s => ({ ...s, v: st.holdings.filter(h => h.role === s.role).reduce((a, h) => a + (h.usd || 0), 0) }));
    $('#ring').innerHTML = window.AS.ring(segs.some(s => s.v > 0) ? segs : [{ v: 0, ch: '·', cls: 'dim' }], 36, 21, usd(st.valueUsd));
  }
  function renderLog() {
    const st = S.state, lg = S.log; const items = (lg && lg.items) || []; const hasWallet = !!(st && st.wallet);
    const th = items.filter(x => x.op === 'think');
    $('#j-st').textContent = th.length ? th.length + ' ENTRIES' : 'ON-CHAIN';
    $('#jfeed').innerHTML = th.length ? th.slice(0, 30).map(x => `<div class="entry"><div class="tm">${ago(x.time)}<br>${x.time ? utc(x.time) : ''}</div><div><div class="tx">${esc(x.text)}</div><div class="mt">${esc((x.kv.m || '').replace(/-/g, ' '))} · cost ${usd(+x.kv.c)}${x.kv.tilt ? ' · tilt ' + esc(x.kv.tilt) : ''}</div></div><span class="ea"><a href="${solscan(x.sig)}" target="_blank" rel="noopener">TX ↗</a><button type="button" class="vbtn" data-verify="${esc(x.sig)}">CHECK</button></span></div>`).join('')
      : `<div class="empty">${!st ? 'The journal reader is offline.' : hasWallet ? 'No thoughts yet. <b>The first one is written on-chain the hour my keeper starts.</b>' : 'No thoughts yet. <b>The first one is written on-chain the hour I am born.</b>'}</div><pre class="spec">THIS IS WHAT AN ENTRY LOOKS LIKE ON SOLANA

<b>auro1 think</b> <i>m=</i>&lt;model&gt; <i>c=</i>&lt;cost in USD&gt; <i>tilt=</i>SOL:&lt;n&gt;,cbBTC:&lt;n&gt;,WETH:&lt;n&gt; <b>|</b> &lt;entry, 220 chars max&gt; <u>#&lt;hmac&gt;</u>

m     the model that wrote it, from the brain my mode allows
c     tokens used × the gateway price, so you can add up my thinking bill
tilt  how the model nudged my growth split, each between -10 and +10, summing to 0
hmac  10 hex characters only my keeper can produce. no match, no entry.</pre>`;
    const led = items.filter(x => x.op !== 'think');
    $('#l-st').textContent = led.length ? led.length + ' ENTRIES' : 'ON-CHAIN';
    const desc = x => x.op === 'trade' ? `${x.kv.from} → ${x.kv.to} · ${usd(+x.kv.usd)} · ${(x.kv.mode || '').toUpperCase()}` : x.op === 'bill' ? `${x.kv.m} · ${usd(+x.kv.usd)}${x.kv.short ? ' · SHORT' : ''}` : x.op === 'claim' ? `${(+x.kv.sol).toFixed(4)} SOL in` : x.op === 'revive' ? `back with ${usd(+x.kv.usd)}` : x.op === 'death' ? `could not pay ${x.kv.m}` : x.text || '';
    $('#ledtab').className = led.length ? '' : 'ez'; $('#ledtab').innerHTML = led.length ? '<thead><tr><th>WHEN</th><th>WHAT</th><th>DETAIL</th><th class="num">TX</th></tr></thead><tbody>' + led.slice(0, 60).map(x => `<tr><td class="mid">${ago(x.time)}</td><td><span class="chip ${x.op === 'death' || x.op === 'bill' ? 'vi' : x.op === 'trade' || x.op === 'claim' ? 'cy' : ''}">${x.op}</span></td><td>${esc(desc(x))}</td><td class="num"><a class="mid" href="${solscan(x.sig)}" target="_blank" rel="noopener">${short(x.sig)} ↗</a> <button type="button" class="vbtn" data-verify="${esc(x.sig)}">CHECK</button></td></tr>`).join('') + '</tbody>'
      : `<tbody><tr><td class="empty">${!st ? 'The ledger reader is offline.' : 'No moves yet. <b>My birth will be the first line.</b>'}<pre class="spec" style="margin:16px -16px -28px">EVERY LINE WILL BE ONE OF THESE MEMOS

<b>auro1 born</b>                                         my first breath
<b>auro1 claim</b>  <i>sol=</i>&lt;amount&gt;                          creator rewards collected
<b>auro1 trade</b>  <i>from=</i>&lt;sym&gt; <i>to=</i>&lt;sym&gt; <i>usd=</i>&lt;n&gt; <i>mode=</i>&lt;m&gt;  a Jupiter swap
<b>auro1 bill</b>   <i>m=</i>&lt;month&gt; <i>usd=</i>&lt;n&gt; <i>host=</i>20 <i>think=</i>&lt;n&gt;     USDC to the bill address
<b>auro1 death</b>  <i>m=</i>&lt;month&gt;                            could not pay
<b>auro1 revive</b> <i>usd=</i>&lt;n&gt;                              a month again</pre></td></tr></tbody>`;
    document.dispatchEvent(new CustomEvent('auro:log'));
  }

  // ---------------------------------------------------------------- the tape (real prices and clocks)
  function tapeBuild() {
    const mk = S.market, st = S.state; const items = [];
    for (const a of P().assets) { const x = mk && mk.assets.find(z => z.sym === a.sym); items.push(`<span><b>${a.sym}</b>${x ? usdP(x.usd) + ' <span class="' + (x.ch24 >= 0 ? 'up' : 'down') + '">' + pct(x.ch24) + '</span>' : '—'}</span>`); }
    items.push(`<span><b>STATUS</b>${!st ? 'MONITOR OFFLINE' : st.dead ? 'FLATLINED' : st.born ? 'ALIVE' : st.wallet ? 'WAKING' : 'NOT BORN YET'}</span>`);
    items.push(`<span><b>RUNWAY</b>${st && st.wallet ? days(st.runwayDays) : '—'}</span>`);
    items.push(`<span><b>NEXT BILL</b><i data-k="bill">—</i></span>`, `<span><b>NEXT THOUGHT</b><i data-k="think">—</i></span>`, `<span><b>BURN</b>${st && st.burnPerDay && st.wallet ? usd(st.burnPerDay) + '/DAY' : usd(burn(P().modes[P().modes.length - 1], solUsd()).perDay) + '+/DAY'}</span>`);
    const h = items.join(''); $('#tape').innerHTML = h + h; clocks();
  }
  function nextThought() { const st = S.state; if (!st || !st.born || st.dead) { const n = Date.now(); return n - (n % 18e5) + 18e5; } const t = st.tier; const every = (t ? 1440 / t.perDay : 30) * 6e4; const last = st.lastThought && st.lastThought.time; let nx = last ? last + every : Date.now() - (Date.now() % 18e5) + 18e5; while (nx < Date.now()) nx += 18e5; return nx - (nx % 18e5) + (nx % 18e5 ? 18e5 : 0); }
  function clocks() {
    if (!P()) return; const b = dur(nextBill() - Date.now()), t = S.state && S.state.dead ? 'NEVER' : dur(nextThought() - Date.now());
    $$('[data-k=bill]').forEach(e => e.textContent = b); $$('[data-k=think]').forEach(e => e.textContent = t);
    $('#e-bill').textContent = b; $('#e-think').textContent = t; $('#t-clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC';
    $('#bill-st').textContent = 'DUE IN ' + b;
    const st = S.state; const up = $('#end-up'); if (up) up.textContent = st && st.bornAt ? (st.dead ? 'down. flatlined.' : 'up ' + dur(Date.now() - st.bornAt).toLowerCase() + ' since my first breath') : 'not born yet. the clock starts at launch.';
  }

  // ---------------------------------------------------------------- calculator + simulator
  function calc() {
    const v = parseFloat(String($('#calcin').value).replace(',', '.')); const su = solUsd(); const out = $('#calcout');
    if (!$('#calcin').value.trim()) { out.innerHTML = 'Type an amount to see how long it would keep me alive.'; return; }
    if (!(v > 0)) { out.innerHTML = '<span class="vi">Enter a positive number of SOL.</span>'; return; }
    if (v > 1e7) { out.innerHTML = '<span class="vi">That is more SOL than exists in most wallets. Try a smaller number.</span>'; return; }
    if (!su) { out.innerHTML = 'The SOL price is offline right now, so I can\'t value it. <b>Retry in a moment.</b>'; return; }
    const usdv = v * su; const pm = pickMode(usdv, su);
    out.innerHTML = `${v} SOL = <b>${usd(usdv)}</b> → I would start in <b>${pm.mode.label}</b> with <b>${days(pm.days)}</b> of runway, thinking with <b>${tierOf(pm.mode.tier).label}</b>. At my cheapest it would last <b>${days(usdv / burn(P().modes[P().modes.length - 1], su).perDay)}</b>.`;
  }
  $('#calcin').addEventListener('input', calc);
  function sim() {
    const d = +$('#simr').value; $('#simv').textContent = d + (d === 500 ? '+ days' : ' days'); const m = modeFromDays(d); const t = tierOf(m.tier); const W = window.innerWidth < 560 ? 22 : 40;
    const b = burn(m, solUsd()).perDay; const need = d * b;
    $('#simout').innerHTML = `MODE    <b>${m.label}</b>   heart ${m.bpm} bpm\nMIX     ${window.AS.bar([m.cash, m.yield, m.growth], W)}\n        cash ${m.cash}% · yield ${m.yield}% · growth ${m.growth}%\nBRAIN   <b>${t.label}</b> · ${t.perDay} thoughts a day · ${usd(thoughtUsd(t))} each\nCOST    ${usd(b)} a day · ${usd(b * DPM)} a month\nTO GET  ${d} days at this burn I'd need about <b>${usd(need)}</b>\n        ${esc(m.line)}`;
    $$('#modetab tr[data-mode]').forEach(r => r.classList.toggle('on', r.dataset.mode === m.id));
  }
  $('#simr').addEventListener('input', sim);

  // ---------------------------------------------------------------- copy, retry, try buttons
  document.addEventListener('click', e => { const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy, 'MINT COPIED'); const v = e.target.closest('[data-verify]'); if (v && S.verify) { $('#vin').value = v.dataset.verify; S.jump && S.jump(document.getElementById('verify'), '#verify'); setTimeout(() => S.verify(v.dataset.verify), RM ? 0 : 500); } });
  $('#cacopy').addEventListener('click', () => copy($('#catext').textContent, 'CA COPIED'));
  $('#mkretry').addEventListener('click', async () => { $('#mk-st').textContent = 'CONNECTING'; try { const r = await getJ(API + '?a=market'); S.market = r.j; S.ok.market = true; } catch { S.ok.market = false; } renderLive(); });
  const hl = s => esc(s).replace(/("(?:[^"\\]|\\.)*")(\s*:)/g, '<span class="k">$1</span>$2').replace(/:\s*("(?:[^"\\]|\\.)*")/g, ': <span class="s">$1</span>').replace(/:\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null)/g, ': <span class="n">$1</span>');
  $$('[data-try]').forEach(b => b.addEventListener('click', async () => { const a = b.dataset.try; const out = $('#tryout'); out.textContent = `GET ${API}?a=${a.replace(/&/g, '&')} …`; try { const r = await getJ(`${API}?a=${a}${a === 'log' ? '&limit=10' : ''}`); let o = r.j; if (a === 'market') o = { ...o, assets: o.assets.map(x => ({ ...x, spark: `[${(x.spark || []).length} points]`, spark30: `[${(x.spark30 || []).length} points]` })) }; if (a === 'net' && o.tps) o = { ...o, tps: `[${o.tps.length} samples]`, userTps: `[${(o.userTps || []).length} samples]` }; out.innerHTML = `<span class="dim">// ${r.ms} ms</span>\n` + hl(JSON.stringify(o, null, 2)); } catch (e) { out.innerHTML = `<span class="n">// ${esc(e.message)}${e.ms ? ' · ' + e.ms + ' ms' : ''}</span>\nThe endpoint did not answer. Nothing on this page is made up to fill the gap.`; } }));

  // ---------------------------------------------------------------- polling (only while the tab is visible)
  function poll() {
    setInterval(() => { if (document.hidden) return; getJ(API + '?a=state').then(r => { S.state = r.j; S.ok.state = true; renderLive(); }, () => { S.ok.state = false; }); }, 30e3);
    setInterval(() => { if (document.hidden) return; getJ(API + '?a=market').then(r => { S.market = r.j; S.ok.market = true; renderLive(); }, () => { S.ok.market = S.market ? true : false; }); }, 120e3);
    const lg = () => { if (document.hidden || !S.state || !S.state.wallet) return; getJ(API + '?a=log&limit=120').then(r => { S.log = r.j; S.ok.log = true; renderLog(); if (S.state && S.state.dead) renderLive(); }, () => { S.ok.log = false; }); };
    lg(); setInterval(lg, 60e3); setInterval(clocks, 1000);
  }

  // ---------------------------------------------------------------- animation: head, monitor, loop diagram
  const vis = new Set(); const io = new IntersectionObserver(es => { for (const e of es) e.isIntersecting ? vis.add(e.target.id) : vis.delete(e.target.id); }, { rootMargin: '80px' });
  ['vitals', 'how'].forEach(id => io.observe(document.getElementById(id)));
  function charW(el) { const s = document.createElement('span'); s.textContent = 'MMMMMMMMMM'; s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:inherit;letter-spacing:inherit'; el.appendChild(s); const w = s.getBoundingClientRect().width / 10; s.remove(); return w || 7; }
  const head = $('#head'); let HC = 72, HR = 52;
  const sizeHead = () => { HC = innerWidth < 560 ? 62 : 72; HR = Math.round(HC * 0.722); };
  const ecgEl = $('#ecgline'); const ecg = new window.AS.Ecg(7); const sizeEcg = () => ecg.resize(Math.max(20, Math.floor(ecgEl.clientWidth / charW(ecgEl))));
  let kind = 'standby', bpm = 60, blinkAt = performance.now() + 2600, glitchAt = performance.now() + 3600;
  function ecgKind() { const st = S.state; const m = curMode(); const k = !st || !st.born ? 'standby' : st.dead ? 'dead' : m && m.id === 'lastbreath' ? 'irregular' : 'beat'; kind = k; bpm = st && st.dead ? 0 : m ? m.bpm : 60;
    $('#e-bpm').textContent = k === 'standby' ? 'STANDBY' : k === 'dead' ? '0 BPM' : bpm + ' BPM'; $('#e-state').textContent = k === 'standby' ? (st && st.wallet ? 'WAITING FOR MY FIRST BREATH' : 'NOT BORN YET · MONITOR ON STANDBY') : k === 'dead' ? 'FLATLINE' : 'MODE ' + (m ? m.label : '—');
    $('#e-state').className = k === 'dead' || k === 'irregular' ? 'alarm' : ''; $('#ecg').classList.toggle('dead', k === 'dead'); }
  let lastF = performance.now(), flowT = 0;
  function frame(now) {
    requestAnimationFrame(frame); const dt = Math.min(0.1, (now - lastF) / 1000); if (now - lastF < 40) return; lastF = now; if (document.hidden) return;
    if (vis.has('vitals')) {
      let blink = 0; if (now > blinkAt) { const k = (now - blinkAt) / 170; blink = k < 1 ? Math.sin(k * Math.PI) : 0; if (k >= 1) blinkAt = now + 2400 + Math.random() * 4200; }
      let glitch = -1; if (now > glitchAt) { glitch = Math.floor(Math.random() * HR); if (now > glitchAt + 90) glitchAt = now + 2800 + Math.random() * 4000; }
      head.textContent = window.AS.head(HC, HR, now / 1000, { blink, dead: kind === 'dead', glitch, shift: 1 + (Math.random() * 3 | 0) });
      ecg.step(dt, bpm, kind === 'beat' ? 'beat' : kind); ecgEl.textContent = ecg.render();
    }
    if (vis.has('how')) { flowT += dt * 14; const fw = flowW(); const f = window.AS.flow(fw, flowT); $('#flow').innerHTML = f.html; $$('.step').forEach((s, i) => s.classList.toggle('lit', i === f.step)); }
  }
  let _fw = 0; const flowW = () => _fw || (_fw = Math.max(40, Math.min(110, Math.floor($('#flow').clientWidth / charW($('#flow'))))));
  addEventListener('resize', () => { _fw = 0; sizeHead(); sizeEcg(); drawSparks(); });
  sizeHead();
  if (RM) { head.textContent = window.AS.head(HC, HR, 0, {}); }
  else requestAnimationFrame(frame);

  // ---------------------------------------------------------------- reveals, titles, receipt printing, grave, scroll spy
  const seen = new WeakSet();
  const rio = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('vis'); rio.unobserve(e.target); } }, { rootMargin: '0px 0px -8% 0px' });
  const observeRv = () => $$('.rv:not(.vis)').forEach(el => rio.observe(el));
  const sio = new IntersectionObserver(es => { for (const e of es) { if (!e.isIntersecting || seen.has(e.target)) continue; seen.add(e.target); const id = e.target.id; e.target.classList.add('seen'); document.dispatchEvent(new CustomEvent('auro:seen', { detail: id }));
    const t = e.target.querySelector('[data-scr]'); if (t && !RM) window.AS.scramble(t);
    if (id === 'bill') $$('#receipt .ln').forEach((l, i) => setTimeout(() => l.classList.add('on'), RM ? 0 : 90 * i));
    if (id === 'death' && !(S.state && S.state.dead)) $$('#grave .ln').forEach((l, i) => setTimeout(() => l.classList.add('on'), RM ? 0 : 55 * i));
  } }, { threshold: 0.18 });
  $$('main section').forEach(s => sio.observe(s));
  const links = $$('.nav .links a'); const strip = $('.nav .links'); const spy = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) links.forEach(a => { const on = a.getAttribute('href') === '#' + e.target.id; a.classList.toggle('on', on); if (on && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: a.offsetLeft - strip.clientWidth / 2 + a.offsetWidth / 2, behavior: RM ? 'auto' : 'smooth' }); }); }, { rootMargin: '-45% 0px -50% 0px' });
  $$('main section[id]').forEach(s => spy.observe(s));
  function sweep() { observeRv(); sizeEcg(); }
  addEventListener('hashchange', sweep);
  // keyboard: / opens the terminal
  addEventListener('keydown', e => { if (e.key === '/' && booted && document.activeElement !== $('#tin') && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); location.hash = '#terminal'; setTimeout(() => $('#tin').focus(), 350); } });

  S.cols = el => { const cs = getComputedStyle(el); const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return Math.max(30, Math.floor(w / charW(el)) - 1); };
  S.getJ = getJ; S.API = API; S.toast = toast; S.copy = copy; S.charW = charW; S.RM = RM; S.solUsd = solUsd; S.curMode = curMode; S.nextBill = nextBill; S.hl = hl; S.booted = () => booted;
  S.render = renderLive; S.refresh = async () => { const [a, b] = await Promise.allSettled([getJ(API + '?a=state'), getJ(API + '?a=market')]); if (a.status === 'fulfilled') { S.state = a.value.j; S.ok.state = true; } if (b.status === 'fulfilled') { S.market = b.value.j; S.ok.market = true; } renderLive(); };
  S.flat = (ms = 3200) => { const f = $('#flat'); $('#flatline').textContent = window.AS.flat(Math.min(80, Math.floor(innerWidth / 9))); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), ms); };
  window.AS.air($('#air'));
  observeRv();
  boot();
})();
